import type { Buchung } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { fehltBeleg, filtereJournal, kontenImJournal, LEERER_FILTER, nachMonat, projektFilterAusUrl, type JournalFilter } from './journalFilter';

const b = (id: number, datum: string, text: string, betragCent: number, felder: Partial<Buchung> = {}): Buchung => ({
  id, jahr: 2026, datum, belegnummer: `2026-${datum.slice(5, 7)}-00${id}`, text, herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null, belege: [],
  zeilen: [
    { id: id * 10, konto: '4806', kontoName: 'Wartung', seite: 'soll', betragCent, steuerschluessel: null, erzeugtDurchSteuer: false },
    { id: id * 10 + 1, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
  ...felder,
});

const liste = [
  b(1, '2026-07-14', 'Muster Software', 18_430),
  b(2, '2026-07-15', 'Beispiel Software GmbH', 238_000, { zeilen: [{ id: 1, konto: '1200', kontoName: 'Bank', seite: 'soll', betragCent: 238_000, steuerschluessel: null, erzeugtDurchSteuer: false }, { id: 2, konto: '8400', kontoName: 'Erlöse', seite: 'haben', betragCent: 238_000, steuerschluessel: null, erzeugtDurchSteuer: false }] }),
  b(3, '2026-09-30', 'Kontoführung', 2_180, { herkunft: 'manuell' }),
  b(4, '2026-09-14', 'Muster Hosting', 41_270, { belege: [{ sha256: 'a'.repeat(64), dateiname: 'r.pdf', mime: 'application/pdf', groesseBytes: 1 }] }),
];

describe('journalFilter', () => {
  it('erkennt fehlende Belege wie die Prüfung', () => {
    expect(liste.map((x) => fehltBeleg(x, liste))).toEqual([true, true, false, false]);
    expect(fehltBeleg(b(5, '2026-01-01', 'Migration', 99_999, { herkunft: 'migration' }), [])).toBe(false);
    const storniert = b(6, '2026-02-01', 'Fehlbuchung', 50_000);
    expect(fehltBeleg(storniert, [storniert, b(7, '2026-02-02', 'Storno', 50_000, { stornoFuerId: 6 })])).toBe(false);
  });

  it('filtert nach Text, Monat, Konto, Herkunft und fehlendem Beleg', () => {
    expect(filtereJournal(liste, { ...LEERER_FILTER, text: 'beisp' }).map((x) => x.id)).toEqual([2]);
    expect(filtereJournal(liste, { ...LEERER_FILTER, text: '2026-09' }).map((x) => x.id)).toEqual([3, 4]);
    expect(filtereJournal(liste, { ...LEERER_FILTER, monat: 7 }).map((x) => x.id)).toEqual([1, 2]);
    expect(filtereJournal(liste, { ...LEERER_FILTER, konto: '8400' }).map((x) => x.id)).toEqual([2]);
    expect(filtereJournal(liste, { ...LEERER_FILTER, herkunft: 'manuell' }).map((x) => x.id)).toEqual([3]);
    expect(filtereJournal(liste, { ...LEERER_FILTER, ohneBeleg: true }).map((x) => x.id)).toEqual([1, 2]);
  });

  it('filtert nach Projekt, allgemein und Umsatz ohne Projekt', () => {
    const z = (konto: string) => ({ id: 1, konto, kontoName: '', seite: 'soll' as const, betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false });
    const a = b(1, '2026-01-01', 'A', 100, { projektId: 3, zeilen: [z('8400'), z('1200')] });
    const c2 = b(2, '2026-01-02', 'B', 100, { projektId: null, zeilen: [z('8400'), z('1200')] });
    const c3 = b(3, '2026-01-03', 'C', 100, { projektId: null, zeilen: [z('4970'), z('1200')] });
    const ids = (projekt: JournalFilter['projekt']) => filtereJournal([a, c2, c3], { ...LEERER_FILTER, projekt }).map((x) => x.id);
    expect(ids(3)).toEqual([1]);
    expect(ids('allgemein')).toEqual([2, 3]);
    expect(ids('umsatz_ohne')).toEqual([2]);
    expect(ids(null)).toEqual([1, 2, 3]);
  });

  it('schließt die Ergebnisbuchung des Jahresabschlusses aus Allgemein und Umsatz ohne Projekt aus', () => {
    const z = (konto: string) => ({ id: 1, konto, kontoName: '', seite: 'soll' as const, betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false });
    const abschluss = b(9, '2026-12-31', 'Ergebnis', 100, { herkunft: 'abschluss', abschlussSchritt: 'ergebnis', zeilen: [z('8400'), z('9990')] });
    const normal = b(8, '2026-01-02', 'B', 100, { zeilen: [z('8400'), z('1200')] });
    const ids = (projekt: JournalFilter['projekt']) => filtereJournal([normal, abschluss], { ...LEERER_FILTER, projekt }).map((x) => x.id);
    expect(ids('allgemein')).toEqual([8]);
    expect(ids('umsatz_ohne')).toEqual([8]);
    expect(ids(null)).toEqual([8, 9]);
  });

  it('liest den Projektfilter aus der URL', () => {
    expect(projektFilterAusUrl('5')).toBe(5);
    expect(projektFilterAusUrl('allgemein')).toBe('allgemein');
    expect(projektFilterAusUrl('umsatz_ohne')).toBe('umsatz_ohne');
    expect(projektFilterAusUrl('x')).toBeNull();
    expect(projektFilterAusUrl(null)).toBeNull();
  });

  it('gruppiert nach Monat mit Ein- und Ausgaben über die Finanzkonten', () => {
    const g = nachMonat(liste, true);
    expect(g.map((x) => [x.titel, x.buchungen.map((y) => y.id), x.einnahmenCent, x.ausgabenCent])).toEqual([
      ['September 2026', [3, 4], 0, 43_450],
      ['Juli 2026', [2, 1], 238_000, 18_430],
    ]);
    expect(nachMonat(liste, false)[0]!.buchungen.map((y) => y.id)).toEqual([1, 2]);
  });

  it('listet die bebuchten Konten', () => {
    expect(kontenImJournal(liste)).toEqual([{ nummer: '1200', name: 'Bank' }, { nummer: '4806', name: 'Wartung' }, { nummer: '8400', name: 'Erlöse' }]);
  });
});
