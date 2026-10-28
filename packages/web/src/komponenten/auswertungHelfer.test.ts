import type { Bilanz, Guv } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { bilanzAnteile, guvMitVorzeichen, guvSchritte, postenKurz } from './auswertungHelfer';

const bilanz = {
  aktiva: [
    { schluessel: 'AV', bezeichnung: 'A. Anlagevermögen', betragCent: 0, konten: [] },
    { schluessel: 'UV', bezeichnung: 'B. Umlaufvermögen', betragCent: 1_864_468, konten: [{ konto: '1000', name: 'Kasse', typ: 'aktiv', saldoCent: 1_462_318 }, { konto: '1200', name: 'Bank', typ: 'aktiv', saldoCent: 402_150 }] },
  ],
  passiva: [
    { schluessel: 'EK', bezeichnung: 'A. Eigenkapital', betragCent: 1_844_103, konten: [] },
    { schluessel: 'RST', bezeichnung: 'B. Rückstellungen', betragCent: 0, konten: [] },
    { schluessel: 'VERB', bezeichnung: 'C. Verbindlichkeiten', betragCent: 20_365, konten: [] },
  ],
} as unknown as Bilanz;

const guv = {
  jahr: 2025, ertraegeCent: 128_000, aufwendungenCent: 151_918, jahresergebnisCent: -23_918, nichtZugeordnet: [],
  posten: [
    { schluessel: 'UMSATZ', bezeichnung: '1. Umsatzerlöse', betragCent: 128_000, konten: [] },
    { schluessel: 'SONST_ERTRAG', bezeichnung: '2. Sonstige Erträge', betragCent: 0, konten: [] },
    { schluessel: 'ABSCHREIBUNG', bezeichnung: '5. Abschreibungen', betragCent: 21_745, konten: [] },
    { schluessel: 'SONST_AUFWAND', bezeichnung: '6. Sonstige Aufwendungen', betragCent: 130_173, konten: [] },
  ],
} as unknown as Guv;

describe('auswertungHelfer', () => {
  it('kürzt Postenbezeichnungen', () => {
    expect(postenKurz('B. Umlaufvermögen')).toBe('Umlaufvermögen');
    expect(postenKurz('6. Sonstige Aufwendungen')).toBe('Sonstige Aufwendungen');
  });

  it('zeigt Aktiva nach Konten und Passiva nach Posten', () => {
    expect(bilanzAnteile(bilanz)).toEqual([
      { name: 'Aktiva', teile: [{ name: 'Kasse', cent: 1_462_318, ton: 1 }, { name: 'Bank', cent: 402_150, ton: 2 }] },
      { name: 'Passiva', teile: [{ name: 'Eigenkapital', cent: 1_844_103, ton: 3 }, { name: 'Verbindlichkeiten', cent: 20_365, ton: 4 }] },
    ]);
  });

  it('setzt Aufwandsposten negativ', () => {
    expect(guvMitVorzeichen(guv.posten).map((p) => p.betragCent)).toEqual([128_000, 0, -21_745, -130_173]);
  });

  it('baut den Wasserfall vom Umsatz zum Ergebnis ohne Nullposten', () => {
    expect(guvSchritte(guv)).toEqual([
      { name: 'Umsatzerlöse', cent: 128_000, art: 'delta' },
      { name: 'Abschreibungen', cent: -21_745, art: 'delta' },
      { name: 'sonst. Aufwand', cent: -130_173, art: 'delta' },
      { name: 'Jahresfehlbetrag', cent: 0, art: 'summe' },
    ]);
  });

  it('setzt nicht zugeordnete Konten als Aufwand und lässt die Posten zum Ergebnis aufgehen', () => {
    const mitSonst = {
      jahr: 2025, ertraegeCent: 100_000, aufwendungenCent: 30_000, jahresergebnisCent: 70_000, nichtZugeordnet: [],
      posten: [
        { schluessel: 'UMSATZ', bezeichnung: '1. Umsatzerlöse', betragCent: 100_000, konten: [] },
        { schluessel: 'SONST', bezeichnung: 'Sonstige (nicht zugeordnet)', betragCent: 30_000, konten: [] },
      ],
    } as unknown as Guv;
    expect(guvMitVorzeichen(mitSonst.posten).map((p) => p.betragCent)).toEqual([100_000, -30_000]);
    const schritte = guvSchritte(mitSonst);
    expect(schritte.map((x) => x.name)).toEqual(['Umsatzerlöse', 'nicht zugeordnet', 'Jahresüberschuss']);
    expect(schritte.map((x) => x.cent)).toEqual([100_000, -30_000, 0]);
  });
});
