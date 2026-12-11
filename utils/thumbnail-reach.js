const REACH_FIELDS = ['date', 'channel_id', 'video_id', 'video_thumbnail_impressions', 'video_thumbnail_impressions_ctr'];

// Only the official Reach Basic report is accepted; its identifiers and metrics
// are plain CSV columns (no free-form titles). Column order may change.
function parseThumbnailReach(csv, expectedChannel, reportCreatedAt) {
  if (!/^UC[A-Za-z0-9_-]{22}$/.test(expectedChannel || '')) throw new Error('An exact authorized channel is mandatory');
  const created = new Date(reportCreatedAt);
  if (!Number.isFinite(created.getTime())) throw new Error('Pass the Reporting API report creation time');
  const [heading, ...lines] = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const cols = heading.split(',');
  const indices = REACH_FIELDS.map(field => cols.indexOf(field));
  if (indices.some(index => index === -1)) throw new Error('Not a YouTube channel_reach_basic_a1 report');
  return lines.filter(Boolean).map(line => {
    const fields = line.split(',');
    const [rawDate, channel, videoId, printedImpressions, printedRate] = indices.map(index => fields[index]);
    const day = /^\d{8}$/.test(rawDate) ? rawDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : rawDate;
    const impressions = Number(printedImpressions);
    const clickRate = Number(printedRate);
    if (channel !== expectedChannel) throw new Error('Report belongs to another channel');
    const normalizedDate = new Date(`${day}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(normalizedDate.getTime()) || normalizedDate.toISOString().slice(0, 10) !== day ||
      !/^[A-Za-z0-9_-]{11}$/.test(videoId) || !/^\d+$/.test(printedImpressions) || !Number.isSafeInteger(impressions) ||
      !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(printedRate) || !Number.isFinite(clickRate) || clickRate < 0 || clickRate > 1) {
      throw new Error('Reach report has an invalid date, ID, impressions or click-rate fraction');
    }
    return { day, videoId, impressions, clickRate, reportCreatedAt: created.toISOString() };
  });
}

module.exports = { parseThumbnailReach };
