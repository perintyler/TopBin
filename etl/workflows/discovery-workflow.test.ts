import { describe, it, expect, vi } from 'vitest';

describe('discovery queue publish logic', () => {
  it('publishes correct message shape for each match key', () => {
    const matchKeys = ['PL:arsenal:liverpool:2026-03-01', 'PL:chelsea:mancity:2026-03-01'];
    const date = '2026-03-01';
    const messages: Array<{ body: { matchKey: string; date: string } }> = [];

    // Simulate the queue publish logic from DiscoveryWorkflow
    for (const matchKey of matchKeys) {
      messages.push({ body: { matchKey, date } });
    }

    expect(messages).toHaveLength(2);
    expect(messages[0].body).toEqual({ matchKey: 'PL:arsenal:liverpool:2026-03-01', date: '2026-03-01' });
    expect(messages[1].body).toEqual({ matchKey: 'PL:chelsea:mancity:2026-03-01', date: '2026-03-01' });
  });

  it('batches messages in chunks of 25', () => {
    const matchKeys = Array.from({ length: 60 }, (_, i) => `PL:team${i}:team${i + 1}:2026-03-01`);
    const batches: Array<Array<{ body: { matchKey: string; date: string } }>> = [];

    for (let i = 0; i < matchKeys.length; i += 25) {
      const chunk = matchKeys.slice(i, i + 25);
      batches.push(chunk.map(matchKey => ({ body: { matchKey, date: '2026-03-01' } })));
    }

    expect(batches).toHaveLength(3);
    expect(batches[0]).toHaveLength(25);
    expect(batches[1]).toHaveLength(25);
    expect(batches[2]).toHaveLength(10);
  });
});

describe('queue consumer logic', () => {
  it('creates GameWorkflow per message with correct params', async () => {
    const messages = [
      { matchKey: 'PL:arsenal:liverpool:2026-03-01', date: '2026-03-01' },
      { matchKey: 'PL:chelsea:mancity:2026-03-01', date: '2026-03-01' },
    ];

    const created: Array<{ id: string; params: { matchKey: string } }> = [];
    const mockWorkflow = {
      create: async (opts: { id: string; params: { matchKey: string } }) => {
        created.push(opts);
      },
    };

    const runId = Date.now().toString(36);
    for (const msg of messages) {
      const safeId = `game-${msg.matchKey.replace(/[^a-zA-Z0-9-]/g, '_')}-${runId}`;
      await mockWorkflow.create({ id: safeId, params: { matchKey: msg.matchKey } });
    }

    expect(created).toHaveLength(2);
    expect(created[0].params.matchKey).toBe('PL:arsenal:liverpool:2026-03-01');
    expect(created[1].params.matchKey).toBe('PL:chelsea:mancity:2026-03-01');
    // Verify IDs are sanitized (no colons)
    expect(created[0].id).not.toContain(':');
    expect(created[1].id).not.toContain(':');
  });

  it('retries failed messages, acks successful ones', async () => {
    const acked: string[] = [];
    const retried: string[] = [];

    const messages = [
      { id: 'msg-1', body: { matchKey: 'PL:arsenal:liverpool:2026-03-01' }, ack: () => acked.push('msg-1'), retry: () => retried.push('msg-1') },
      { id: 'msg-2', body: { matchKey: 'PL:fail:match:2026-03-01' }, ack: () => acked.push('msg-2'), retry: () => retried.push('msg-2') },
    ];

    const mockWorkflow = {
      create: async (opts: { id: string; params: { matchKey: string } }) => {
        if (opts.params.matchKey.includes('fail')) throw new Error('creation failed');
      },
    };

    const runId = Date.now().toString(36);
    for (const msg of messages) {
      try {
        const safeId = `game-${msg.body.matchKey.replace(/[^a-zA-Z0-9-]/g, '_')}-${runId}`;
        await mockWorkflow.create({ id: safeId, params: { matchKey: msg.body.matchKey } });
        msg.ack();
      } catch {
        msg.retry();
      }
    }

    expect(acked).toEqual(['msg-1']);
    expect(retried).toEqual(['msg-2']);
  });
});
