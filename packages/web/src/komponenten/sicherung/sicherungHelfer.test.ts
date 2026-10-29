import { describe, expect, it } from 'vitest';
import { bestaetigungPasst, groesse, jahreKurz, jahresVergleich, tagDe, zeitpunktDe } from './sicherungHelfer';

describe('sicherungHelfer', () => {
  it('formatiert Zeitpunkte in Europe/Berlin', () => {
    expect(zeitpunktDe('2026-10-28T17:03:11.000Z')).toBe('28.10.2026, 18:03');
    expect(tagDe('2026-10-28T23:30:00.000Z')).toBe('29.10.2026');
  });

  it('prüft die Bestätigung', () => {
    expect(bestaetigungPasst(' 28.10.2026 ', '2026-10-28')).toBe(true);
    expect(bestaetigungPasst('28.10.26', '2026-10-28')).toBe(false);
  });

  it('stellt Jahre gegenüber und fasst sie zusammen', () => {
    const archiv = { firma: '', belege: 0, letzteAenderung: null, jahre: [{ jahr: 2025, status: 'abgeschlossen', buchungen: 40 }] };
    const aktuell = { ...archiv, jahre: [{ jahr: 2025, status: 'abgeschlossen', buchungen: 40 }, { jahr: 2026, status: 'offen', buchungen: 3 }] };
    expect(jahresVergleich(archiv, aktuell)).toEqual([
      { jahr: 2025, archiv: { status: 'abgeschlossen', buchungen: 40 }, aktuell: { status: 'abgeschlossen', buchungen: 40 } },
      { jahr: 2026, archiv: null, aktuell: { status: 'offen', buchungen: 3 } },
    ]);
    expect(jahreKurz(aktuell.jahre)).toBe('2025–2026 · 43 Buchungen');
    expect(jahreKurz([{ jahr: 2026, status: 'offen', buchungen: 1 }])).toBe('2026 · 1 Buchung');
    expect(jahreKurz([])).toBe('–');
    expect(groesse(5_000)).toBe('5 KB');
    expect(groesse(3_400_000)).toBe('3,2 MB');
  });
});
