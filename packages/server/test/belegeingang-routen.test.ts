import type { BankimportProfilEingabe } from '@buchhaltung/shared';
import type { FastifyInstance } from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import type { BelegLeser } from '../src/dienste/belegeingang';
import { pdfMitZeilen } from './belegPdf';
import { CLAUDE_OK, PNG } from './belegeingangHelfer';
import { testDb } from './helfer';

const PDF = pdfMitZeilen(['Muster Software GmbH', 'Rechnungsnummer: R-2025-0042', 'Rechnungsdatum: 03.03.2025', 'Gesamtbetrag 119,00 EUR']);
let app: FastifyInstance;
let ordner: string;
const leser = vi.fn<BelegLeser>(async () => CLAUDE_OK);

function multipart(dateiname: string, inhalt: Buffer) {
  const grenze = '----eingangtest';
  const kopf = `--${grenze}\r\nContent-Disposition: form-data; name="datei"; filename="${dateiname}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  return { payload: Buffer.concat([Buffer.from(kopf), inhalt, Buffer.from(`\r\n--${grenze}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${grenze}` } };
}
const hochladen = (name: string, inhalt: Buffer, query = '') => app.inject({ method: 'POST', url: `/api/belegeingang${query}`, ...multipart(name, inhalt) });
async function buche(bruttoCent = 11_900, text = 'MUSTER SOFTWARE GMBH') {
  const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum: '2025-03-06', text, richtung: 'ausgabe', bruttoCent, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'KEIN' } });
  return res.json() as { id: number; belegnummer: string };
}

beforeEach(async () => {
  leser.mockClear();
  ordner = mkdtempSync(join(tmpdir(), 'eingang-routen-'));
  app = buildApp({ db: testDb(), datenOrdner: ordner, jetzt: () => Date.UTC(2026, 9, 29), belegLeser: leser });
  await app.ready();
});
afterEach(async () => {
  await app.dienste.belegeingang.leerlauf();
  await app.close();
  rmSync(ordner, { recursive: true, force: true });
});

describe('API Belegeingang', () => {
  it('hochladen, Duplikat, Liste, Felder, Vorschlag, zuordnen', async () => {
    const b = await buche();
    const neu = await hochladen('rechnung.pdf', PDF);
    expect(neu.statusCode).toBe(201);
    const eintrag = neu.json().eintrag as { id: number; stufe: string };
    expect(eintrag.stufe).toBe('sicher');
    const doppelt = await hochladen('nochmal.pdf', PDF);
    expect(doppelt.statusCode).toBe(200);
    expect(doppelt.json()).toEqual({ art: 'duplikat', ort: 'eingang', eingangId: eintrag.id });

    expect((await app.inject({ method: 'GET', url: '/api/belegeingang' })).json()).toMatchObject({ modus: 'manuell', eintraege: [{ id: eintrag.id }] });

    const patch = await app.inject({ method: 'PATCH', url: `/api/belegeingang/${eintrag.id}`, payload: { aussteller: 'Muster Software' } });
    expect(patch.json()).toMatchObject({ aussteller: 'Muster Software', erkanntDurch: 'hand' });
    expect((await app.inject({ method: 'PATCH', url: `/api/belegeingang/${eintrag.id}`, payload: { betragCent: 0 } })).statusCode).toBe(400);

    expect((await app.inject({ method: 'GET', url: `/api/belegeingang/${eintrag.id}/buchungsvorschlag` })).json()).toMatchObject({ datum: '2025-03-03', bruttoCent: 11_900 });

    const zu = await app.inject({ method: 'POST', url: `/api/belegeingang/${eintrag.id}/zuordnen`, payload: { buchungId: b.id } });
    expect(zu.statusCode).toBe(200);
    expect(zu.json()).toMatchObject({ hingSchon: false, belege: [{ dateiname: 'rechnung.pdf' }] });
    expect((await app.inject({ method: 'GET', url: '/api/belegeingang' })).json().eintraege).toEqual([]);
  });

  it('Fehlercodes: falscher Typ, unbekannte Buchung, unbekannter Eintrag', async () => {
    expect((await hochladen('x.txt', Buffer.from('hallo'))).json()).toMatchObject({ fehler: { code: 'BELEG_TYP' } });
    const e = (await hochladen('foto.png', PNG)).json().eintrag as { id: number };
    expect((await app.inject({ method: 'POST', url: `/api/belegeingang/${e.id}/zuordnen`, payload: { buchungId: 999 } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/belegeingang/999' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/belegeingang/${e.id}` })).json()).toEqual({ ok: true });
  });

  it('Ablegen direkt auf eine Buchung', async () => {
    const b = await buche(500, 'Quittung');
    const res = await hochladen('q.png', PNG, `?buchungId=${b.id}`);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ hingSchon: false, belege: [{ dateiname: 'q.png' }] });
    expect((await app.inject({ method: 'GET', url: '/api/belegeingang' })).json().eintraege).toEqual([]);
  });

  it('alle sicheren zuordnen', async () => {
    await buche();
    await hochladen('rechnung.pdf', PDF);
    expect((await app.inject({ method: 'POST', url: '/api/belegeingang/zuordnen-sichere' })).json()).toEqual({ zugeordnet: 1 });
  });

  it('lesen mit dem injizierten Leser', async () => {
    const e = (await hochladen('foto.png', PNG)).json().eintrag as { id: number };
    const res = await app.inject({ method: 'POST', url: `/api/belegeingang/${e.id}/lesen` });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: 'wird_gelesen' });
    await app.dienste.belegeingang.leerlauf();
    expect((await app.inject({ method: 'GET', url: '/api/belegeingang' })).json().eintraege[0]).toMatchObject({ status: 'erkannt', erkanntDurch: 'claude' });
    expect((await app.inject({ method: 'POST', url: '/api/belegeingang/lesen-alle' })).json()).toEqual({ anzahl: 0 });
  });

  it('Einstellungen lesen und speichern', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/belegeingang/einstellungen' })).json()).toEqual({ modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5' });
    const put = await app.inject({ method: 'PUT', url: '/api/belegeingang/einstellungen', payload: { modus: 'automatisch', deckelUsd: 3, modell: 'claude-opus-5-5' } });
    expect(put.json()).toEqual({ modus: 'automatisch', deckelUsd: 3, modell: 'claude-opus-5-5' });
    expect((await app.inject({ method: 'PUT', url: '/api/belegeingang/einstellungen', payload: { modus: 'immer', deckelUsd: 3, modell: 'claude-opus-5-5' } })).statusCode).toBe(400);
  });

  it('Dashboard zählt Belege im Eingang, Bank-Import meldet sichere Treffer', async () => {
    await hochladen('foto.png', PNG);
    expect((await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2026' })).json().belegeImEingang).toBe(1);
    const profil: BankimportProfilEingabe = {
      name: 'Beispielbank', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0,
      spalteDatum: 'Buchungstag', spalteBetrag: 'Betrag', spalteText: 'Verwendungszweck', spalteEmpfaenger: 'Empfänger', spalteSender: null, spalteZweck: null, spalteSaldo: 'Saldo',
      datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',',
    };
    const p = app.dienste.bankimport.profilErstellen(profil);
    const res = await app.inject({ method: 'POST', url: '/api/bankimport/uebernehmen', payload: { profilId: p.id, zeilen: [], saldo: null } });
    expect(res.json()).toMatchObject({ gebucht: 0, belegeSicher: 0 });
  });

  it('Bank-Import: scheitert die Zählung der sicheren Belege, bleibt die Antwort 200 mit 0', async () => {
    const profil: BankimportProfilEingabe = {
      name: 'Beispielbank', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0,
      spalteDatum: 'Buchungstag', spalteBetrag: 'Betrag', spalteText: 'Verwendungszweck', spalteEmpfaenger: 'Empfänger', spalteSender: null, spalteZweck: null, spalteSaldo: 'Saldo',
      datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',',
    };
    const p = app.dienste.bankimport.profilErstellen(profil);
    vi.spyOn(app.dienste.belegeingang, 'anzahlSicher').mockImplementation(() => { throw new Error('kaputt'); });
    const res = await app.inject({ method: 'POST', url: '/api/bankimport/uebernehmen', payload: { profilId: p.id, zeilen: [], saldo: null } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ gebucht: 0, belegeSicher: 0 });
  });

  it('Änderungen im Eingang (Ordner, Claude-Ergebnis) gehen an die Datensicherung', async () => {
    const merken = vi.spyOn(app.dienste.sicherung!, 'aenderungMerken');
    const id = (await hochladen('foto.png', PNG)).json().eintrag.id as number;
    merken.mockClear();
    app.dienste.belegeingang.lesen(id);
    await app.dienste.belegeingang.leerlauf();
    expect(merken).toHaveBeenCalledTimes(1);
  });
});
