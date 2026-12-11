async function verifyExpectedYouTubeChannel(youtube, expected = process.env.EXPECTED_YOUTUBE_CHANNEL_ID) {
  if (expected && !/^UC[A-Za-z0-9_-]{22}$/.test(expected)) {
    throw Object.assign(new Error('EXPECTED_YOUTUBE_CHANNEL_ID must be an exact YouTube channel ID'), { code: 'CHANNEL_ID_INVALID', status: 409 });
  }
  const result = await youtube.channels.list({ part: 'snippet', mine: true, maxResults: 2 });
  const channels = result.data?.items || [];
  const channel = channels[0];
  if (!channel || (expected && (channels.length !== 1 || channel.id !== expected || result.data?.nextPageToken))) {
    throw Object.assign(new Error(expected
      ? `Google authorized a different or ambiguous YouTube channel. Reauthorize the exact channel ${expected}.`
      : 'The authorized Google account does not expose a YouTube channel'), { code: 'CHANNEL_MISMATCH', status: 409 });
  }
  return channel;
}

module.exports = { verifyExpectedYouTubeChannel };
