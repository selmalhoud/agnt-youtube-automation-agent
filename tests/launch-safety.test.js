const assert = require('node:assert/strict');
const { test } = require('node:test');
const { verifyExpectedYouTubeChannel } = require('../utils/expected-youtube-channel');
const { AIVideoGenerator } = require('../utils/ai-video-generator');
const { AITextService } = require('../utils/ai-text-service');
const { MediaGenerationService } = require('../utils/media-generation-service');
const { PublishingSchedulingAgent } = require('../agents/publishing-scheduling-agent');
const { DailyAutomation } = require('../schedules/daily-automation');

const target = 'UC5R24X69uTWayunHxkACjrA';
const channel = id => ({ id, snippet: { title: 'Channel' } });
const client = (items, nextPageToken) => ({ channels: { list: async request => {
  assert.equal(request.mine, true);
  return { data: { items, nextPageToken } };
} } });

test('YouTube validation fails closed on wrong, missing or ambiguous account', async () => {
  assert.equal((await verifyExpectedYouTubeChannel(client([channel(target)]), target)).id, target);
  for (const api of [client([]), client([channel('wrong')]), client([channel(target), channel('wrong')]), client([channel(target)], 'page')]) {
    await assert.rejects(verifyExpectedYouTubeChannel(api, target), { code: 'CHANNEL_MISMATCH' });
  }
});

test('free mode disables paid provider fallbacks and image probes', async () => {
  process.env.PROVIDER_MODE = 'gemini-free';
  process.env.VIDEO_PROVIDER = 'wan';
  process.env.VIDEO_MAX_GENERATED_SECONDS = '60';
  try {
    const creds = { openai: { apiKey: 'fixture' }, replicate: { apiKey: 'fixture' }, elevenLabs: { apiKey: 'fixture', voiceId: 'fixture' } };
    const text = new AITextService(creds);
    const video = new AIVideoGenerator(creds);
    const media = new MediaGenerationService(null, creds);
    assert.equal(text.client, null);
    assert.equal(video.openai, undefined);
    assert.equal(video.replicate, undefined);
    assert.equal(video.elevenLabsApiKey, null);
    assert.equal((await media.settings()).provider, 'slideshow');
    assert.equal((await media.settings()).maxGeneratedSeconds, 0);
    await assert.rejects(video.generateImage('fixture', '/tmp/simply-free-mode-fixture/image.png'), /disabled/);
  } finally {
    delete process.env.PROVIDER_MODE;
    delete process.env.VIDEO_PROVIDER;
    delete process.env.VIDEO_MAX_GENERATED_SECONDS;
  }
});

test('publishing off switch stops manual publishing and disabled cron stops queue', async () => {
  process.env.PUBLISH_ENABLED = 'false';
  try {
    const agent = new PublishingSchedulingAgent(null, {});
    await assert.rejects(agent.publishContent('fixture-id'), { code: 'PUBLISH_DISABLED' });
    const automation = new DailyAutomation({ publishing: { processPublishQueue: async () => assert.fail('queue attempted') } }, { getSetting: async () => 'false' });
    await automation.processPublishQueue();
  } finally {
    delete process.env.PUBLISH_ENABLED;
  }
});
