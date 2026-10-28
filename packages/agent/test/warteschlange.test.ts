import { describe, expect, it } from 'vitest';
import { Warteschlange } from '../src/warteschlange';

describe('Warteschlange', () => {
  it('liefert gepushte Elemente in Reihenfolge und endet nach schliessen()', async () => {
    const q = new Warteschlange<number>();
    q.push(1);
    const gelesen: number[] = [];
    const lauf = (async () => { for await (const x of q) gelesen.push(x); })();
    q.push(2);
    await new Promise((r) => setTimeout(r, 0));
    q.push(3);
    q.schliessen();
    await lauf;
    expect(gelesen).toEqual([1, 2, 3]);
  });
  it('wartet, bis etwas kommt', async () => {
    const q = new Warteschlange<string>();
    const it = q[Symbol.asyncIterator]();
    const p = it.next();
    q.push('a');
    expect(await p).toEqual({ value: 'a', done: false });
    q.schliessen();
    expect((await it.next()).done).toBe(true);
  });
});
