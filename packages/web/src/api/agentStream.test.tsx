// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STILLE_MS, useAgentStream, WIEDERVERBINDEN_MS } from './agentStream';

class FakeEventSource {
  static instanzen: FakeEventSource[] = [];
  static CLOSED = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  geschlossen = false;
  listener = new Map<string, (e: MessageEvent) => void>();
  constructor(public url: string) { FakeEventSource.instanzen.push(this); }
  addEventListener(art: string, fn: (e: MessageEvent) => void) { this.listener.set(art, fn); }
  close() { this.geschlossen = true; this.readyState = 2; }
  sende(art: string, daten: unknown) { this.listener.get(art)?.({ data: JSON.stringify(daten) } as MessageEvent); }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); FakeEventSource.instanzen = []; });

describe('useAgentStream', () => {
  it('öffnet nach einem endgültigen Abbruch eine neue Verbindung ab der letzten Nummer', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const empfangen: number[] = [];
    const verbunden: boolean[] = [];
    const { unmount } = renderHook(() => useAgentStream(7, (e) => empfangen.push(e.nr), (o) => verbunden.push(o)));
    const erste = FakeEventSource.instanzen[0]!;
    expect(erste.url).toBe('/api/agent/unterhaltungen/7/stream');
    erste.sende('status', { nr: 3, unterhaltungId: 7, zeitpunkt: '', art: 'status', status: 'denkt' });
    // Vorübergehender Fehler: der Browser verbindet selbst neu, der Hook greift nicht ein.
    erste.readyState = 0;
    erste.onerror?.();
    vi.advanceTimersByTime(WIEDERVERBINDEN_MS[0]!);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    // Endgültiger Abbruch (z. B. 502 vom Proxy): neue EventSource mit ?ab=3 nach der Wartezeit.
    erste.readyState = 2;
    erste.onerror?.();
    expect(FakeEventSource.instanzen).toHaveLength(1);
    vi.advanceTimersByTime(WIEDERVERBINDEN_MS[0]!);
    const zweite = FakeEventSource.instanzen[1]!;
    expect(zweite.url).toBe('/api/agent/unterhaltungen/7/stream?ab=3');
    zweite.onopen?.();
    zweite.sende('status', { nr: 4, unterhaltungId: 7, zeitpunkt: '', art: 'status', status: 'bereit' });
    expect(empfangen).toEqual([3, 4]);
    expect(verbunden).toEqual([false, false, true]);
    unmount();
    expect(zweite.geschlossen).toBe(true);
  });

  it('baut eine still gewordene Verbindung neu auf; ping hält sie am Leben', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    renderHook(() => useAgentStream(7, () => undefined));
    const erste = FakeEventSource.instanzen[0]!;
    erste.onopen?.();
    erste.sende('status', { nr: 5, unterhaltungId: 7, zeitpunkt: '', art: 'status', status: 'denkt' });
    vi.advanceTimersByTime(STILLE_MS - 1);
    erste.listener.get('ping')?.({ data: '{}' } as MessageEvent);
    vi.advanceTimersByTime(STILLE_MS - 1);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    vi.advanceTimersByTime(1 + WIEDERVERBINDEN_MS[0]!);
    expect(erste.geschlossen).toBe(true);
    expect(FakeEventSource.instanzen[1]!.url).toBe('/api/agent/unterhaltungen/7/stream?ab=5');
  });

  it('verbindet nach dem Abmelden nicht mehr neu', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const { unmount } = renderHook(() => useAgentStream(7, () => undefined));
    const erste = FakeEventSource.instanzen[0]!;
    erste.readyState = 2;
    erste.onerror?.();
    unmount();
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instanzen).toHaveLength(1);
  });
});
