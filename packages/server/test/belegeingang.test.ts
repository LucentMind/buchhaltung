import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValidierungsFehler } from '../src/fehler';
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
    await expect(t.eingang.aufnehmen('x.txt', Buffer.from('hallo'))).rejects.toThrow(/Nur PDF, PNG, JPEG und E-Rechnungs-XML/);
    expect(t.eingang.anzahl()).toBe(0);
  });

  it('lehnt E-Rechnungs-XML ab, der Belegeingang kennt nur PDF und Bilder', async () => {
    t = aufbauEingang();
    const xml = Buffer.from('<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"></rsm:CrossIndustryInvoice>');
    await expect(t.eingang.aufnehmen('r.xml', xml)).rejects.toThrow(/Im Belegeingang sind nur PDF, PNG und JPEG erlaubt/);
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

describe('Belegeingang zuordnen', () => {
  async function eingangMitRechnung() {
    const r = await t.eingang.aufnehmen('rechnung.pdf', pdfMitZeilen(RECHNUNG));
    if (r.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
    return r.eintrag;
  }

  it('hängt den Beleg an, protokolliert mit Begründung und leert den Eingang', async () => {
    t = aufbauEingang();
    const b = bucheAusgabe(t.buchungen, '2025-03-06', 11_900, 'MUSTER SOFTWARE GMBH');
    const e = await eingangMitRechnung();
    const z = t.eingang.zuordnen(e.id, b.id);
    expect(z.hingSchon).toBe(false);
    expect(z.belege).toEqual([{ sha256: e.sha256, dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: e.groesseBytes }]);
    expect(t.eingang.anzahl()).toBe(0);
    const p = t.db.prepare('SELECT begruendung FROM aenderungsprotokoll WHERE buchung_id = ?').all(b.id) as { begruendung: string }[];
    expect(p.map((x) => x.begruendung)).toContain('Belegeingang');
    expect(existsSync(join(t.ordner, 'belege', `${e.sha256}.pdf`))).toBe(true);
  });

  it('gesperrte Jahre: Zuordnen ohne Entsperren, Kandidat zeigt das Schloss', async () => {
    t = aufbauEingang();
    const b = bucheAusgabe(t.buchungen, '2025-03-06', 11_900, 'MUSTER SOFTWARE GMBH');
    t.db.prepare("UPDATE geschaeftsjahr SET status = 'abgeschlossen' WHERE jahr = 2025").run();
    const e = await eingangMitRechnung();
    expect(e.kandidaten[0]).toMatchObject({ buchungId: b.id, jahrGesperrt: true });
    expect(t.eingang.zuordnen(e.id, b.id).belege).toHaveLength(1);
  });

  it('Abschlussbuchung oder fehlende Buchung: Fehler, der Beleg bleibt im Eingang', async () => {
    t = aufbauEingang();
    const abschluss = t.buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'USt-Verrechnung', zeilen: [{ konto: '1776', seite: 'soll', betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false }, { konto: '1780', seite: 'haben', betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false }] }, 'abschluss', 'ust');
    const e = await eingangMitRechnung();
    expect(() => t.eingang.zuordnen(e.id, abschluss.id)).toThrow(/Abschlussablauf/);
    expect(() => t.eingang.zuordnen(e.id, 9999)).toThrow(/nicht gefunden/);
    expect(t.eingang.anzahl()).toBe(1);
  });

  it('hing der Beleg schon an der Buchung, wird nur die Eingangszeile gelöscht', async () => {
    t = aufbauEingang();
    const b = bucheAusgabe(t.buchungen, '2025-03-06', 11_900, 'MUSTER SOFTWARE GMBH');
    const e = await eingangMitRechnung();
    t.belege.verknuepfen(b.id, { sha256: e.sha256, mime: e.mime, groesseBytes: e.groesseBytes, dateiname: 'rechnung.pdf' });
    expect(t.eingang.zuordnen(e.id, b.id)).toMatchObject({ hingSchon: true });
    expect(t.eingang.anzahl()).toBe(0);
  });

  it('alle sicheren in einer Transaktion; ein Fehler rollt alles zurück', async () => {
    t = aufbauEingang();
    bucheAusgabe(t.buchungen, '2025-03-06', 11_900, 'MUSTER SOFTWARE GMBH');
    bucheAusgabe(t.buchungen, '2025-04-02', 2_000, 'BEISPIEL HOSTING');
    await eingangMitRechnung();
    await t.eingang.aufnehmen('hosting.pdf', pdfMitZeilen(['Beispiel Hosting AG', 'Datum: 01.04.2025', 'Total 20,00']));
    await t.eingang.aufnehmen('foto.png', PNG);
    expect(t.eingang.anzahlSicher()).toBe(2);

    const original = t.belege.verknuepfen.bind(t.belege);
    let aufrufe = 0;
    const spion = vi.spyOn(t.belege, 'verknuepfen').mockImplementation((...args) => {
      aufrufe++;
      if (aufrufe === 2) throw new ValidierungsFehler('kaputt');
      return original(...args);
    });
    expect(() => t.eingang.zuordnenSichere()).toThrow(/hosting\.pdf.*kaputt/);
    expect(t.eingang.anzahl()).toBe(3);
    spion.mockRestore();

    expect(t.eingang.zuordnenSichere()).toEqual({ zugeordnet: 2 });
    expect(t.eingang.anzahl()).toBe(1);
  });

  it('Ablegen auf eine Buchung: aufnehmen und sofort zuordnen, auch aus dem Eingang', async () => {
    t = aufbauEingang();
    const b = bucheAusgabe(t.buchungen, '2025-03-06', 500, 'Quittung');
    expect((await t.eingang.aufnehmenUndZuordnen('q.png', PNG, b.id)).belege).toHaveLength(1);
    expect(t.eingang.anzahl()).toBe(0);
    expect(await t.eingang.aufnehmenUndZuordnen('q.png', PNG, b.id)).toMatchObject({ hingSchon: true });
    const andere = bucheAusgabe(t.buchungen, '2025-03-07', 600, 'Andere');
    await expect(t.eingang.aufnehmenUndZuordnen('q.png', PNG, andere.id)).rejects.toThrow(/hängt schon an Buchung/);
    const e = await eingangMitRechnung();
    expect((await t.eingang.aufnehmenUndZuordnen('rechnung.pdf', pdfMitZeilen(RECHNUNG), andere.id)).belege.map((x) => x.sha256)).toEqual([e.sha256]);
  });

  it('Buchungsvorschlag: Text aus Aussteller und Nummer, Kontierung aus der Historie', async () => {
    t = aufbauEingang();
    const frueher = bucheAusgabe(t.buchungen, '2025-02-05', 11_900, 'MUSTER SOFTWARE GMBH Februar');
    const e = await eingangMitRechnung();
    expect(t.eingang.buchungsvorschlag(e.id)).toEqual({
      datum: '2025-03-03', text: 'Muster Software GmbH · Rechnung R-2025-0042', bruttoCent: 11_900, richtung: 'ausgabe', finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'KEIN', quelle: `wie Beleg ${frueher.belegnummer}`,
    });
  });

  it('Buchungsvorschlag ohne Angaben: Dateiname als Text, keine Kontierung', async () => {
    t = aufbauEingang();
    const r = await t.eingang.aufnehmen('Tankquittung.png', PNG);
    if (r.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
    expect(t.eingang.buchungsvorschlag(r.eintrag.id)).toMatchObject({ text: 'Tankquittung', datum: null, bruttoCent: null, gegenkonto: null, quelle: null });
  });
});
