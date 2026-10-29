import { BelegeingangEinstellungenSchema, BelegFelderSchema, BelegZuordnenSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { leseBelegeingangEinstellungen, schreibeBelegeingangEinstellungen } from '../dienste/belegeingangEinstellungen';
import { ValidierungsFehler } from '../fehler';

const IdParam = z.object({ id: z.coerce.number().int() });
const AblageQuery = z.object({ buchungId: z.coerce.number().int().optional() });

export const belegeingangRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { belegeingang, db } = dienste;

  app.get('/belegeingang', async () => belegeingang.liste());

  /** Eine Datei je Anfrage; mit ?buchungId wird sofort an diese Buchung gehängt. */
  app.post('/belegeingang', async (req, reply) => {
    const { buchungId } = AblageQuery.parse(req.query);
    const datei = await req.file();
    if (!datei) throw new ValidierungsFehler('Keine Datei übermittelt');
    const daten = await datei.toBuffer();
    if (buchungId !== undefined) return reply.status(201).send(await belegeingang.aufnehmenUndZuordnen(datei.filename, daten, buchungId));
    const r = await belegeingang.aufnehmen(datei.filename, daten);
    return reply.status(r.art === 'aufgenommen' ? 201 : 200).send(r);
  });

  app.get('/belegeingang/einstellungen', async () => leseBelegeingangEinstellungen(db));
  app.put('/belegeingang/einstellungen', async (req) => schreibeBelegeingangEinstellungen(db, BelegeingangEinstellungenSchema.parse(req.body)));

  app.post('/belegeingang/zuordnen-sichere', async () => belegeingang.zuordnenSichere());
  app.post('/belegeingang/lesen-alle', async (_req, reply) => reply.status(202).send(belegeingang.lesenAlle()));

  app.patch('/belegeingang/:id', async (req) => belegeingang.aendern(IdParam.parse(req.params).id, BelegFelderSchema.parse(req.body)));
  app.delete('/belegeingang/:id', async (req) => {
    belegeingang.verwerfen(IdParam.parse(req.params).id);
    return { ok: true };
  });
  app.post('/belegeingang/:id/lesen', async (req, reply) => reply.status(202).send(belegeingang.lesen(IdParam.parse(req.params).id)));
  app.post('/belegeingang/:id/zuordnen', async (req) => belegeingang.zuordnen(IdParam.parse(req.params).id, BelegZuordnenSchema.parse(req.body).buchungId));
  app.get('/belegeingang/:id/buchungsvorschlag', async (req) => belegeingang.buchungsvorschlag(IdParam.parse(req.params).id));

  done();
};
