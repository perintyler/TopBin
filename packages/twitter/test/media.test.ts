import { expect, it } from 'vitest';
import { parseTweetEntry } from '../src/api-client';

it('takes the duration and preview from a real video and prefers a mobile MP4 over GIF or HLS', () => {
  const variants = [600000, 2200000, 1300000].map(bitrate => ({
    content_type: 'video/mp4', bitrate, url: bitrate + '.mp4',
  }));
  const video = {
    type: 'video', media_url_https: 'pitch.jpg',
    video_info: { duration_millis: 29400, variants: [...variants, { content_type: 'application/x-mpegURL', url: 'video.m3u8' }] },
  };
  const media = [{ ...video, type: 'animated_gif', media_url_https: 'gif.jpg' }, video];
  const legacy = { full_text: 'Goal!', extended_entities: { media } };
  const result = parseTweetEntry({ content: { itemContent: { tweet_results: { result: { legacy } } } } });
  expect(result).toMatchObject({ durationSeconds: 29, videoUrl: '1300000.mp4', thumbnailUrl: 'pitch.jpg' });
});
