require('dotenv').config();
const { Database } = require('../database/db');
const profile = require('../projects/simply-ai-business/profile.json');
const roadmap = require('../projects/simply-ai-business/roadmap.json');

async function seed(database) {
  if (process.env.EXPECTED_YOUTUBE_CHANNEL_ID !== 'UC5R24X69uTWayunHxkACjrA') {
    throw new Error('Run this only in the exact Simply AI Business workshop. Select the supplied .env first.');
  }
  const db = database || new Database();
  if (!database) await db.initialize();
  try {
    const current = await db.getChannelProfile();
    if (current?.channel_name && !['My YouTube Channel', profile.channelName].includes(current.channel_name)) {
      throw new Error('This SQLite database already belongs to a different channel. Use a fresh workshop.');
    }
    if (await db.getSetting('simply_profile_seeded') !== 'true') {
      await db.saveChannelProfile(profile);
      await db.setSetting('simply_profile_seeded', 'true');
    }
    let added = 0;
    for (const topic of roadmap) {
      if (await db.getRow('SELECT id FROM content_ideas WHERE LOWER(TRIM(topic)) = LOWER(TRIM(?))', [topic])) continue;
      await db.createContentIdea({ topic, style: 'tutorial', rationale: 'Initial Simply AI Business roadmap. Verify current features, pricing, sources and real-demo readiness before production.' });
      added++;
    }
    return { added, planned: roadmap.length };
  } finally {
    if (!database) await db.close();
  }
}

if (require.main === module) seed().then(result => console.log(JSON.stringify(result))).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { seed };
