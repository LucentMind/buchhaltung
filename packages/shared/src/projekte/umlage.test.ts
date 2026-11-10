import { describe, expect, it } from 'vitest';
import { kumuliere, umlageJahr, verteile, type UmlageZeile } from './umlage';

const z = (monat: number, projektId: number | null, wertCent: number, kategorie: UmlageZeile['kategorie'], umsatz = false): UmlageZeile => ({ monat, projektId, wertCent, kategorie, umsatz });

describe('verteile', () => {
  it('Restverfahren, Summe bleibt exakt', () => {
    expect(verteile(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(verteile(7, [2, 1])).toEqual([5, 2]);
    expect(verteile(-450_000, [2_000_000, 500_000, 0])).toEqual([-360_000, -90_000, 0]);
  });
  it('ohne positives Gewicht oder Betrag 0 alles 0, nie −0', () => {
    expect(verteile(10, [0, 0])).toEqual([0, 0]);
    expect(verteile(0, [1, 2])).toEqual([0, 0]);
    expect(Object.is(verteile(-1, [0, 1])[0], -0)).toBe(false);
  });
  it('große Beträge bleiben exakt (BigInt)', () => {
    const t = verteile(999_999_999_99, [333_333_333_33, 333_333_333_33, 333_333_333_34]);
    expect(t.reduce((s, x) => s + x, 0)).toBe(999_999_999_99);
  });
});

describe('umlageJahr', () => {
  const grund = () => umlageJahr({
    jahr: 2027, projektIds: [1, 2, 3], ertragsteuerCent: -10_000, verteilen: true,
    zeilen: [
      z(1, 1, 2_000_000, 'umsatz', true), z(2, 2, 500_000, 'umsatz', true), z(3, 3, -100_000, 'ware'),
      z(1, null, -300_000, 'bank'), z(12, null, -150_000, 'beratung'),
    ],
  });

  it('verteilt Gemeinkosten nach Umsatzanteil und schließt die Kontrollsumme', () => {
    const r = grund();
    expect(r.gemeinkostenCent).toBe(-450_000);
    expect(r.nichtVerteiltCent).toBe(0);
    expect(r.projekte.map((p) => [p.projektId, p.schluessel, p.umlageCent, p.ergebnisCent])).toEqual([
      [1, 0.8, -360_000, 1_640_000], [2, 0.2, -90_000, 410_000], [3, 0, 0, -100_000],
    ]);
    expect(r.projekte[2]!.direkteKostenCent).toBe(100_000);
    expect(r.jahresergebnisCent).toBe(1_940_000);
    const summe = r.projekte.reduce((s, p) => s + p.ergebnisCent, 0) + r.nichtVerteiltCent + r.ertragsteuerCent;
    expect(summe).toBe(r.jahresergebnisCent);
  });

  it('Monate summieren sich zum Jahr, Ausgleich im letzten Monat mit Gemeinkosten', () => {
    const r = umlageJahr({
      jahr: 2027, projektIds: [1, 2, 3], ertragsteuerCent: 0, verteilen: true,
      zeilen: [z(1, 1, 100, 'umsatz', true), z(1, 2, 100, 'umsatz', true), z(1, 3, 100, 'umsatz', true), z(1, null, -1, 'bank'), z(5, null, -1, 'bank'), z(7, null, -1, 'bank')],
    });
    for (const p of r.projekte) expect(p.monate.reduce((s, m) => s + m.umlageCent, 0)).toBe(p.umlageCent);
    expect(r.projekte.map((p) => p.umlageCent)).toEqual([-1, -1, -1]);
    expect(r.projekte.every((p) => p.monate[11]!.umlageCent === 0)).toBe(true);
  });

  it('Kategorien der Umlage summieren sich zur Umlage', () => {
    const r = grund();
    for (const p of r.projekte) {
      const s = Object.values(p.kategorien).reduce((x, k) => x + (k?.umlageCent ?? 0), 0);
      expect(s).toBe(p.umlageCent);
    }
    expect(r.projekte[0]!.kategorien.bank).toEqual({ direktCent: 0, umlageCent: -240_000 });
  });

  it('Jahr ohne Projektumsatz und Jahr vor dem Start bleiben nicht verteilt', () => {
    const ohne = umlageJahr({ jahr: 2027, projektIds: [1], ertragsteuerCent: 0, verteilen: true, zeilen: [z(1, 1, -500, 'ware'), z(1, null, -200, 'bank')] });
    expect(ohne.nichtVerteiltCent).toBe(-200);
    expect(ohne.projekte[0]!.umlageCent).toBe(0);
    const vorStart = umlageJahr({ jahr: 2024, projektIds: [1], ertragsteuerCent: 0, verteilen: false, zeilen: [z(1, 1, 1000, 'umsatz', true), z(1, null, -200, 'bank')] });
    expect(vorStart.nichtVerteiltCent).toBe(-200);
  });

  it('Umsatz ohne Projekt zählt in die Gemeinkosten, nicht in den Schlüssel; Gutschrift-Überhang zählt 0', () => {
    const r = umlageJahr({
      jahr: 2027, projektIds: [1, 2], ertragsteuerCent: 0, verteilen: true,
      zeilen: [z(1, 1, 1000, 'umsatz', true), z(2, 2, -50, 'umsatz', true), z(3, null, 300, 'umsatz', true), z(3, null, -500, 'bank')],
    });
    expect(r.umsatzOhneProjektCent).toBe(300);
    expect(r.gemeinkostenCent).toBe(-200);
    expect(r.projekte.map((p) => p.schluessel)).toEqual([1, 0]);
    expect(r.projekte.map((p) => p.umlageCent)).toEqual([-200, 0]);
  });

  it('Einnahmen und Ausgaben je Monat aus den direkten Zeilen', () => {
    const r = grund();
    expect(r.projekte[0]!.monate[0]).toEqual({ einnahmenCent: 2_000_000, ausgabenCent: 0, umlageCent: -240_000, ergebnisCent: 1_760_000 });
    expect(r.projekte[2]!.monate[2]).toMatchObject({ einnahmenCent: 0, ausgabenCent: 100_000 });
  });

  it('unbekanntes Projekt in den Zeilen ist ein Programmfehler', () => {
    expect(() => umlageJahr({ jahr: 2027, projektIds: [1], ertragsteuerCent: 0, verteilen: true, zeilen: [z(1, 9, 1, 'umsatz', true)] })).toThrow(/Projekt 9/);
  });
});

describe('kumuliere', () => {
  it('summiert je Projekt und Firma; Umlageanteil informativ', () => {
    const a = umlageJahr({ jahr: 2025, projektIds: [1, 2], ertragsteuerCent: 0, verteilen: true, zeilen: [z(1, 1, 1000, 'umsatz', true), z(1, null, -100, 'bank')] });
    const b = umlageJahr({ jahr: 2026, projektIds: [1, 2], ertragsteuerCent: -5, verteilen: true, zeilen: [z(1, 1, 1000, 'umsatz', true), z(1, 2, 1000, 'umsatz', true), z(1, null, -100, 'bank')] });
    const k = kumuliere([a, b]);
    expect(k.projekte.map((p) => [p.projektId, p.umsatzCent, p.umlageCent, p.ergebnisCent, p.umlageAnteil])).toEqual([[1, 2000, -150, 1850, 0.75], [2, 1000, -50, 950, 0.25]]);
    expect(k.ertragsteuerCent).toBe(-5);
    expect(k.jahresergebnisCent).toBe(a.jahresergebnisCent + b.jahresergebnisCent);
  });
});
