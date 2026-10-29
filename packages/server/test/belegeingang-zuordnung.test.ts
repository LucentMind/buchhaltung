import type { Buchung, Zeile } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { buchungFuerZuordnung, moeglicheDoppelte, ordneZu, type ZuordnungBeleg, type ZuordnungBuchung } from '../src/dienste/belegeingangZuordnung';

let zeilenId = 1;
const zeile = (konto: string, seite: Zeile['seite'], betragCent: number, erzeugtDurchSteuer = false): Zeile => ({ id: zeilenId++, konto, kontoName: konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer });

/** Ausgabe über die Bank: Sachkonto im Soll, 1200 im Haben. */
function buchung(id: number, datum: string, bruttoCent: number, text: string, extra: Partial<Buchung> = {}): Buchung {
  return {
    id, jahr: Number(datum.slice(0, 4)), datum, belegnummer: `${datum.slice(0, 7)}-${String(id).padStart(3, '0')}`, text, herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null, belege: [],
    zeilen: [zeile('4964', 'soll', bruttoCent), zeile('1200', 'haben', bruttoCent)],
    ...extra,
  };
}
const zb = (b: Buchung, gesperrt: number[] = []) => buchungFuerZuordnung(b, new Set(), new Set(gesperrt))!;
const beleg = (id: number, datum: string | null, betragCent: number | null, aussteller: string | null = null, rechnungsnummer: string | null = null): ZuordnungBeleg => ({ id, datum, betragCent, aussteller, rechnungsnummer });

describe('buchungFuerZuordnung', () => {
  it('nimmt Abschlussbuchungen, Stornos und stornierte Buchungen nicht auf', () => {
    expect(buchungFuerZuordnung(buchung(1, '2025-03-05', 100, 'x', { herkunft: 'abschluss', abschlussSchritt: 'ust' }), new Set(), new Set())).toBeNull();
    expect(buchungFuerZuordnung(buchung(2, '2025-03-05', 100, 'x', { stornoFuerId: 1 }), new Set(), new Set())).toBeNull();
    expect(buchungFuerZuordnung(buchung(3, '2025-03-05', 100, 'x'), new Set([3]), new Set())).toBeNull();
  });

  it('kennt den Betrag mit und ohne Bankentgelt', () => {
    const b = buchung(1, '2025-03-05', 10_250, 'Karte', { zeilen: [zeile('4964', 'soll', 10_000), zeile('4970', 'soll', 250), zeile('1200', 'haben', 10_250)] });
    expect(zb(b).betraege).toEqual([{ cent: 10_250, ohneEntgelt: false }, { cent: 10_000, ohneEntgelt: true }]);
  });

  it('ohne Finanzkonto zählt die Summe Soll', () => {
    const b = buchung(1, '2025-03-05', 0, 'Umbuchung', { zeilen: [zeile('4964', 'soll', 500), zeile('1576', 'soll', 95, true), zeile('1600', 'haben', 595)] });
    expect(zb(b).betraege).toEqual([{ cent: 595, ohneEntgelt: false }]);
  });

  it('markiert gesperrte Jahre und vorhandene Belege', () => {
    const b = buchung(1, '2024-03-05', 100, 'x', { belege: [{ sha256: 'a'.repeat(64), dateiname: 'a.pdf', mime: 'application/pdf', groesseBytes: 1 }] });
    expect(zb(b, [2024])).toMatchObject({ jahrGesperrt: true, hatBeleg: true });
  });
});

describe('ordneZu', () => {
  it('sicher: Betrag, Datum und Aussteller passen, genau ein Kandidat ohne Beleg', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 11_900, 'Telekom Deutschland GmbH')], [zb(buchung(7, '2025-03-06', 11_900, 'TELEKOM DEUTSCHLAND GMBH Rechnung 03/25'))]);
    expect(z.get(1)).toEqual({
      stufe: 'sicher',
      kandidaten: [{ buchungId: 7, belegnummer: '2025-03-007', datum: '2025-03-06', text: 'TELEKOM DEUTSCHLAND GMBH Rechnung 03/25', betragCent: 11_900, jahr: 2025, jahrGesperrt: false, hatBeleg: false, gruende: ['Betrag gleich', '3 Tage später', '‚telekom‘ im Text'] }],
    });
  });

  it('Rechnungsnummer in der Notiz reicht für sicher', () => {
    const b = buchung(7, '2025-03-06', 11_900, 'Lastschrift', { notiz: 'SEPA ... RE R-2025-0042 ...' });
    expect(ordneZu([beleg(1, '2025-03-03', 11_900, null, 'R-2025-0042')], [zb(b)]).get(1)?.stufe).toBe('sicher');
  });

  it('Datumsfenster: 10 Tage vorher und 45 Tage nachher gelten, darüber nicht', () => {
    const buchungen = [zb(buchung(1, '2025-02-21', 500, 'x')), zb(buchung(2, '2025-04-17', 500, 'x')), zb(buchung(3, '2025-02-20', 500, 'x')), zb(buchung(4, '2025-04-18', 500, 'x'))];
    const k = ordneZu([beleg(1, '2025-03-03', 500)], buchungen).get(1)!.kandidaten.map((x) => x.buchungId).sort();
    expect(k).toEqual([1, 2]);
  });

  it('über die Jahresgrenze', () => {
    expect(ordneZu([beleg(1, '2024-12-20', 500, 'Muster')], [zb(buchung(1, '2025-01-08', 500, 'Muster AG'))]).get(1)?.stufe).toBe('sicher');
  });

  it('Betrag ohne Bankentgelt zählt mit eigenem Grund', () => {
    const b = buchung(1, '2025-03-05', 10_250, 'Example Cloud', { zeilen: [zeile('4964', 'soll', 10_000), zeile('4970', 'soll', 250), zeile('1200', 'haben', 10_250)] });
    expect(ordneZu([beleg(1, '2025-03-03', 10_000, 'Example Cloud Inc')], [zb(b)]).get(1)?.kandidaten[0]?.gruende[0]).toBe('Betrag ohne Bankentgelt gleich');
  });

  it('möglich: Betrag und Datum ohne Namenstreffer, oder Buchung hat schon einen Beleg', () => {
    expect(ordneZu([beleg(1, '2025-03-03', 500, 'Muster')], [zb(buchung(1, '2025-03-04', 500, 'Lastschrift'))]).get(1)?.stufe).toBe('moeglich');
    const mitBeleg = buchung(1, '2025-03-04', 500, 'Muster', { belege: [{ sha256: 'a'.repeat(64), dateiname: 'a.pdf', mime: 'application/pdf', groesseBytes: 1 }] });
    const z = ordneZu([beleg(1, '2025-03-03', 500, 'Muster')], [zb(mitBeleg)]).get(1)!;
    expect(z.stufe).toBe('moeglich');
    expect(z.kandidaten[0]?.gruende).toContain('hat schon einen Beleg');
  });

  it('mehrdeutig: zwei Kandidaten gleicher Güte', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 500, 'Muster')], [zb(buchung(1, '2025-03-04', 500, 'Muster')), zb(buchung(2, '2025-03-10', 500, 'Muster'))]).get(1)!;
    expect(z.stufe).toBe('mehrdeutig');
    expect(z.kandidaten.map((k) => k.buchungId)).toEqual([1, 2]);
  });

  it('Rangfolge: Rechnungsnummer vor Aussteller', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 500, 'Muster', 'R-77')], [zb(buchung(1, '2025-03-04', 500, 'Muster')), zb(buchung(2, '2025-03-10', 500, 'Zahlung R-77'))]).get(1)!;
    expect(z.stufe).toBe('sicher');
    expect(z.kandidaten[0]?.buchungId).toBe(2);
  });

  it('reine Ziffernnummer unter fünf Zeichen zählt nicht als Nummer (Treffer in IBAN-Ziffern)', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 500, null, '123')], [zb(buchung(1, '2025-03-04', 500, 'Überweisung', { notiz: 'IBAN DE12 3456 7890' }))]).get(1)!;
    expect(z.stufe).toBe('moeglich');
    expect(z.kandidaten[0]?.gruende).not.toContain('Rechnungsnummer im Text');
  });

  it('Ziffernnummer ab fünf Zeichen zählt', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 500, null, '20250')], [zb(buchung(1, '2025-03-04', 500, 'Rechnung 20250 bezahlt'))]).get(1)!;
    expect(z.stufe).toBe('sicher');
    expect(z.kandidaten[0]?.gruende).toContain('Rechnungsnummer im Text');
  });

  it('Kopfwörter wie „Rechnung“ sind kein Aussteller', () => {
    for (const kopf of ['Rechnung', 'Invoice', 'Quittung', 'Beleg', 'Gutschrift']) {
      const z = ordneZu([beleg(1, '2025-03-03', 500, kopf)], [zb(buchung(1, '2025-03-04', 500, `Zahlung ${kopf} 4711`))]).get(1)!;
      expect(z.stufe, kopf).toBe('moeglich');
    }
  });

  it('zwei Belege sicher auf dieselbe Buchung: beide mehrdeutig', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 500, 'Muster'), beleg(2, '2025-03-02', 500, 'Muster')], [zb(buchung(1, '2025-03-04', 500, 'Muster'))]);
    expect([z.get(1)?.stufe, z.get(2)?.stufe]).toEqual(['mehrdeutig', 'mehrdeutig']);
  });

  it('Rechtsformen und kurze Wörter zählen nicht als Treffer', () => {
    expect(ordneZu([beleg(1, '2025-03-03', 500, 'AB GmbH')], [zb(buchung(1, '2025-03-04', 500, 'XY GmbH'))]).get(1)?.stufe).toBe('moeglich');
  });

  it('kein Treffer und Belege ohne Datum oder Betrag', () => {
    const z = ordneZu([beleg(1, '2025-03-03', 999), beleg(2, null, 500)], [zb(buchung(1, '2025-03-04', 500, 'x'))]);
    expect(z.get(1)).toEqual({ stufe: 'kein_treffer', kandidaten: [] });
    expect(z.get(2)).toEqual({ stufe: null, kandidaten: [] });
  });
});

describe('moeglicheDoppelte', () => {
  it('gleiche Rechnungsnummer und Aussteller oder gleicher Betrag, Datum und Aussteller', () => {
    const d = moeglicheDoppelte([
      beleg(1, '2025-03-03', 500, 'Muster GmbH', 'R-1'),
      beleg(2, '2025-03-04', 600, 'Muster GmbH', 'R 1'),
      beleg(3, '2025-03-03', 500, 'Muster GmbH'),
      beleg(4, '2025-03-03', 500, 'Andere AG'),
    ]);
    expect([...d.entries()]).toEqual([[2, 1], [3, 1]]);
  });
});
