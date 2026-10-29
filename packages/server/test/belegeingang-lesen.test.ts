import { afterEach, describe, expect, it, vi } from 'vitest';
import { schreibeBelegeingangEinstellungen } from '../src/dienste/belegeingangEinstellungen';
import { pdfMitZeilen } from './belegPdf';
import { aufbauEingang, CLAUDE_OK, PNG } from './belegeingangHelfer';

let t: ReturnType<typeof aufbauEingang>;
afterEach(() => t.aufraeumen());

/** Ein PNG je Variante (andere Bytes, andere Prüfsumme). */
async function foto(variante = 0) {
  const r = await t.eingang.aufnehmen(`foto-${variante}.png`, Buffer.concat([PNG, Buffer.from([variante])]));
  if (r.art !== 'aufgenommen') throw new Error('nicht aufgenommen');
  return r.eintrag;
}
const automatisch = (deckelUsd = 2) => schreibeBelegeingangEinstellungen(t.db, { modus: 'automatisch', deckelUsd, modell: 'claude-sonnet-5-5' });
const laeufe = () => t.db.prepare('SELECT sha256, modell, kosten_usd, ergebnis FROM belegeingang_lauf ORDER BY id').all();
const lauf = (zeitpunkt: string, kosten: number) => t.db.prepare(`INSERT INTO belegeingang_lauf (zeitpunkt, sha256, modell, kosten_usd, ergebnis) VALUES (?, 'x', 'm', ?, 'erkannt')`).run(zeitpunkt, kosten);

describe('Lesen mit Claude', () => {
  it('manuell: nur per Knopf; Ergebnis, Kosten und Lauf werden gespeichert', async () => {
    t = aufbauEingang();
    const e = await foto();
    expect(t.leser).not.toHaveBeenCalled();
    expect(t.eingang.lesen(e.id).status).toBe('wird_gelesen');
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledWith({ pfad: expect.stringMatching(new RegExp(`${e.sha256}\\.png$`)), modell: 'claude-sonnet-5-5', maxBudgetUsd: 0.25 });
    expect(t.eingang.eintrag(e.id)).toMatchObject({ status: 'erkannt', erkanntDurch: 'claude', datum: '2025-03-03', betragCent: 11_900, steuerCent: 1_900, aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042', kostenUsd: 0.03 });
    expect(t.eingang.liste().kostenMonatUsd).toBeCloseTo(0.03);
    expect(laeufe()).toEqual([{ sha256: e.sha256, modell: 'claude-sonnet-5-5', kosten_usd: 0.03, ergebnis: 'erkannt' }]);
  });

  it('automatisch: nicht erkannte Belege kommen in die Warteschlange, erkannte nicht', async () => {
    t = aufbauEingang();
    automatisch();
    await foto();
    await t.eingang.aufnehmen('r.pdf', pdfMitZeilen(['Firma', 'Datum 01.04.2025', 'Total 20,00']));
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(1);
  });

  it('Deckel: Vormonat zählt nicht, darüber kein automatischer Lauf, der Knopf geht trotzdem', async () => {
    t = aufbauEingang();
    automatisch(2);
    lauf('2026-09-30T23:00:00.000Z', 5);
    const a = await foto(1);
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(1);
    expect(t.eingang.eintrag(a.id).status).toBe('erkannt');
    lauf('2026-10-01T08:00:00.000Z', 2);
    const b = await foto(2);
    expect(t.eingang.eintrag(b.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Deckel erreicht' });
    expect(t.leser).toHaveBeenCalledTimes(1);
    t.eingang.lesen(b.id);
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(2);
  });

  it('Fehler des Laufs: Status fehler mit Meldung, Kosten zählen', async () => {
    t = aufbauEingang();
    t.leser.mockResolvedValueOnce({ ok: false, code: 'SDK', nachricht: 'Dienst überlastet', kostenUsd: 0.01 });
    const e = await foto();
    t.eingang.lesen(e.id);
    await t.eingang.leerlauf();
    expect(t.eingang.eintrag(e.id)).toMatchObject({ status: 'fehler', hinweis: 'Dienst überlastet', kostenUsd: 0.01 });
    expect(laeufe()).toEqual([expect.objectContaining({ ergebnis: 'fehler', kosten_usd: 0.01 })]);
  });

  it('fehlende Anmeldung: wird gemeldet, automatische Läufe unterbleiben', async () => {
    t = aufbauEingang();
    automatisch();
    t.leser.mockResolvedValueOnce({ ok: false, code: 'ANMELDUNG_FEHLT', nachricht: 'Anmeldung fehlt', kostenUsd: 0 });
    await foto(1);
    await t.eingang.leerlauf();
    expect(t.eingang.liste().anmeldungFehlt).toBe(true);
    const b = await foto(2);
    expect(t.eingang.eintrag(b.id).hinweis).toBe('Keine Anmeldung');
    expect(t.leser).toHaveBeenCalledTimes(1);
  });

  it('Anmeldung fehlt laut Assistent: ebenfalls gemeldet', () => {
    t = aufbauEingang();
    t.anmeldung.fehlt = true;
    expect(t.eingang.liste().anmeldungFehlt).toBe(true);
  });

  it('Fremdwährung: nicht erkannt, Betrag wird nicht übernommen', async () => {
    t = aufbauEingang();
    if (!CLAUDE_OK.ok) throw new Error('Testdaten');
    t.leser.mockResolvedValueOnce({ ...CLAUDE_OK, werte: { ...CLAUDE_OK.werte, waehrung: 'USD' } });
    const e = await foto();
    t.eingang.lesen(e.id);
    await t.eingang.leerlauf();
    expect(t.eingang.eintrag(e.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Fremdwährung', betragCent: null, steuerCent: null, datum: '2025-03-03' });
  });

  it('Handwerte bleiben, leere Felder werden ergänzt', async () => {
    t = aufbauEingang();
    const e = await foto();
    t.eingang.aendern(e.id, { betragCent: 500 });
    t.eingang.lesen(e.id);
    await t.eingang.leerlauf();
    expect(t.eingang.eintrag(e.id)).toMatchObject({ status: 'erkannt', erkanntDurch: 'hand', betragCent: 500, datum: '2025-03-03' });
  });

  it('verworfen während des Laufs: kein Fehler, der Lauf zählt', async () => {
    t = aufbauEingang();
    let freigeben!: () => void;
    t.leser.mockImplementationOnce(() => new Promise((ok) => { freigeben = () => ok(CLAUDE_OK); }));
    const e = await foto();
    t.eingang.lesen(e.id);
    await new Promise((r) => setTimeout(r, 0));
    t.eingang.verwerfen(e.id);
    freigeben();
    await t.eingang.leerlauf();
    expect(t.eingang.anzahl()).toBe(0);
    expect(laeufe()).toHaveLength(1);
  });

  it('anhalten verwirft einen laufenden Lauf und leert die Warteschlange', async () => {
    t = aufbauEingang();
    let freigeben!: () => void;
    t.leser.mockImplementationOnce(() => new Promise((ok) => { freigeben = () => ok(CLAUDE_OK); }));
    const [a, b] = await Promise.all([foto(1), foto(2)]);
    t.eingang.lesen(a!.id);
    t.eingang.lesen(b!.id);
    await new Promise((r) => setTimeout(r, 0));
    t.eingang.anhalten();
    // Hängende Zeilen werden sofort zurückgesetzt: die Oberfläche kann sie neu lesen.
    for (const x of [a!, b!]) expect(t.eingang.eintrag(x.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Lesen unterbrochen' });
    freigeben();
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(1);
    for (const x of [a!, b!]) expect(t.eingang.eintrag(x.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Lesen unterbrochen', erkanntDurch: null });
    expect(laeufe()).toHaveLength(0);
    // Danach lässt sich wieder lesen.
    t.eingang.lesen(a!.id);
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(2);
    expect(t.eingang.eintrag(a!.id)).toMatchObject({ status: 'erkannt', erkanntDurch: 'claude' });
    expect(laeufe()).toHaveLength(1);
  });

  it('Serie automatischer Uploads: der Deckel gilt beim Lesen, nicht nur beim Einreihen', async () => {
    t = aufbauEingang();
    automatisch(0.05);
    const [a, b, c] = await Promise.all([foto(1), foto(2), foto(3)]);
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(2);
    expect(t.eingang.eintrag(a!.id).status).toBe('erkannt');
    expect(t.eingang.eintrag(b!.id).status).toBe('erkannt');
    expect(t.eingang.eintrag(c!.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Deckel erreicht' });
    expect(laeufe()).toHaveLength(2);
  });

  it('Serie automatischer Uploads: fehlende Anmeldung stoppt die übrigen ohne Lauf', async () => {
    t = aufbauEingang();
    automatisch();
    t.leser.mockResolvedValueOnce({ ok: false, code: 'ANMELDUNG_FEHLT', nachricht: 'Anmeldung fehlt', kostenUsd: 0 });
    const [, b] = await Promise.all([foto(1), foto(2)]);
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(1);
    expect(t.eingang.eintrag(b!.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Keine Anmeldung' });
    expect(laeufe()).toHaveLength(1);
  });

  it('beimStart setzt hängende Läufe zurück; lesenAlle reiht alle offenen ein', async () => {
    t = aufbauEingang();
    const a = await foto(1);
    await foto(2);
    t.db.prepare(`UPDATE beleg_eingang SET status = 'wird_gelesen' WHERE id = ?`).run(a.id);
    expect(t.eingang.beimStart()).toBe(1);
    expect(t.eingang.eintrag(a.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Lesen unterbrochen' });
    expect(t.eingang.lesenAlle()).toEqual({ anzahl: 2 });
    await t.eingang.leerlauf();
    expect(t.leser).toHaveBeenCalledTimes(2);
  });

  it('Ergebnis nur auf dieselbe Zeile: ein neuer Beleg mit derselben id bleibt unberührt', async () => {
    t = aufbauEingang();
    let freigeben!: () => void;
    t.leser.mockImplementationOnce(() => new Promise((ok) => { freigeben = () => ok(CLAUDE_OK); }));
    const e = await foto(1);
    t.eingang.lesen(e.id);
    await new Promise((r) => setTimeout(r, 0));
    // Zeile verschwindet (z. B. Wiederherstellung), ein anderer Beleg erhält dieselbe id und ist ebenfalls „wird gelesen“.
    t.db.prepare('DELETE FROM beleg_eingang WHERE id = ?').run(e.id);
    t.db.prepare(`INSERT INTO beleg_eingang (id, sha256, dateiname, mime, groesse_bytes, quelle, status) VALUES (?, ?, 'anderer.png', 'image/png', 1, 'ablage', 'wird_gelesen')`).run(e.id, 'f'.repeat(64));
    freigeben();
    await t.eingang.leerlauf();
    expect(t.db.prepare('SELECT status, datum, betrag_cent, aussteller, erkannt_durch FROM beleg_eingang WHERE id = ?').get(e.id)).toEqual({ status: 'wird_gelesen', datum: null, betrag_cent: null, aussteller: null, erkannt_durch: null });
    expect(laeufe()).toHaveLength(1);
  });

  it.each([
    ['Laufprotokoll', 'INSERT INTO belegeingang_lauf', 'Laufprotokoll nicht schreibbar'],
    ['Ergebnis', 'UPDATE beleg_eingang SET status = ?, hinweis = ?, datum', 'Ergebnis nicht schreibbar'],
  ])('Fehler beim Übernehmen (%s): die Zeile bleibt nicht auf „wird gelesen“ hängen', async (_name, anfang, meldung) => {
    t = aufbauEingang();
    const e = await foto(1);
    const echt = t.db.prepare.bind(t.db);
    const spy = vi.spyOn(t.db, 'prepare').mockImplementation(((sql: string) => {
      if (sql.startsWith(anfang)) throw new Error(meldung);
      return echt(sql);
    }) as typeof t.db.prepare);
    t.eingang.lesen(e.id);
    await t.eingang.leerlauf();
    spy.mockRestore();
    expect(t.eingang.eintrag(e.id)).toMatchObject({ status: 'fehler', hinweis: meldung, datum: null, betragCent: null });
  });

  it('nachAenderung wird nach einem geschriebenen Ergebnis gerufen, nicht nach einem verworfenen', async () => {
    const nachAenderung = vi.fn();
    t = aufbauEingang({ nachAenderung });
    const e = await foto(1);
    t.eingang.lesen(e.id);
    await t.eingang.leerlauf();
    expect(nachAenderung).toHaveBeenCalledTimes(1);
    let freigeben!: () => void;
    t.leser.mockImplementationOnce(() => new Promise((ok) => { freigeben = () => ok(CLAUDE_OK); }));
    t.eingang.lesen(e.id);
    await new Promise((r) => setTimeout(r, 0));
    t.eingang.verwerfen(e.id);
    freigeben();
    await t.eingang.leerlauf();
    expect(nachAenderung).toHaveBeenCalledTimes(1);
  });
});
