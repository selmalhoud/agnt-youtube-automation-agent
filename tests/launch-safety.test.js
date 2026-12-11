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

test('official OAuth uses PKCE and refuses detached, replayed and wrong-channel callbacks', async () => {
  const express = require('express');
  const { registerYouTubeOAuth, scopes } = require('../utils/web-youtube-oauth');
  const app = express();
  const config = {
    API_KEY: 'fixture', EXPECTED_YOUTUBE_CHANNEL_ID: target,
    YOUTUBE_WEB_CLIENT_ID: 'web-client-fixture', YOUTUBE_WEB_CLIENT_SECRET: 'fake',
    YOUTUBE_REDIRECT_URI: 'https://preview.example.test/oauth/youtube/callback'
  };
  let selected = 'wrong';
  let saved = 0;
  let exchanged = 0;
  let pending;
  const creds = { tokens: {}, saveTokens: async () => { saved++; } };
  registerYouTubeOAuth(app, (req, res, next) => req.get('x-api-key') === 'fixture' ? next() : res.sendStatus(401), creds, {
    config,
    auth: {
      generateAuthUrl: opts => { pending = opts; return 'https://accounts.google.com/o/oauth2/v2/auth'; },
      getToken: async opts => {
        exchanged++;
        assert.equal(opts.redirect_uri, config.YOUTUBE_REDIRECT_URI);
        assert.ok(opts.codeVerifier.length > 40);
        return { tokens: { refresh_token: 'fixture-token', scope: scopes.join(' ') } };
      }
    },
    createYouTube: () => client([channel(selected)]), tokenAuth: () => ({ setCredentials() {} })
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const root = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(root + '/api/oauth/youtube/start', { method: 'POST' })).status, 401);
    async function authorize() {
      const started = await fetch(root + '/api/oauth/youtube/start', { method: 'POST', headers: { 'x-api-key': 'fixture' } });
      assert.equal(started.status, 200);
      assert.equal(pending.code_challenge_method, 'S256');
      const cookie = started.headers.get('set-cookie');
      assert.match(cookie, /Secure/);
      assert.match(cookie, /HttpOnly/);
      return { callback: `${root}/oauth/youtube/callback?code=testing&state=${pending.state}`, headers: { cookie: cookie.split(';')[0] } };
    }
    let flow = await authorize();
    assert.equal((await fetch(flow.callback)).status, 400);
    assert.equal(exchanged, 0);
    assert.equal((await fetch(flow.callback, { headers: flow.headers })).status, 409);
    assert.equal(saved, 0);
    assert.equal((await fetch(flow.callback, { headers: flow.headers })).status, 400);
    selected = target;
    flow = await authorize();
    const good = await fetch(flow.callback, { headers: flow.headers });
    assert.equal(good.status, 200);
    assert.match(await good.text(), new RegExp(target));
    assert.equal(saved, 1);
    assert.equal(exchanged, 2);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
