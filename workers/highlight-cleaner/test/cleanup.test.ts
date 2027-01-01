import { expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import worker from '../src/index';

it('keeps colliding legacy URLs, checks dead plays and tolerates transient failures on repeated runs', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(`CREATE TABLE highlights (id TEXT, source TEXT, video_url TEXT, video_embed TEXT,
    content_type TEXT, published_at TEXT DEFAULT CURRENT_TIMESTAMP, fetched_at TEXT DEFAULT CURRENT_TIMESTAMP,
    video_dead INTEGER DEFAULT 0, UNIQUE(source, video_url));
    INSERT INTO highlights (id,source,video_url,content_type) VALUES
    ('alias','reddit','https://v.redd.it/abc','highlight'),
    ('hls','reddit','https://v.redd.it/abc/HLSPlaylist.m3u8','highlight'),
    ('raw','reddit','https://v.redd.it/def','highlight'),
    ('dead','twitter','https://video.twimg.com/dead.mp4','play'),
    ('temp','twitter','https://video.twimg.com/temp.mp4','play');`);
  const DB = { prepare(sql: string) {
    return {
      bind(...args: string[]) { return { run() {
        db.run(sql, args);
        return { meta: { changes: db.getRowsModified() } };
      } }; },
      all() {
        const rows = db.exec(sql)[0];
        return { results: rows?.values.map(v => Object.fromEntries(rows.columns.map((k,i)=>[k,v[i]]))) ?? [] };
      },
    };
  } } as unknown as D1Database;
  vi.stubGlobal('fetch', async (url: string) => new Response(null, { status: url.includes('dead') ? 410 : 503 }));
  try {
    const run = async () => (await worker.fetch(new Request('https://highlight-cleaner/plays', { method: 'POST' }), { DB })).json();
    expect(await run()).toEqual({ checked: 2, dead: 1, repaired: 1 });
    expect(await run()).toEqual({ checked: 1, dead: 0, repaired: 0 });
    expect(db.exec('SELECT count(*) FROM highlights')[0].values[0][0]).toBe(5);
    expect(db.exec("SELECT video_url FROM highlights WHERE id='alias'")[0].values[0][0]).toBe('https://v.redd.it/abc');
  } finally { vi.unstubAllGlobals(); db.close(); }
});
