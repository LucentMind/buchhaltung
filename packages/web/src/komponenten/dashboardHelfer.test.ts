import type { Geschaeftsjahr, SicherungStatus } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import type { FristEintrag, Kontenblatt, Pruefung, SaldenlisteZeile } from '../api/hooks';
import { aufwandNachKonto, fristPunkte, groessterZugang, jahresGruppen, monatsendSalden, sicherungsAufgaben, zuErledigen } from './dashboardHelfer';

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
      { code: 'SCHRITT_OFFEN', grad: 'fehler', bereich: 'abschluss', text: 'Abschlussschritt „Ergebnisbuchung“ ist noch nicht erzeugt' },
      { code: 'GELDTRANSIT', grad: 'fehler', bereich: 'laufend', text: 'Geldtransit 1360 steht zum 31.12. auf 10,00 €' },
      { code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung ohne Beleg', buchungId: 3 },
      { code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung ohne Beleg', buchungId: 4 },
    ];
    const fristen = [frist({}), frist({ art: 'gewst', name: 'Gewerbesteuererklärung' }), frist({ art: 'offenlegung', name: 'Offenlegung', faelligAm: '2026-12-31', ueberfaellig: false })];
    const a = zuErledigen({ fristen, pruefungen, uebernahmeJahre: [], heute: '2026-10-28', belegeImEingang: 5 });
    expect(a.map((x) => [x.marke, x.text, x.nebentext ?? null, x.ziel])).toEqual([
      ['überfällig', 'Körperschaftsteuererklärung 2025, Gewerbesteuererklärung 2025, fällig 31.07.2026', 'seit 89 Tagen', '/exporte'],
      ['1 Fehler', 'Geldtransit 1360 steht zum 31.12. auf 10,00 €', null, '/abschluss'],
      ['Eingang', '5 Belege im Eingang', null, '/belegeingang'],
      ['2 Hinweise', '2 Buchungen ohne Beleg', null, '/belegeingang'],
    ]);
  });

  it('meldet überfällige Rechnungen mit Summe und Link auf die gefilterten offenen Posten', () => {
    const a = zuErledigen({ fristen: [], pruefungen: [], uebernahmeJahre: [], heute: '2026-10-28', ueberfaellig: { anzahl: 2, summeCent: 305_000 } });
    expect(a.map((x) => [x.ton, x.marke, x.text, x.nebentext, x.ziel, x.zielText])).toEqual([['warnung', 'Rechnungen', '2 Rechnungen überfällig', '3.050,00 €', '/offene-posten?ueberfaellig=1', 'Zu den offenen Posten']]);
    expect(zuErledigen({ fristen: [], pruefungen: [], uebernahmeJahre: [], heute: '2026-10-28', ueberfaellig: { anzahl: 1, summeCent: 100 } })[0]!.text).toBe('1 Rechnung überfällig');
    expect(zuErledigen({ fristen: [], pruefungen: [], uebernahmeJahre: [], heute: '2026-10-28', ueberfaellig: { anzahl: 0, summeCent: 0 } })).toEqual([]);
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

describe('sicherungsAufgaben', () => {
  const jetzt = Date.UTC(2026, 9, 28, 12);
  const basis: SicherungStatus = { zielordner: 'E:\\S', zielErreichbar: true, letzteSicherung: null, letzterFehler: null, letzteAenderung: null, laeuft: false, wartung: false, pruefung: null, wiederherstellungen: [] };
  const lauf = (iso: string) => ({ zeitpunkt: iso, datei: 'x.zip', anlass: 'manuell' as const, befunde: [] });

  it('meldet nichts ohne Status oder ohne Handlungsbedarf', () => {
    expect(sicherungsAufgaben(undefined, jetzt)).toEqual([]);
    expect(sicherungsAufgaben(basis, jetzt)).toEqual([]);
    expect(sicherungsAufgaben({ ...basis, letzteSicherung: lauf('2026-10-26T10:00:00.000Z'), letzteAenderung: '2026-10-27T10:00:00.000Z' }, jetzt)).toEqual([]);
    expect(sicherungsAufgaben({ ...basis, letzteSicherung: lauf('2026-10-01T10:00:00.000Z'), letzteAenderung: '2026-09-30T10:00:00.000Z' }, jetzt)).toEqual([]);
  });

  it('erzeugt die vier Einträge', () => {
    expect(sicherungsAufgaben({ ...basis, zielordner: null }, jetzt).map((a) => [a.schluessel, a.ton, a.text, a.knopf ?? null])).toEqual([['sicherung-ziel', 'warnung', 'Datensicherung einrichten: noch kein Zielordner', null]]);
    expect(sicherungsAufgaben({ ...basis, letzteSicherung: lauf('2026-10-20T10:00:00.000Z'), letzteAenderung: '2026-10-27T10:00:00.000Z' }, jetzt).map((a) => [a.schluessel, a.text, a.nebentext, a.knopf])).toEqual([['sicherung-alt', 'Letzte Sicherung vom 20.10.2026', 'seitdem geändert', 'sichern']]);
    expect(sicherungsAufgaben({ ...basis, letzterFehler: { zeitpunkt: '2026-10-28T10:00:00.000Z', anlass: 'herunterfahren', nachricht: 'Zielordner nicht erreichbar' } }, jetzt).map((a) => [a.schluessel, a.ton, a.text])).toEqual([['sicherung-fehler', 'fehler', 'Sicherung fehlgeschlagen: Zielordner nicht erreichbar']]);
    expect(sicherungsAufgaben({ ...basis, pruefung: { zeitpunkt: '2026-10-28T10:00:00.000Z', art: 'start', befunde: [{ code: 'BELEGDATEI_FEHLT', schwere: 'fehler', text: 'fehlt' }] } }, jetzt).map((a) => [a.schluessel, a.ton])).toEqual([['sicherung-pruefung', 'fehler']]);
  });
});
