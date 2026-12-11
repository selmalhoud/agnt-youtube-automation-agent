require('dotenv').config();
const fs = require('node:fs/promises');
const { Database } = require('../database/db');
const { parseThumbnailReach } = require('../utils/thumbnail-reach');

async function main() {
  const [file, createdAt] = process.argv.slice(2);
  if (!file || !createdAt) throw new Error('Use: npm run analytics:reach -- private-report.csv REPORT_CREATION_TIMESTAMP');
  const rows = parseThumbnailReach(await fs.readFile(file, 'utf8'), process.env.EXPECTED_YOUTUBE_CHANNEL_ID, createdAt);
  const db = new Database();
  await db.initialize();
  try {
    for (const row of rows) await db.upsertThumbnailReach(row);
    console.log(`Processed ${rows.length} authorized YouTube reach rows. No data was published.`);
  } finally {
    await db.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
