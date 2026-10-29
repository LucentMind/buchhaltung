import type { BankimportProfilEingabe } from '@buchhaltung/shared';
import type { FastifyInstance } from 'fastify';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { migrate, openDb } from '../src/db/connect';
import { seed } from '../src/db/seed';
import { Bankimport, dekodiere, erkenneCsv, leseKontoauszugSalden, letzterKontoauszugSaldo, speichereKontoauszugSaldo } from '../src/dienste/bankimport';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseKlaerung } from '../src/dienste/klaerung';
import { KonfliktFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

const CSV =
  'Buchungstag;Wertstellung;Empfänger;Verwendungszweck;Betrag;Saldo\n' +
  '28.02.2025;28.02.2025;Beispielbank;Kontoführungsentgelt 02/2025;-34,90;4.012,34\n' +
  '15.03.2025;15.03.2025;Kunde GmbH;Rechnung 2025-001;1.190,00;5.202,34\n' +
  '31.03.2025;31.03.2025;Beispielshop;Bestellung 123;-59,99;5.142,35\n';

const profilEingabe: BankimportProfilEingabe = {
  name: 'Beispielbank', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0,
  spalteDatum: 'Buchungstag', spalteBetrag: 'Betrag', spalteText: 'Verwendungszweck', spalteEmpfaenger: 'Empfänger', spalteSender: null, spalteZweck: null, spalteSaldo: 'Saldo',
  datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',',
};

function aufbau() {
  const db = testDb();
  const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
  return { db, buchungen, bankimport: new Bankimport(db, buchungen) };
}

describe('dekodiere und erkenneCsv', () => {
  it('erkennt UTF-8 mit BOM, UTF-8 ohne BOM und windows-1252', () => {
    expect(dekodiere(Buffer.from('﻿äöü', 'utf8'))).toEqual({ text: 'äöü', kodierung: 'utf-8' });
    expect(dekodiere(Buffer.from('äöü', 'utf8'))).toEqual({ text: 'äöü', kodierung: 'utf-8' });
    expect(dekodiere(Buffer.from('äöü', 'latin1'))).toEqual({ text: 'äöü', kodierung: 'windows-1252' });
    expect(dekodiere(Buffer.from('äöü', 'latin1'), 'windows-1252').text).toBe('äöü');
  });

  it('liefert Trennzeichen, Kodierung, Kopfzeile und Vorschau', () => {
    const e = erkenneCsv(Buffer.from('﻿' + CSV, 'utf8'));
    expect(e).toMatchObject({ trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0, zeilenGesamt: 3 });
    expect(e.kopfzeile).toEqual(['Buchungstag', 'Wertstellung', 'Empfänger', 'Verwendungszweck', 'Betrag', 'Saldo']);
    expect(e.zeilen).toHaveLength(3);
    const mitVorspann = erkenneCsv(Buffer.from('Kontoauszug 2025\n\n' + CSV, 'latin1'));
    expect(mitVorspann).toMatchObject({ kodierung: 'windows-1252', kopfzeilenUeberspringen: 1 });
    expect(mitVorspann.kopfzeile[2]).toBe('Empfänger');
    expect(() => erkenneCsv(Buffer.from('', 'utf8'))).toThrow(/leer/);
  });
});

describe('Bankimport', () => {
  it('verwaltet Profile', () => {
    const { bankimport } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    expect(p).toMatchObject({ id: 1, name: 'Beispielbank', trennzeichen: ';', spalteEmpfaenger: 'Empfänger' });
    expect(bankimport.profile()).toHaveLength(1);
    expect(() => bankimport.profilErstellen(profilEingabe)).toThrow(KonfliktFehler);
    expect(bankimport.profilAendern(p.id, { ...profilEingabe, name: 'Beispielbank Giro' }).name).toBe('Beispielbank Giro');
    bankimport.profilLoeschen(p.id);
    expect(bankimport.profile()).toEqual([]);
    expect(() => bankimport.profil(p.id)).toThrow(/nicht gefunden/);
  });

  it('Vorschau: Datum, Betrag, Text, Saldo, Vorschlag aus Vorlage, Fehlerzeilen', () => {
    const { bankimport } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    const zeilen = bankimport.vorschau(Buffer.from(CSV, 'utf8'), p.id);
    expect(zeilen).toHaveLength(3);
    expect(zeilen[0]).toEqual({
      nr: 1, datum: '2025-02-28', betragCent: -3490, text: 'Beispielbank · Kontoführungsentgelt 02/2025', saldoCent: 401_234,
      gegenpartei: 'Beispielbank', entgeltCent: 0, notiz: 'Beispielbank Kontoführungsentgelt 02/2025',
      vorschlag: { quelle: 'vorlage', vorlageId: 1, name: 'Bankgebühren', gegenkonto: '4970', steuerschluessel: 'KEIN' },
      duplikat: false, moeglichesDuplikat: null, fehler: null,
    });
    expect(zeilen[1]).toMatchObject({ datum: '2025-03-15', betragCent: 119_000, text: 'Kunde GmbH · Rechnung 2025-001', vorschlag: null, duplikat: false });
    const kaputt = bankimport.vorschau(Buffer.from('Buchungstag;Empfänger;Verwendungszweck;Betrag;Saldo\n31.02.2025;x;y;abc;1\n', 'utf8'), p.id);
    expect(kaputt[0]).toMatchObject({ datum: null, betragCent: null, vorschlag: null });
    expect(kaputt[0]!.fehler).toMatch(/Ungültiges Datum/);
    expect(() => bankimport.vorschau(Buffer.from('Datum;Betrag\n01.01.2025;1\n', 'utf8'), p.id)).toThrow(ValidierungsFehler);
  });

  it('Vorschau: nicht geschlossenes Anführungszeichen ist ein Validierungsfehler', () => {
    const { bankimport } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    const kaputt = Buffer.from('Buchungstag;Empfänger;Verwendungszweck;Betrag;Saldo\n31.03.2025;"Beispielshop;y;-1,00;1,00\n', 'utf8');
    expect(() => bankimport.vorschau(kaputt, p.id)).toThrow(ValidierungsFehler);
    expect(() => bankimport.vorschau(kaputt, p.id)).toThrow(/Nicht geschlossenes Anführungszeichen/);
  });

  it('Übernahme bucht, legt Klärungen an, speichert den Saldo und erkennt danach Duplikate', () => {
    const { db, bankimport, buchungen } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    const ergebnis = bankimport.uebernehmen({
      profilId: p.id,
      zeilen: [
        { datum: '2025-02-28', betragCent: -3490, text: 'Beispielbank · Kontoführungsentgelt 02/2025', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: 1, aktion: 'buchen' },
        { datum: '2025-03-15', betragCent: 119_000, text: 'Kunde GmbH · Rechnung 2025-001', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null, aktion: 'buchen' },
        { datum: '2025-03-31', betragCent: -5999, text: 'Beispielshop · Bestellung 123', gegenkonto: null, steuerschluessel: 'KEIN', vorlageId: null, aktion: 'klaerung' },
      ],
      saldo: { datum: '2025-03-31', saldoCent: 514_235 },
    });
    expect(ergebnis).toEqual({ gebucht: 2, klaerung: 1, uebersprungen: 0, saldoGespeichert: true });
    const gebucht = buchungen.liste({ jahr: 2025, herkunft: 'bankimport' });
    expect(gebucht).toHaveLength(2);
    expect(gebucht[1]!.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['1200', 'soll', 119_000], ['8400', 'haben', 100_000], ['1776', 'haben', 19_000]]);
    expect(leseKlaerung(db, 'offen')[0]).toMatchObject({ quelle: 'bankimport', datum: '2025-03-31', betragCent: -5999, vorschlagGegenkonto: '1200' });
    expect(letzterKontoauszugSaldo(db, '1200', 2025)).toMatchObject({ konto: '1200', datum: '2025-03-31', saldoCent: 514_235 });
    const erneut = bankimport.vorschau(Buffer.from(CSV, 'utf8'), p.id);
    expect(erneut.map((z) => z.duplikat)).toEqual([true, true, false]);
    expect(() => bankimport.uebernehmen({ profilId: p.id, zeilen: [{ datum: '2025-04-01', betragCent: -1, text: 'x', gegenkonto: null, steuerschluessel: 'KEIN', vorlageId: null, aktion: 'buchen' }], saldo: null })).toThrow(/Gegenkonto fehlt/);
  });

  it('Übernahme bucht das Entgelt auf 4970 und speichert die Notiz', () => {
    const { bankimport, buchungen } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    bankimport.uebernehmen({ profilId: p.id, saldo: null, zeilen: [
      { datum: '2025-06-12', betragCent: -1827, text: 'CLOUDABO* TEAM SUB', entgeltCent: 27, notiz: 'Roh: Entgelt Auslandseinsatz: 0,27 EUR', gegenkonto: '4806', steuerschluessel: 'RC19_DRITT', vorlageId: null, aktion: 'buchen' },
    ] });
    const [b] = buchungen.liste({ herkunft: 'bankimport' });
    expect(b!.notiz).toBe('Roh: Entgelt Auslandseinsatz: 0,27 EUR');
    expect(b!.zeilen.map((z) => [z.konto, z.seite, z.betragCent]).sort()).toEqual([['1200', 'haben', 1827], ['1577', 'soll', 342], ['1787', 'haben', 342], ['4806', 'soll', 1800], ['4970', 'soll', 27]]);
  });

  it('Vorschlag aus der Historie und möglicher Duplikat gegen manuelle Buchungen', () => {
    const { bankimport, buchungen } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    buchungen.erstellen({ art: 'einfach', datum: '2025-01-15', text: 'Kunde GmbH, Rechnung 2024-012', richtung: 'einnahme', bruttoCent: 59_500, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
    const manuell = buchungen.erstellen({ art: 'einfach', datum: '2025-03-31', text: 'Beispielshop Bürobedarf', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'VST19', vorlageId: null });
    const zeilen = bankimport.vorschau(Buffer.from(CSV, 'utf8'), p.id);
    expect(zeilen[1]!.vorschlag).toEqual({ quelle: 'historie', vorlageId: null, name: 'wie Beleg 2025-01-001', gegenkonto: '8400', steuerschluessel: 'UST19' });
    expect(zeilen[2]).toMatchObject({ duplikat: false, moeglichesDuplikat: manuell.belegnummer });
  });

  it('Stornierte Buchungen und Stornobuchungen zählen weder für die Historie noch als möglicher Duplikat', () => {
    const { bankimport, buchungen } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    const kunde = buchungen.erstellen({ art: 'einfach', datum: '2025-01-15', text: 'Kunde GmbH, Rechnung 2024-012', richtung: 'einnahme', bruttoCent: 59_500, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
    const shop = buchungen.erstellen({ art: 'einfach', datum: '2025-03-31', text: 'Beispielshop Bürobedarf', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'VST19', vorlageId: null });
    buchungen.stornieren(kunde.id);
    buchungen.stornieren(shop.id);
    const zeilen = bankimport.vorschau(Buffer.from(CSV, 'utf8'), p.id);
    expect(zeilen[1]!.vorschlag).toBeNull();
    expect(zeilen[2]).toMatchObject({ duplikat: false, moeglichesDuplikat: null });
  });

  it('Klärung behält die Entgelt-Information im Hinweis', () => {
    const { db, bankimport } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    bankimport.uebernehmen({ profilId: p.id, saldo: null, zeilen: [
      { datum: '2025-06-12', betragCent: -1827, text: 'CLOUDABO* TEAM SUB', entgeltCent: 27, gegenkonto: null, steuerschluessel: 'RC19_DRITT', vorlageId: null, aktion: 'klaerung' },
      { datum: '2025-06-13', betragCent: -500, text: 'Ohne Entgelt', gegenkonto: null, steuerschluessel: 'KEIN', vorlageId: null, aktion: 'klaerung' },
    ] });
    const offen = leseKlaerung(db, 'offen');
    expect(offen[0]!.hinweis).toBe('Aus Bank-Import ohne Zuordnung; davon Entgelt 0,27 € → 4970');
    expect(offen[1]!.hinweis).toBe('Aus Bank-Import ohne Zuordnung');
  });

  it('Länderkürzel ergibt nur einen Steuervorschlag, nur bei Ausgaben', () => {
    const { bankimport } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    const csv = 'Buchungstag;Wertstellung;Empfänger;Verwendungszweck;Betrag;Saldo\n' +
      '12.06.2025;12.06.2025;;LERNPORTAL, MOUNTAIN VIEW US Karte Nr. 4111 Entgelt Auslandseinsatz: 5,61 EUR;-385,61;\n' +
      '13.06.2025;13.06.2025;;Gutschrift DUBLIN IE;10,00;\n';
    const [lernportal, gutschrift] = bankimport.vorschau(Buffer.from(csv, 'utf8'), p.id);
    expect(lernportal).toMatchObject({ text: 'LERNPORTAL, MOUNTAIN VIEW US', entgeltCent: 561, vorschlag: { quelle: 'land', gegenkonto: null, steuerschluessel: 'RC19_DRITT', name: 'Land US' } });
    expect(gutschrift).toMatchObject({ entgeltCent: 0, vorschlag: null });
  });

  it('Länderkürzel wird nur bei Kartenzahlungen ausgewertet, nicht bei Überweisungen (z. B. „SAP SE“)', () => {
    const { bankimport } = aufbau();
    const p = bankimport.profilErstellen(profilEingabe);
    const csv = 'Buchungstag;Wertstellung;Empfänger;Verwendungszweck;Betrag;Saldo\n' +
      '14.06.2025;14.06.2025;;SAP SE;-119,00;\n';
    const [sap] = bankimport.vorschau(Buffer.from(csv, 'utf8'), p.id);
    expect(sap).toMatchObject({ betragCent: -11_900, vorschlag: null });
  });
});

describe('Kontoauszugssaldo', () => {
  it('speichert, ersetzt bei gleichem Datum, liest nach Konto und Jahr', () => {
    const db = testDb();
    speichereKontoauszugSaldo(db, { konto: '1200', datum: '2025-06-30', saldoCent: 100 });
    speichereKontoauszugSaldo(db, { konto: '1200', datum: '2025-06-30', saldoCent: 200 });
    speichereKontoauszugSaldo(db, { konto: '1200', datum: '2024-12-31', saldoCent: 407_812 });
    expect(leseKontoauszugSalden(db, '1200', 2025).map((s) => [s.datum, s.saldoCent])).toEqual([['2025-06-30', 200]]);
    expect(leseKontoauszugSalden(db).map((s) => s.datum)).toEqual(['2024-12-31', '2025-06-30']);
    expect(letzterKontoauszugSaldo(db, '1200', 2024)?.saldoCent).toBe(407_812);
    expect(letzterKontoauszugSaldo(db, '1000', 2025)).toBeNull();
    expect(() => speichereKontoauszugSaldo(db, { konto: '9999', datum: '2025-06-30', saldoCent: 1 })).toThrow(/nicht gefunden/);
  });
});

describe('API Bank-Import', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = buildApp({ db: testDb() });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
  });

  function multipart(feld: string, dateiname: string, inhalt: Buffer) {
    const grenze = '----bhtest' + Date.now().toString(16);
    const kopf = Buffer.from(`--${grenze}\r\nContent-Disposition: form-data; name="${feld}"; filename="${dateiname}"\r\nContent-Type: text/csv\r\n\r\n`);
    const fuss = Buffer.from(`\r\n--${grenze}--\r\n`);
    return { payload: Buffer.concat([kopf, inhalt, fuss]), headers: { 'content-type': `multipart/form-data; boundary=${grenze}` } };
  }

  it('erkennen: nicht geschlossenes Anführungszeichen ergibt 400 mit Meldung', async () => {
    const kaputt = 'Buchungstag;Empfänger;Betrag\n31.03.2025;"Beispielshop;-1,00\n';
    const antwort = await app.inject({ method: 'POST', url: '/api/bankimport/erkennen', ...multipart('datei', 'kaputt.csv', Buffer.from(kaputt, 'utf8')) });
    expect(antwort.statusCode).toBe(400);
    expect(antwort.body).toContain('Nicht geschlossenes Anführungszeichen');
  });

  it('erkennen, Profil anlegen, Vorschau, übernehmen, Saldo lesen', async () => {
    const erkannt = await app.inject({ method: 'POST', url: '/api/bankimport/erkennen', ...multipart('datei', 'umsaetze.csv', Buffer.from(CSV, 'utf8')) });
    expect(erkannt.statusCode).toBe(200);
    expect(erkannt.json().kopfzeile).toContain('Betrag');
    const profil = await app.inject({ method: 'POST', url: '/api/bankimport/profile', payload: profilEingabe });
    expect(profil.statusCode).toBe(201);
    const profilId = profil.json().id as number;
    const vorschau = await app.inject({ method: 'POST', url: `/api/bankimport/vorschau?profilId=${profilId}`, ...multipart('datei', 'umsaetze.csv', Buffer.from(CSV, 'utf8')) });
    expect(vorschau.statusCode).toBe(200);
    expect(vorschau.json()[0].vorschlag.name).toBe('Bankgebühren');
    const uebernommen = await app.inject({ method: 'POST', url: '/api/bankimport/uebernehmen', payload: {
      profilId, zeilen: [{ datum: '2025-02-28', betragCent: -3490, text: 'Beispielbank · Kontoführungsentgelt 02/2025', gegenkonto: '4970', aktion: 'buchen' }], saldo: { datum: '2025-02-28', saldoCent: 401_234 },
    } });
    expect(uebernommen.statusCode).toBe(200);
    expect(uebernommen.json()).toMatchObject({ gebucht: 1, saldoGespeichert: true });
    const salden = await app.inject({ method: 'GET', url: '/api/kontoauszug-saldo?konto=1200&jahr=2025' });
    expect(salden.json()).toHaveLength(1);
    const manuell = await app.inject({ method: 'POST', url: '/api/kontoauszug-saldo', payload: { konto: '1200', datum: '2025-12-31', saldoCent: 1 } });
    expect(manuell.statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/api/bankimport/profile' })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: `/api/bankimport/profile/${profilId}` })).statusCode).toBe(204);
  });
});

describe('Migration 0003', () => {
  const quelle = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));
  function bisPlanB() {
    const ordner = mkdtempSync(join(tmpdir(), 'bh-mig-'));
    for (const f of ['0001_init.sql', '0002_plan_b.sql']) copyFileSync(join(quelle, f), join(ordner, f));
    const db = openDb(':memory:');
    migrate(db, ordner);
    seed(db);
    return db;
  }
  const regex = (db: ReturnType<typeof openDb>) => (db.prepare(`SELECT import_regex AS r FROM vorlage WHERE name = 'Bankgebühren'`).get() as { r: string }).r;

  it('ersetzt das Standard-Suchmuster und legt die Profilspalten an', () => {
    const db = bisPlanB();
    db.prepare(`UPDATE vorlage SET import_regex = 'bankgeb|kontof|entgelt' WHERE name = 'Bankgebühren'`).run();
    migrate(db);
    expect(regex(db)).toBe('bankgeb|kontof');
    const spalten = (db.prepare(`PRAGMA table_info(bankimport_profil)`).all() as { name: string }[]).map((s) => s.name);
    expect(spalten).toEqual(expect.arrayContaining(['spalte_sender', 'spalte_zweck']));
  });

  it('lässt ein angepasstes Suchmuster stehen', () => {
    const db = bisPlanB();
    db.prepare(`UPDATE vorlage SET import_regex = 'bankgeb|eigenes' WHERE name = 'Bankgebühren'`).run();
    migrate(db);
    expect(regex(db)).toBe('bankgeb|eigenes');
  });
});
