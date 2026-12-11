const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const sharp = require('sharp');
const { runFFmpeg, getFFprobePath } = require('./ffmpeg');
const { assertValidYouTubeMetadata } = require('./youtube-metadata-validator');

const exec = promisify(execFile);
const expectedFiles = {
  video: /\.mp4$/i, thumbnail: /\.(?:jpg|jpeg|png)$/i, captions: /\.srt$/i, script: /\.(?:md|txt)$/i
};

function srtTime(value) {
  const match = /^(\d{2}):([0-5]\d):([0-5]\d),(\d{3})$/.exec(value);
  if (!match) throw new Error('Invalid SRT timestamp');
  const [hours, minutes, seconds, millis] = match.slice(1).map(Number);
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function inspectCaptions(input, duration) {
  const entries = input.trim().split(/\r?\n\s*\r?\n/);
  let priorEnd = 0;
  for (const entry of entries) {
    const [index, range, ...text] = entry.trim().split(/\r?\n/);
    const [startToken, endToken, ...extra] = String(range || '').split(/\s+-->\s+/);
    if (!/^\d+$/.test(index) || !text.join('').trim() || !endToken || extra.length) throw new Error('Malformed or empty SRT cue');
    const start = srtTime(startToken);
    const end = srtTime(endToken);
    if (start + 0.002 < priorEnd || end <= start || end > duration + 0.1) throw new Error('SRT cues overlap or fall outside the video');
    priorEnd = end;
  }
  return entries.length;
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const buffer of createReadStream(file)) hash.update(buffer);
  return hash.digest('hex');
}

async function verifyReviewPackage(manifestFile, options = {}) {
  const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
  const root = await fs.realpath(path.dirname(manifestFile));
  if (!manifest.youtube || typeof manifest.youtube.title !== 'string' || [...manifest.youtube.title].length > 100 ||
      typeof manifest.youtube.description !== 'string' || Buffer.byteLength(manifest.youtube.description) > 5000) {
    throw new Error('Provide a title of up to 100 characters and a description of up to 5000 UTF-8 bytes');
  }
  const seo = assertValidYouTubeMetadata(manifest.youtube).value;
  if (!seo.description || seo.tags.length < 3) throw new Error('Provide a description and at least three tags');
  const paths = {};
  const sha256 = {};
  for (const [kind, re] of Object.entries(expectedFiles)) {
    const name = manifest.files?.[kind];
    if (!name || path.basename(name) !== name || !re.test(name)) throw new Error(`Provide a same-folder ${kind} file of the expected type`);
    paths[kind] = await fs.realpath(path.join(root, name));
    if (path.dirname(paths[kind]) !== root || !(await fs.stat(paths[kind])).isFile()) throw new Error(`${kind} is outside the review folder`);
    sha256[kind] = await digest(paths[kind]);
  }

  const { stdout } = await exec(getFFprobePath(), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', paths.video]);
  const media = JSON.parse(stdout);
  const duration = Number(media.format?.duration);
  const video = media.streams?.find(stream => stream.codec_type === 'video');
  const audio = media.streams?.find(stream => stream.codec_type === 'audio');
  if (!video || !audio || !Number.isFinite(duration) || duration <= 0) throw new Error('Expected a playable MP4 with video and narration streams');
  if (options.launch && (duration < 300 || duration > 480 || video.width < 1280 || video.height < 720)) throw new Error('Launch MP4 must be 5–8 minutes and at least 720p');
  await runFFmpeg(['-v', 'error', '-xerror', '-i', paths.video, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-']);
  const thumb = await sharp(paths.thumbnail).metadata();
  if (thumb.width < 640 || Math.abs(thumb.width / thumb.height - 16 / 9) > 0.012) throw new Error('Thumbnail must be 16:9 and at least 640px wide');
  const cues = inspectCaptions(await fs.readFile(paths.captions, 'utf8'), duration);
  const script = (await fs.readFile(paths.script, 'utf8')).trim();
  if (script.length < 100) throw new Error('Narration script is missing or too short');
  if (!Array.isArray(manifest.sources) || !manifest.sources.length || manifest.sources.some(source => {
    try { return !source.title || !['https:', 'http:'].includes(new URL(source.url).protocol); }
    catch (_error) { return true; }
  })) throw new Error('Provide sources with titles and valid URLs');
  return { manifest, seo, paths, sha256, duration, resolution: `${video.width}×${video.height}`, cues, script, thumbnail: { width: thumb.width, height: thumb.height } };
}

module.exports = { verifyReviewPackage, inspectCaptions };
