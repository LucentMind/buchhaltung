import { BuchungEingabeSchema, IsoDatumSchema, KontoNummerSchema, jahrVon } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { naechsteBelegnummer } from '../dienste/belegnummer';
import { holeVorlage } from '../dienste/vorlagen';
import { JahrSchema } from './schemas';

const IdParam = z.object({ id: z.coerce.number().int() });
const ListeQuery = z.object({
  jahr: JahrSchema.optional(),
  konto: KontoNummerSchema.optional(),
  text: z.string().optional(),
  projekt: z.union([z.literal('allgemein'), z.coerce.number().int()]).optional(),
});

export const buchungenRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  app.get('/buchungen', async (req) => dienste.buchungen.liste(ListeQuery.parse(req.query)));

  app.get('/buchungen/belegnummer-vorschlag', async (req) => {
    const { datum } = z.object({ datum: IsoDatumSchema }).parse(req.query);
    const gj = dienste.jahre.sicherstellen(jahrVon(datum));
    return { belegnummer: naechsteBelegnummer(dienste.db, gj.id, datum) };
  });

  app.get('/buchungen/:id', async (req) => dienste.buchungen.hole(IdParam.parse(req.params).id));

  app.post('/buchungen', async (req, reply) => {
    const eingabe = BuchungEingabeSchema.parse(req.body);
    let herkunft: 'manuell' | 'vorlage' = 'manuell';
    if (eingabe.art === 'einfach' && eingabe.vorlageId !== null) {
      holeVorlage(dienste.db, eingabe.vorlageId);
      herkunft = 'vorlage';
    }
    return reply.status(201).send(dienste.buchungen.erstellen(eingabe, herkunft));
  });

  app.put('/buchungen/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    return dienste.buchungen.aendern(id, BuchungEingabeSchema.parse(req.body));
  });

  app.delete('/buchungen/:id', async (req, reply) => {
    dienste.buchungen.loeschen(IdParam.parse(req.params).id);
    dienste.belege.verwaisteLoeschen();
    return reply.status(204).send();
  });

  app.post('/buchungen/:id/storno', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const { datum } = z.object({ datum: IsoDatumSchema.optional() }).parse(req.body ?? {});
    return reply.status(201).send(dienste.buchungen.stornieren(id, datum));
  });

  done();
};
