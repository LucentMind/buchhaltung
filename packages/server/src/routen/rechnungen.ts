import { AusbuchenEingabeSchema, IsoDatumSchema, LetzteNummerSchema, VerrechnenEingabeSchema, ZahlungEingabeSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { artikelAendern, artikelAnlegen, artikelLoeschen, leseArtikelListe } from '../dienste/rechnung/artikel';
import { entferneLogo, leseLogo, leseRechnungEinstellung, schreibeRechnungEinstellung, setzeLetzteNummer, setzeLogo } from '../dienste/rechnung/einstellung';
import { kundeAendern, kundeAnlegen, kundeLoeschen, leseKunde, leseKunden } from '../dienste/rechnung/kunden';
import { mahnungAnlegen, mahnVorschlag } from '../dienste/rechnung/mahnungen';
import { offenePosten, offenePostenCsv } from '../dienste/rechnung/offenePosten';
import { NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { datumBerlin } from '../zeit';

export const IdParam = z.object({ id: z.coerce.number().int() });
const NurAktive = z.object({ aktiv: z.enum(['0', '1']).optional() });
const ListeQuery = z.object({
  status: z.enum(['entwurf', 'offen', 'ueberfaellig', 'bezahlt', 'storniert']).optional(),
  kunde: z.coerce.number().int().optional(),
  art: z.enum(['rechnung', 'korrektur', 'storno', 'altposten']).optional(),
});

const OpQuery = z.object({ stichtag: IsoDatumSchema.optional(), kunde: z.coerce.number().int().optional(), ueberfaellig: z.enum(['0', '1']).optional() });
const StornoBody = z.object({ datum: IsoDatumSchema.optional() }).default({});
const LoesenBody = z.object({ datum: IsoDatumSchema.optional() });
const ErstattenBody = z.object({ finanzkonto: z.enum(['1200', '1000', '1360']), datum: IsoDatumSchema, betragCent: z.number().int().positive() });
const SICHERN = { config: { sicherungAnlass: 'rechnung' as const } };

export const rechnungenRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;
  const heute = () => datumBerlin(dienste.jetzt());
  const jahr = () => Number(heute().slice(0, 4));

  app.get('/kunden', async (req) => leseKunden(db, NurAktive.parse(req.query).aktiv === '1'));
  app.post('/kunden', async (req, reply) => reply.status(201).send(kundeAnlegen(db, req.body, jahr())));
  app.get('/kunden/:id', async (req) => leseKunde(db, IdParam.parse(req.params).id));
  app.put('/kunden/:id', async (req) => kundeAendern(db, IdParam.parse(req.params).id, req.body));
  app.delete('/kunden/:id', async (req, reply) => {
    kundeLoeschen(db, IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  app.get('/artikel', async (req) => leseArtikelListe(db, NurAktive.parse(req.query).aktiv === '1'));
  app.post('/artikel', async (req, reply) => reply.status(201).send(artikelAnlegen(db, req.body)));
  app.put('/artikel/:id', async (req) => artikelAendern(db, IdParam.parse(req.params).id, req.body));
  app.delete('/artikel/:id', async (req, reply) => {
    artikelLoeschen(db, IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  app.get('/rechnung-einstellungen', async () => leseRechnungEinstellung(db, jahr()));
  app.put('/rechnung-einstellungen', async (req) => schreibeRechnungEinstellung(db, req.body, jahr()));
  app.put('/rechnung-einstellungen/letzte-nummer', async (req, reply) => {
    const { kreis, letzte } = LetzteNummerSchema.parse(req.body);
    setzeLetzteNummer(db, kreis, letzte, jahr());
    return reply.status(204).send();
  });
  app.get('/rechnung-einstellungen/logo', async (_req, reply) => {
    const logo = leseLogo(db);
    if (!logo) throw new NichtGefundenFehler('Logo');
    return reply.header('content-type', logo.mime).send(logo.daten);
  });
  app.put('/rechnung-einstellungen/logo', async (req, reply) => {
    const datei = await req.file();
    if (!datei) throw new ValidierungsFehler('Keine Datei übermittelt');
    setzeLogo(db, await datei.toBuffer());
    return reply.status(204).send();
  });
  app.delete('/rechnung-einstellungen/logo', async (_req, reply) => {
    entferneLogo(db);
    return reply.status(204).send();
  });

  app.get('/rechnungen', async (req) => {
    const q = ListeQuery.parse(req.query);
    return dienste.rechnungen.liste({ status: q.status, kundeId: q.kunde, art: q.art });
  });
  app.post('/rechnungen', async (req, reply) => reply.status(201).send(dienste.rechnungen.entwurfAnlegen(req.body)));
  app.post('/rechnungen/altposten', async (req, reply) => reply.status(201).send(dienste.rechnungen.altpostenAnlegen(req.body)));
  /** Buchungen eines Jahres mit Rechnungs- oder Guthabenbezug (Festschreibung, Zahlung, Umbuchung); das Journal sperrt sie. Regel wie `Buchungen.pruefeKeinRechnungsbezug`: eine gelöste fremde Zahlung zählt nicht mehr. */
  app.get('/rechnungen/buchungsbezug', async (req) => {
    const { jahr } = z.object({ jahr: z.coerce.number().int() }).parse(req.query);
    return db.prepare(`SELECT b.id AS buchungId, r.id AS rechnungId, r.nummer AS nummer FROM rechnung r JOIN buchung b ON b.id = r.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ?
                       UNION SELECT b.id, r.id, r.nummer FROM zahlung_zuordnung z LEFT JOIN rechnung r ON r.id = z.rechnung_id JOIN buchung b ON b.id = z.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ?
                         GROUP BY z.buchung_id, r.id HAVING SUM(z.betrag_cent) <> 0 OR MAX(z.buchung_eigen) = 1
                       UNION SELECT b.id, r.id, r.nummer FROM zahlung_zuordnung z LEFT JOIN rechnung r ON r.id = z.rechnung_id JOIN buchung b ON b.id = z.umbuchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ?
                       ORDER BY 1`).all(jahr, jahr, jahr);
  });
  app.get('/rechnungen/:id', async (req) => dienste.rechnungen.hole(IdParam.parse(req.params).id));
  app.put('/rechnungen/:id', async (req) => dienste.rechnungen.entwurfErsetzen(IdParam.parse(req.params).id, req.body));
  app.delete('/rechnungen/:id', async (req, reply) => {
    dienste.rechnungen.entwurfLoeschen(IdParam.parse(req.params).id);
    return reply.status(204).send();
  });
  app.get('/rechnungen/:id/vorschau', async (req, reply) => {
    const pdf = await dienste.rechnungen.vorschau(IdParam.parse(req.params).id);
    return reply.header('content-type', 'application/pdf').header('content-disposition', 'inline; filename="vorschau.pdf"').send(pdf);
  });
  app.post('/rechnungen/:id/berechnen', async (req) => dienste.rechnungen.berechne(IdParam.parse(req.params).id));
  app.post('/rechnungen/:id/festschreiben', { config: { sicherungAnlass: 'rechnung' } }, async (req) => dienste.rechnungen.festschreiben(IdParam.parse(req.params).id));
  app.post('/rechnungen/:id/korrektur', async (req, reply) => reply.status(201).send(dienste.rechnungen.korrekturEntwurf(IdParam.parse(req.params).id)));
  app.post('/rechnungen/:id/storno', { config: { sicherungAnlass: 'rechnung' } }, async (req) => dienste.rechnungen.stornieren(IdParam.parse(req.params).id, StornoBody.parse(req.body ?? {}).datum));

  app.post('/rechnungen/:id/zahlungen', SICHERN, async (req, reply) => {
    const id = IdParam.parse(req.params).id;
    const e = ZahlungEingabeSchema.parse(req.body);
    if (e.art === 'erfassen') dienste.zahlungen.erfassen(id, e);
    else dienste.zahlungen.zuordnen(id, e);
    return reply.status(201).send(dienste.rechnungen.hole(id));
  });
  app.get('/rechnungen/:id/mahnungen/vorschlag', async (req) => mahnVorschlag(db, IdParam.parse(req.params).id, heute()));
  app.post('/rechnungen/:id/mahnungen', async (req, reply) => reply.status(201).send(mahnungAnlegen(db, IdParam.parse(req.params).id, req.body, heute())));
  app.get('/mahnungen/:id/datei', async (req, reply) => {
    const d = await dienste.rechnungen.mahnungDatei(IdParam.parse(req.params).id);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(d.dateiname)}`).send(d.daten);
  });

  app.post('/zuordnungen/:id/loesen', SICHERN, async (req, reply) => {
    dienste.zahlungen.loesen(IdParam.parse(req.params).id, LoesenBody.parse(req.body ?? {}).datum);
    return reply.status(204).send();
  });
  app.post('/rechnungen/:id/ausbuchen', SICHERN, async (req, reply) => {
    dienste.zahlungen.ausbuchen(IdParam.parse(req.params).id, AusbuchenEingabeSchema.parse(req.body));
    return reply.status(204).send();
  });
  app.get('/kunden/:id/guthaben', async (req) => {
    const { id } = IdParam.parse(req.params);
    leseKunde(db, id);
    return { guthabenCent: dienste.zahlungen.guthaben(id) };
  });
  app.post('/kunden/:id/guthaben/verrechnen', SICHERN, async (req, reply) => {
    dienste.zahlungen.verrechnen(IdParam.parse(req.params).id, VerrechnenEingabeSchema.parse(req.body));
    return reply.status(204).send();
  });
  app.post('/kunden/:id/guthaben/erstatten', SICHERN, async (req, reply) => {
    dienste.zahlungen.erstatten(IdParam.parse(req.params).id, ErstattenBody.parse(req.body));
    return reply.status(204).send();
  });

  const op = (q: unknown) => {
    const o = OpQuery.parse(q);
    return offenePosten(db, { stichtag: o.stichtag ?? heute(), kundeId: o.kunde, nurUeberfaellig: o.ueberfaellig === '1' });
  };
  app.get('/offene-posten', async (req) => op(req.query));
  app.get('/offene-posten.csv', async (req, reply) =>
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="offene-posten.csv"').send(offenePostenCsv(op(req.query))));

  for (const rolle of ['datei', 'sichtkopie'] as const) {
    app.get(`/rechnungen/:id/${rolle}`, async (req, reply) => {
      const d = dienste.rechnungen.datei(IdParam.parse(req.params).id, rolle === 'datei' ? 'rechnung' : 'sichtkopie');
      return reply
        .header('content-type', d.mime === 'application/xml' ? 'application/xml; charset=utf-8' : d.mime)
        .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(d.dateiname)}`)
        .header('x-content-type-options', 'nosniff')
        .send(d.daten);
    });
  }

  done();
};
