import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connect';
import { Abschluss } from '../src/dienste/abschluss';
import { Anlagen } from '../src/dienste/anlagen';
import { ustUebersicht } from '../src/dienste/auswertungen';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { pruefungen } from '../src/dienste/pruefungen';
import { saldoBis } from '../src/dienste/salden';
import { testDb } from './helfer';

let db: Db;
let buchungen: Buchungen;
let abschluss: Abschluss;
beforeEach(() => {
  db = testDb();
  db.prepare("INSERT INTO konto (nummer, name, typ) VALUES ('4930', 'Bürobedarf', 'aufwand')").run();
  const jahre = new Geschaeftsjahre(db);
  buchungen = new Buchungen(db, jahre);
  abschluss = new Abschluss(db, jahre, buchungen, new Anlagen(db, jahre));
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2025-03-01', text: 'Einkauf EU', richtung: 'ausgabe', bruttoCent: 10_000, finanzkonto: '1200', gegenkonto: '4930', steuerschluessel: 'IGE19' });
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2025-04-01', text: 'Cloud EU', richtung: 'ausgabe', bruttoCent: 5_000, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_EU' });
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2025-05-01', text: 'Rechnung', richtung: 'einnahme', bruttoCent: 11_900, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19' });
});

describe('USt mit EU-Erwerben', () => {
  it('weist Erwerbe getrennt aus und rechnet sie in Umsatz- und Vorsteuer ein', () => {
    const u = ustUebersicht(db, 2025);
    expect(u.igErwerbSteuerCent).toBe(1_900);
    expect(u.reverseCharge).toEqual({ eu: { nettoCent: 5_000, steuerCent: 950 }, drittland: { nettoCent: 0, steuerCent: 0 } });
    expect(u.umsatzsteuerCent).toBe(1_900 + 1_900 + 950);
    expect(u.vorsteuerCent).toBe(1_900 + 950);
    expect(u.zahllastCent).toBe(1_900);
  });

  it('verrechnet die EU-Konten im Abschlussschritt ust auf 1790', () => {
    abschluss.ausfuehren(2025, 'ust');
    for (const k of ['1574', '1577', '1774', '1787', '1776']) expect(saldoBis(db, k, '2025-12-31')).toBe(0);
    expect(saldoBis(db, '1790', '2025-12-31')).toBe(-1_900);
  });

  it('meldet offene EU-Steuerkonten als Hinweis', () => {
    const p = pruefungen(db, 2025).find((x) => x.code === 'STEUERKONTEN_OFFEN');
    expect(p?.text).toMatch(/1574/);
    expect(p?.text).toMatch(/1787/);
  });
});
