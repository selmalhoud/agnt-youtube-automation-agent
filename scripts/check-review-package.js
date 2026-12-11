const { verifyReviewPackage } = require('../utils/review-package');
const { resolve } = require('node:path');

async function main() {
  const manifest = process.argv[2];
  if (!manifest) throw new Error('Use: npm run review:check -- path/to/manifest.json [--launch]');
  const result = await verifyReviewPackage(resolve(manifest), { launch: process.argv.includes('--launch') });
  console.log(JSON.stringify({
    status: 'technical_checks_passed', title: result.seo.title, durationSeconds: Math.round(result.duration * 100) / 100,
    resolution: result.resolution, captionCues: result.cues, thumbnail: result.thumbnail, checksum: result.sha256,
    outstanding: 'Review narration and captions against playback, visual quality, facts, links, and licensing before approval. No upload was attempted.'
  }, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
