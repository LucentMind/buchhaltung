import { zeitraumGrenzen, type UstWerte, type UstvaZeitraum } from '@buchhaltung/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connect';
import { Abschluss } from '../src/dienste/abschluss';
import { Anlagen } from '../src/dienste/anlagen';
import { ustUebersicht, ustWerte } from '../src/dienste/auswertungen';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { saldoBis } from '../src/dienste/salden';
import { testDb } from './helfer';

let db: Db;
let buchungen: Buchungen;
let abschluss: Abschluss;
const buche = (datum: string, bruttoCent: number, gegenkonto: string, richtung: 'ausgabe' | 'einnahme', steuerschluessel: 'UST19' | 'UST7' | 'VST19' | 'IGE19' | 'RC19_EU' | 'KEIN') =>
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum, text: 'x', richtung, bruttoCent, finanzkonto: '1200', gegenkonto, steuerschluessel });

beforeEach(() => {
  db = testDb();
  db.prepare("INSERT INTO konto (nummer, name, typ) VALUES ('4930', 'Bürobedarf', 'aufwand')").run();
  const jahre = new Geschaeftsjahre(db);
  buchungen = new Buchungen(db, jahre);
  abschluss = new Abschluss(db, jahre, buchungen, new Anlagen(db, jahre));
});

describe('ustWerte', () => {
  it('Summe der Monate ergibt die Jahreswerte, ohne USt-Verrechnung', () => {
    buche('2025-01-15', 11_900, '8400', 'einnahme', 'UST19');
    buche('2025-02-10', 11_900, '4930', 'ausgabe', 'VST19');
    buche('2025-03-01', 10_000, '4930', 'ausgabe', 'IGE19');
    buche('2025-11-05', 5_000, '4806', 'ausgabe', 'RC19_EU');
    buche('2025-12-20', 10_700, '8300', 'einnahme', 'UST7');
    abschluss.ausfuehren(2025, 'ust');
    const jahr = ustWerte(db, '2025-01-01', '2025-12-31');
    const monate = Array.from({ length: 12 }, (_, i) => zeitraumGrenzen(2025, String(i + 1).padStart(2, '0') as UstvaZeitraum)).map(({ von, bis }) => ustWerte(db, von, bis));
    for (const k of Object.keys(jahr) as (keyof UstWerte)[]) expect(monate.reduce((s, w) => s + w[k], 0), k).toBe(jahr[k]);
    expect(ustWerte(db, '2025-01-01', '2025-01-31')).toMatchObject({ umsatz19Cent: 10_000, ust19GebuchtCent: 1_900 });
    expect(jahr).toMatchObject({ vorsteuerCent: 1_900, igErwerbCent: 10_000, igErwerbSteuerCent: 1_900, rcEuCent: 5_000, rcEuSteuerGebuchtCent: 950, umsatz7Cent: 10_000, ust7GebuchtCent: 700 });
  });

  it('Storno zählt im Zeitraum des Stornodatums', () => {
    const b = buche('2025-01-15', 11_900, '8400', 'einnahme', 'UST19');
    buchungen.stornieren(b.id, '2025-02-03');
    expect(ustWerte(db, '2025-01-01', '2025-01-31').umsatz19Cent).toBe(10_000);
    expect(ustWerte(db, '2025-02-01', '2025-02-28').umsatz19Cent).toBe(-10_000);
  });

  it('1781 zählt zu den Vorauszahlungen und wird zum 31.12. auf 1790 verrechnet', () => {
    buche('2025-02-10', 12_300, '1781', 'ausgabe', 'KEIN');
    buche('2025-04-10', 5_000, '1780', 'ausgabe', 'KEIN');
    expect(ustUebersicht(db, 2025).vorauszahlungenCent).toBe(17_300);
    expect(ustUebersicht(db, 2025).konten.map((k) => k.konto)).toContain('1781');
    abschluss.ausfuehren(2025, 'ust');
    expect(saldoBis(db, '1781', '2025-12-31')).toBe(0);
    expect(saldoBis(db, '1790', '2025-12-31')).toBe(17_300);
  });
});
