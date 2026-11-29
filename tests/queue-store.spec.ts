import { describe, expect, it } from 'vitest';
import { QueueStore } from '../src/lib/queue-store';
import { QueueValidationError, type QueueOperation } from '../src/lib/batch-queue';

const file = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: 'application/pdf' });

function storeWith(ops: QueueOperation[]) {
  const registry = new Map(ops.map((o) => [o.id, o]));
  return new QueueStore(registry, async (arts) => ({
    entries: arts.map((a) => ({ artifactId: a.artifactId, status: 'saved' })),
    overall: 'complete',
  }));
}

const one: QueueOperation = {
  id: 'one',
  cardinality: { in: 'one', out: 'one' },
  acceptsPdf: true,
  run: async (_inputs, _options, ctx) => [
    { artifactId: ctx.itemId + ':one', filename: 'one.pdf', bytes: new Uint8Array([9]), mime: 'application/pdf' },
  ],
};

const many: QueueOperation = {
  id: 'many',
  cardinality: { in: 'many', out: 'one' },
  acceptsPdf: true,
  run: async (_inputs, _options, ctx) => [
    { artifactId: ctx.itemId + ':many', filename: 'many.pdf', bytes: new Uint8Array([9]), mime: 'application/pdf' },
  ],
};

describe('QueueStore enqueue (v0.13 audit P2-3)', () => {
  it('fan-outs N files into N items for a one-file operation', () => {
    const store = storeWith([one]);
    const items = store.enqueue('one' as never, [file('a.pdf'), file('b.pdf'), file('c.pdf')]);
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.inputs.length)).toEqual([1, 1, 1]);
    expect(store.queue.items).toHaveLength(3);
  });

  it('keeps ONE item for a many-file operation', () => {
    const store = storeWith([many]);
    const items = store.enqueue('many' as never, [file('a.pdf'), file('b.pdf')]);
    expect(items).toHaveLength(1);
    expect(items[0]!.inputs).toHaveLength(2);
  });

  it('surfaces an unknown operation as QueueValidationError (never a swallowed add)', () => {
    const store = storeWith([one]);
    expect(() => store.enqueue('missing' as never, [file('a.pdf')])).toThrow(QueueValidationError);
  });

  it('cardinalityIn drives the panel input mode', () => {
    const store = storeWith([one, many]);
    expect(store.cardinalityIn('one')).toBe('one');
    expect(store.cardinalityIn('many')).toBe('many');
    expect(store.cardinalityIn('unknown')).toBe('one');
  });
});
