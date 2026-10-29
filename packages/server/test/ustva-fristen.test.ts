import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connect';
import { Buchungen } from '../src/dienste/buchungen';
import { fristenUebersicht } from '../src/dienste/fristen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { pruefungen } from '../src/dienste/pruefungen';
import { markiereUebermittelt, schreibeUstvaEinstellung } from '../src/dienste/ustva';
import { testDb } from './helfer';

let db: Db;
let buchungen: Buchungen;
const JETZT = '2026-03-20T08:00:00.000Z';
const buche = (datum: string, bruttoCent: number, gegenkonto: string, richtung: 'ausgabe' | 'einnahme', steuerschluessel: 'UST19' | 'KEIN') =>
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum, text: 'x', richtung, bruttoCent, finanzkonto: '1200', gegenkonto, steuerschluessel });

beforeEach(() => {
  db = testDb();
  buchungen = new Buchungen(db, new Geschaeftsjahre(db));
});

describe('UStVA-Fristen', () => {
  it('liefert begonnene Zeiträume mit Verweis; erledigt aus der ersten Übermittlung bzw. der Buchung auf 1781', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: true, svzCent: 1_000 }, JETZT);
    buche('2026-01-10', 11_900, '8400', 'einnahme', 'UST19');
    markiereUebermittelt(db, 2026, '01', { uebermitteltAm: '2026-03-05', notiz: '' }, '2026-03-20', JETZT);
    buche('2026-02-10', 1_000, '1781', 'ausgabe', 'KEIN');
    const alle = fristenUebersicht(db, '2026-03-20');
    const f = alle.filter((x) => x.art === 'ustva' || x.art === 'ustva_svz');
    expect(f.map((x) => [x.art, x.zeitraum, x.faelligAm, x.erledigtAm, x.ueberfaellig])).toEqual([
      ['ustva_svz', null, '2026-02-10', '2026-02-10', false],
      ['ustva', '01', '2026-03-10', '2026-03-05', false],
      ['ustva', '02', '2026-04-10', null, false],
      ['ustva', '03', '2026-05-11', null, false],
    ]);
    expect(f[1]).toMatchObject({ name: 'USt-Voranmeldung Januar', ziel: '/voranmeldung?jahr=2026&zeitraum=01' });
    expect(alle.find((x) => x.art === 'ust')).toMatchObject({ zeitraum: null, ziel: null });
  });

  it('keine Einträge ohne Einrichtung oder bei Befreiung', () => {
    buche('2026-01-10', 11_900, '8400', 'einnahme', 'UST19');
    expect(fristenUebersicht(db, '2026-03-20').some((x) => x.art === 'ustva')).toBe(false);
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'keine', dauerfrist: false, svzCent: null }, JETZT);
    expect(fristenUebersicht(db, '2026-03-20').some((x) => x.art === 'ustva')).toBe(false);
  });
});

describe('Prüfung USTVA_ABWEICHUNG', () => {
  it('meldet abweichende Voranmeldungen als Hinweis', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: false, svzCent: null }, JETZT);
    buche('2026-03-05', 11_900, '8400', 'einnahme', 'UST19');
    markiereUebermittelt(db, 2026, '03', { uebermitteltAm: '2026-04-09', notiz: '' }, '2026-05-20', JETZT);
    expect(pruefungen(db, 2026).some((p) => p.code === 'USTVA_ABWEICHUNG')).toBe(false);
    buche('2026-03-20', 11_900, '8400', 'einnahme', 'UST19');
    expect(pruefungen(db, 2026).find((p) => p.code === 'USTVA_ABWEICHUNG')).toEqual({
      code: 'USTVA_ABWEICHUNG', grad: 'hinweis', bereich: 'laufend', text: 'Voranmeldung 03/2026 weicht von den Büchern ab (Kz 81, 83); berichtigte Voranmeldung prüfen',
    });
  });
});
