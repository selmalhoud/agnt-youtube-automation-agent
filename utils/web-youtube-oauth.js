const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const { google } = require('googleapis');
const { verifyExpectedYouTubeChannel } = require('./expected-youtube-channel');

const scopes = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
  // YouTube captions require this scope. It also permits other channel writes.
  'https://www.googleapis.com/auth/youtube.force-ssl'
];

function same(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
    /^[a-zA-Z0-9_-]+$/.test(a) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function registerYouTubeOAuth(app, protect, credentials, options = {}) {
  const config = options.config || process.env;
  const expected = config.EXPECTED_YOUTUBE_CHANNEL_ID;
  const redirect = config.YOUTUBE_REDIRECT_URI;
  if (!config.YOUTUBE_WEB_CLIENT_ID || !config.YOUTUBE_WEB_CLIENT_SECRET || !redirect || !expected) return;
  const uri = new URL(redirect);
  if (uri.protocol !== 'https:' || uri.pathname !== '/oauth/youtube/callback' || uri.search || uri.hash || uri.username || uri.password) {
    throw new Error('Register the exact HTTPS /oauth/youtube/callback address in Google Auth Platform');
  }
  const auth = options.auth || new google.auth.OAuth2(config.YOUTUBE_WEB_CLIENT_ID, config.YOUTUBE_WEB_CLIENT_SECRET, redirect);
  const createYouTube = options.createYouTube || (oauth => google.youtube({ version: 'v3', auth: oauth }));
  const now = options.now || Date.now;
  let attempt;

  app.post('/api/oauth/youtube/start', protect, (req, res) => {
    if (!config.API_KEY) return res.status(503).json({ error: 'Set API_KEY before starting authorization' });
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    attempt = { state, verifier, expires: now() + 10 * 60 * 1000 };
    res.cookie('yaa_google_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/oauth/youtube/callback', maxAge: 600000 });
    res.set('Cache-Control', 'no-store').json({ url: auth.generateAuthUrl({
      access_type: 'offline', prompt: 'consent select_account', scope: scopes, state,
      code_challenge: challenge, code_challenge_method: 'S256'
    }) });
  });

  app.get('/oauth/youtube/callback', async (req, res) => {
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
    const cookieName = 'yaa_google_state=';
    const cookie = req.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName))?.slice(cookieName.length);
    if (!attempt || attempt.expires < now() || !same(req.query.state, attempt.state) || !same(cookie, attempt.state)) {
      return res.status(400).type('text').send('Authorization expired or did not start in this browser. Restart from the dashboard.');
    }
    const { verifier } = attempt;
    attempt = null;
    res.clearCookie('yaa_google_state', { path: '/oauth/youtube/callback' });
    if (typeof req.query.code !== 'string') return res.status(400).type('text').send('Google did not grant access. No changes were made.');
    try {
      const { tokens } = await auth.getToken({ code: req.query.code, codeVerifier: verifier, redirect_uri: redirect });
      if (!tokens.refresh_token) return res.status(409).type('text').send('Google did not return offline access. Restart authorization and grant consent.');
      const scopesGranted = new Set(String(tokens.scope || '').split(/\s+/));
      if (!scopes.every(scope => scopesGranted.has(scope))) return res.status(409).type('text').send('Some permissions were not granted. No credentials were saved.');
      const tokenAuth = options.tokenAuth ? options.tokenAuth(tokens) : new google.auth.OAuth2(config.YOUTUBE_WEB_CLIENT_ID, config.YOUTUBE_WEB_CLIENT_SECRET, redirect);
      tokenAuth.setCredentials(tokens);
      const channel = await verifyExpectedYouTubeChannel(createYouTube(tokenAuth), expected);
      const previous = credentials.tokens;
      credentials.tokens = { ...previous, youtube: tokens };
      try {
        await credentials.saveTokens();
      } catch (error) {
        credentials.tokens = previous;
        throw error;
      }
      return res.type('text').send(`Verified YouTube channel ${channel.snippet?.title || expected} (${expected}). Restart the dashboard to load authorization. No uploads were made.`);
    } catch (error) {
      if (error.code === 'CHANNEL_MISMATCH') return res.status(409).type('text').send('Google authorized a different channel. Restart and select the intended channel. No credentials were saved.');
      return res.status(502).type('text').send('Google authorization could not be checked. No videos were uploaded. Check the Google Cloud client and retry.');
    }
  });
  return true;
}

module.exports = { registerYouTubeOAuth, scopes };
