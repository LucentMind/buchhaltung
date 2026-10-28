import type { Geschaeftsjahr } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import type { FristEintrag, Kontenblatt, Pruefung, SaldenlisteZeile } from '../api/hooks';
import { aufwandNachKonto, fristPunkte, groessterZugang, jahresGruppen, monatsendSalden, zuErledigen } from './dashboardHelfer';

const blatt: Kontenblatt = {
  konto: '1200', name: 'Bank', typ: 'aktiv', ebCent: 402_150, schlussCent: 621_720,
  zeilen: [
    { buchungId: 1, datum: '2026-01-12', belegnummer: '2026-01-006', text: 'Muster Cloud', sollCent: 0, habenCent: 18_430, laufendCent: 383_720 },
    { buchungId: 2, datum: '2026-01-30', belegnummer: '2026-01-002', text: 'Kontoführung', sollCent: 0, habenCent: 2_180, laufendCent: 381_540 },
    { buchungId: 3, datum: '2026-03-15', belegnummer: '2026-03-001', text: 'Beispiel Software GmbH · R-00002, R-00003', sollCent: 238_000, habenCent: 0, laufendCent: 619_540 },
  ],
};
const frist = (f: Partial<FristEintrag>): FristEintrag => ({ jahr: 2025, art: 'kst', name: 'Körperschaftsteuererklärung', faelligAm: '2026-07-31', erledigtAm: null, notiz: '', ueberfaellig: true, hinweis: null, ...f });
const gj = (jahr: number, status: Geschaeftsjahr['status']): Geschaeftsjahr => ({ id: jahr, jahr, status, abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.9' });

describe('dashboardHelfer', () => {
  it('nimmt je Monat den letzten laufenden Saldo, Monate ohne Bewegung übernehmen den Vormonat', () => {
    expect(monatsendSalden(blatt, 4).map((p) => [p.x, p.cent])).toEqual([['1.1.', 402_150], ['Jan', 381_540], ['Feb', 381_540], ['Mär', 619_540], ['Apr', 619_540]]);
    expect(monatsendSalden(blatt, 1)[1]!.titel).toBe('Januar: 3.815,40 €');
  });

  it('markiert den größten Zugang im passenden Monat', () => {
    expect(groessterZugang(blatt)).toEqual({ index: 3, text: '+2.380,00 Beispiel Software GmbH' });
  });

  it('listet die größten Aufwandskonten und fasst den Rest zusammen', () => {
    const z = (konto: string, saldoCent: number, typ: SaldenlisteZeile['typ'] = 'aufwand'): SaldenlisteZeile => ({ konto, name: `Konto ${konto}`, typ, ebCent: 0, sollCent: saldoCent, habenCent: 0, saldoCent });
    const r = aufwandNachKonto([z('4970', 21_470), z('4806', 141_235), z('8400', -300_000, 'ertrag'), z('4945', 37_400)], 2);
    expect(r.map((e) => [e.schluessel, e.cent])).toEqual([['4806', 141_235], ['4945', 37_400], ['rest', 21_470]]);
    expect(r[2]!.name).toBe('1 weiteres Konto');
  });

  it('sammelt, was zu erledigen ist', () => {
    const pruefungen: Pruefung[] = [
      { code: 'SCHRITT_OFFEN', grad: 'fehler', text: 'Abschlussschritt „Ergebnisbuchung“ ist noch nicht erzeugt' },
      { code: 'BELEG_FEHLT', grad: 'hinweis', text: 'Buchung ohne Beleg', buchungId: 3 },
      { code: 'BELEG_FEHLT', grad: 'hinweis', text: 'Buchung ohne Beleg', buchungId: 4 },
    ];
    const fristen = [frist({}), frist({ art: 'gewst', name: 'Gewerbesteuererklärung' }), frist({ art: 'offenlegung', name: 'Offenlegung', faelligAm: '2026-12-31', ueberfaellig: false })];
    const a = zuErledigen({ fristen, pruefungen, uebernahmeJahre: [], heute: '2026-10-28' });
    expect(a.map((x) => [x.marke, x.text, x.nebentext ?? null, x.ziel])).toEqual([
      ['überfällig', 'Körperschaftsteuererklärung 2025, Gewerbesteuererklärung 2025, fällig 31.07.2026', 'seit 89 Tagen', '/exporte'],
      ['1 Fehler', 'Abschlussschritt „Ergebnisbuchung“ ist noch nicht erzeugt', null, '/abschluss'],
      ['2 Hinweise', '2 Buchungen ohne Beleg', null, '/buchen?ohneBeleg=1'],
    ]);
  });

  it('fasst offene Fristen je Datum für die Zeitleiste zusammen', () => {
    const p = fristPunkte([frist({}), frist({ art: 'gewst', name: 'Gewerbesteuererklärung' }), frist({ art: 'offenlegung', name: 'Offenlegung', faelligAm: '2026-12-31', ueberfaellig: false })], '2026-10-28');
    expect(p).toEqual([
      { datum: '2026-07-31', text: 'Körperschaftsteuererklärung 2025, Gewerbesteuererklärung 2025', ton: 'fehler', anzahl: 2 },
      { datum: '2026-12-31', text: 'Offenlegung 2025', ton: 'neutral', anzahl: 1 },
    ]);
  });

  it('fasst alte abgeschlossene Jahre zusammen', () => {
    const jahre = [2017, 2018, 2019, 2020, 2021, 2022, 2023].map((j) => gj(j, 'abgeschlossen'));
    expect(jahresGruppen([...jahre, gj(2024, 'abgeschlossen'), gj(2025, 'abgeschlossen'), gj(2026, 'offen')])).toEqual([
      { text: '2017–2023', status: 'abgeschlossen' }, { text: '2024', status: 'abgeschlossen' }, { text: '2025', status: 'abgeschlossen' }, { text: '2026', status: 'offen' },
    ]);
    expect(jahresGruppen([gj(2023, 'geaendert_nach_abschluss'), gj(2024, 'abgeschlossen'), gj(2025, 'abgeschlossen'), gj(2026, 'offen')]).map((g) => g.text)).toEqual(['2023', '2024', '2025', '2026']);
  });
});
