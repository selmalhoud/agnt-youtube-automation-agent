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

test('review package validates real decoded media, thumbnail, and ordered captions', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const os = require('node:os');
  const sharp = require('sharp');
  const { runFFmpeg } = require('../utils/ffmpeg');
  const { verifyReviewPackage } = require('../utils/review-package');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'simply-qc-'));
  try {
    await runFFmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=0x0b1630:s=320x180:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', path.join(root, 'fixture.mp4')]);
    await sharp({ create: { width: 640, height: 360, channels: 3, background: '#73e4c5' } }).png().toFile(path.join(root, 'thumb.png'));
    await fs.writeFile(path.join(root, 'narration.txt'), 'Temporary baseline verification fixture, fully synthetic and intended for offline quality test only. '.repeat(2));
    const captions = path.join(root, 'captions.srt');
    await fs.writeFile(captions, '1\n00:00:00,100 --> 00:00:01,200\nFixture captions\n');
    const manifest = path.join(root, 'manifest.json');
    await fs.writeFile(manifest, JSON.stringify({ files: { video: 'fixture.mp4', thumbnail: 'thumb.png', captions: 'captions.srt', script: 'narration.txt' }, youtube: { title: 'Offline tests', description: 'A test fixture, not a real YouTube upload.', tags: ['one', 'two', 'three'] }, sources: [{ title: 'YouTube developer documentation', url: 'https://developers.google.com/youtube' }] }));
    const result = await verifyReviewPackage(manifest);
    assert.equal(result.cues, 1);
    assert.equal(result.sha256.video.length, 64);
    await assert.rejects(verifyReviewPackage(manifest, { launch: true }), /5–8/);
    await fs.writeFile(captions, '1\n00:00:00,100 --> 00:00:03,200\nFixture captions\n');
    await assert.rejects(verifyReviewPackage(manifest), /outside the video/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('roadmap persists across SQLite restart without overwriting edits or duplicating ideas', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const os = require('node:os');
  const { Database } = require('../database/db');
  const { seed } = require('../scripts/seed-simply-workshop');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'simply-db-'));
  const db = new Database();
  db.dbPath = path.join(root, 'workshop.db');
  process.env.EXPECTED_YOUTUBE_CHANNEL_ID = target;
  try {
    await db.initialize();
    assert.deepEqual(await seed(db), { added: 15, planned: 15 });
    await db.saveChannelProfile({ goal: 'An owner edit' });
    await db.close();
    await db.initialize();
    assert.deepEqual(await seed(db), { added: 0, planned: 15 });
    assert.equal((await db.getChannelProfile()).goal, 'An owner edit');
    assert.equal((await db.listContentIdeas()).length, 15);
    const backup = await db.backup();
    assert.ok((await fs.stat(backup)).size > 0);
  } finally {
    delete process.env.EXPECTED_YOUTUBE_CHANNEL_ID;
    await db.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});
