import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { leseBelegeingangEinstellungen, schreibeBelegeingangEinstellungen } from '../src/dienste/belegeingangEinstellungen';
import { pdfMitZeilen } from './belegPdf';
import { aufbauEingang, bucheAusgabe, PNG } from './belegeingangHelfer';

const RECHNUNG = ['Muster Software GmbH', 'Rechnungsnummer: R-2025-0042', 'Rechnungsdatum: 03.03.2025', 'Gesamtbetrag 119,00 EUR'];
let t: ReturnType<typeof aufbauEingang>;
afterEach(() => t.aufraeumen());

describe('Belegeingang aufnehmen und auflisten', () => {
  it('nimmt eine PDF auf, liest die Textebene und schlägt die Buchung vor', async () => {
    t = aufbauEingang();
    const b = bucheAusgabe(t.buchungen, '2025-03-06', 11_900, 'MUSTER SOFTWARE GMBH Lastschrift');
    const r = await t.eingang.aufnehmen('rechnung.pdf', pdfMitZeilen(RECHNUNG));
    expect(r.art).toBe('aufgenommen');
    if (r.art !== 'aufgenommen') return;
    expect(r.eintrag).toMatchObject({ dateiname: 'rechnung.pdf', quelle: 'ablage', status: 'erkannt', erkanntDurch: 'text', datum: '2025-03-03', betragCent: 11_900, aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042', stufe: 'sicher', kostenUsd: 0, moeglichDoppeltMit: null });
    expect(r.eintrag.kandidaten[0]?.buchungId).toBe(b.id);
    expect(readdirSync(join(t.ordner, 'belege'))).toEqual([`${r.eintrag.sha256}.pdf`]);
    expect(t.eingang.anzahl()).toBe(1);
    expect(t.eingang.liste()).toMatchObject({ modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5', kostenMonatUsd: 0, anmeldungFehlt: false });
  });

  it('erkennt Duplikate im Eingang und an Buchungen', async () => {
    t = aufbauEingang();
    const pdf = pdfMitZeilen(RECHNUNG);
    const erst = await t.eingang.aufnehmen('a.pdf', pdf);
    if (erst.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
    expect(await t.eingang.aufnehmen('b.pdf', pdf)).toEqual({ art: 'duplikat', ort: 'eingang', eingangId: erst.eintrag.id });
    const b = bucheAusgabe(t.buchungen, '2025-03-06', 500, 'Quittung');
    t.belege.anhaengen(b.id, 'q.png', PNG);
    expect(await t.eingang.aufnehmen('q.png', PNG)).toEqual({ art: 'duplikat', ort: 'buchung', buchungId: b.id, belegnummer: b.belegnummer });
    expect(t.eingang.anzahl()).toBe(1);
  });

  it('Bilder haben keine Textebene', async () => {
    t = aufbauEingang();
    const r = await t.eingang.aufnehmen('foto.png', PNG);
    expect(r).toMatchObject({ art: 'aufgenommen', eintrag: { status: 'nicht_erkannt', hinweis: 'Bild ohne Textebene', stufe: null, erkanntDurch: null } });
  });

  it('lehnt falsche Typen ab und nimmt nichts auf', async () => {
    t = aufbauEingang();
    await expect(t.eingang.aufnehmen('x.txt', Buffer.from('hallo'))).rejects.toThrow(/Nur PDF, PNG und JPEG/);
    expect(t.eingang.anzahl()).toBe(0);
  });

  it('Felder von Hand ändern setzt erkannt bzw. nicht erkannt', async () => {
    t = aufbauEingang();
    const r = await t.eingang.aufnehmen('foto.png', PNG);
    if (r.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
    expect(t.eingang.aendern(r.eintrag.id, { datum: '2025-03-03', betragCent: 500, aussteller: '' })).toMatchObject({ status: 'erkannt', erkanntDurch: 'hand', hinweis: null, aussteller: null, stufe: 'kein_treffer' });
    expect(t.eingang.aendern(r.eintrag.id, { betragCent: null })).toMatchObject({ status: 'nicht_erkannt', betragCent: null, stufe: null });
  });

  it('verwerfen löscht Eintrag und Datei', async () => {
    t = aufbauEingang();
    const r = await t.eingang.aufnehmen('foto.png', PNG);
    if (r.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
    t.eingang.verwerfen(r.eintrag.id);
    expect(t.eingang.anzahl()).toBe(0);
    expect(existsSync(join(t.ordner, 'belege', `${r.eintrag.sha256}.png`))).toBe(false);
    expect(() => t.eingang.verwerfen(r.eintrag.id)).toThrow(/nicht gefunden/);
  });

  it('markiert inhaltlich doppelte Belege', async () => {
    t = aufbauEingang();
    const a = await t.eingang.aufnehmen('a.pdf', pdfMitZeilen(RECHNUNG));
    const b = await t.eingang.aufnehmen('b.pdf', pdfMitZeilen([...RECHNUNG, 'Kopie']));
    if (a.art !== 'aufgenommen' || b.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
    expect(t.eingang.eintrag(b.eintrag.id).moeglichDoppeltMit).toBe(a.eintrag.id);
  });
});

describe('Einstellungen des Belegeingangs', () => {
  it('liest Standardwerte und speichert geprüfte Werte', () => {
    t = aufbauEingang();
    expect(leseBelegeingangEinstellungen(t.db)).toEqual({ modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5' });
    expect(schreibeBelegeingangEinstellungen(t.db, { modus: 'automatisch', deckelUsd: 5, modell: 'claude-opus-5-5' })).toEqual({ modus: 'automatisch', deckelUsd: 5, modell: 'claude-opus-5-5' });
    expect(() => schreibeBelegeingangEinstellungen(t.db, { modus: 'automatisch', deckelUsd: -1, modell: 'claude-opus-5-5' })).toThrow();
  });
});
