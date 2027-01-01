import { it, expect } from 'vitest';
import { rankPlays, describePlay } from '../src/plays';
import { toCamel } from '../src/helpers';
import { isPublicPath } from '../../../src/middleware/auth';
import { learn } from '../../../app/src/lib/taste.js';

const goal = { id:'goal', match_key: 'one', home_team:'Liverpool', away_team:'Arsenal', league_code:'PL',
  title:'Chiesa scores!', events: JSON.stringify([{type:'goal',player:'Federico Chiesa',minute:34}]),
  video_url:'a.mp4', duration_seconds: 20, match_date: new Date().toISOString() };

it('groups only a unique scorer and fixture, retaining the other angle ID', () => {
  const rows = rankPlays([{...goal},{...goal,id:'angle',video_url:'b.mp4'},
    {...goal,id:'other',match_key:'two',video_url:'c.mp4'}],new Map());
  expect(rows).toHaveLength(2);
  expect(rows.find(r=>r.match_key==='one')?.alternate_ids).toHaveLength(1);
  expect(describePlay(goal).player).toBe('Federico Chiesa');
  expect(describePlay({...goal,events:'invalid'}).player).toBe('');
  expect(describePlay({...goal,title:'A huge save against Chiesa'}).playType).toBe('Save');
});

it('boosts favorites and learns from viewing without treating startup failures as skips', () => {
  const h = {homeTeam:'Liverpool', playType:'Goal', featuredPlayer:'Federico Chiesa'};
  let preferences = learn(new Map(),h,{seconds:0,completion:0});
  expect(preferences.size).toBe(0);
  preferences = learn(preferences,h,{seconds:1,completion:.04});
  expect(preferences.get('type:Goal')).toBeLessThan(0);
  preferences = learn(preferences,h,{seconds:32,completion:1,rewatches:1});
  expect(preferences.get('type:Goal')).toBeGreaterThan(0);
  const top = rankPlays([{...goal}, {...goal, title:'Great save!', id:'save',video_url:'b.mp4'}],
    new Map([['type:Save',5]]));
  expect(top[0].id).toBe('save');
});

it('selects mobile delivery without replacing the fallback with an unrelated host', () => {
  const h = toCamel({content_type:'play',video_url:'legacy.mp4',raw_json:JSON.stringify({playback:{
    mobile:'https://video.twimg.com/a.mp4',high:'https://bad.example/x.mp4',low:'https://video.twimg.com/b.mp4'
  }})});
  expect(h.videoUrl).toBe('https://video.twimg.com/a.mp4');
  expect(h.lowUrl).toBe('https://video.twimg.com/b.mp4');
  expect(h.originalUrl).toBeUndefined();
  expect(h.rawJson).toBeUndefined();
});

it('leaves account writes and maintenance endpoints protected', () => {
  for (const path of ['/','/api/feed/batch','/highlights/a']) expect(isPublicPath(path)).toBe(true);
  for (const path of ['/api/admin','/api/etl','/api/like/1','/api/watched/1','/api/me','/api/feed/next']) expect(isPublicPath(path)).toBe(false);
});
