import { AnlageEingabeSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { JahrSchema } from './schemas';

const IdParam = z.object({ id: z.coerce.number().int() });

export const anlagenRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  app.get('/anlagen', async () => dienste.anlagen.liste());

  app.get('/anlagen/:id', async (req) => dienste.anlagen.hole(IdParam.parse(req.params).id));

  app.post('/anlagen', async (req, reply) => reply.status(201).send(dienste.anlagen.erstellen(AnlageEingabeSchema.parse(req.body))));

  app.put('/anlagen/:id', async (req) => dienste.anlagen.aendern(IdParam.parse(req.params).id, AnlageEingabeSchema.parse(req.body)));

  app.delete('/anlagen/:id', async (req, reply) => {
    dienste.anlagen.loeschen(IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  app.get('/anlagen/:id/afa-plan', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { bis } = z.object({ bis: JahrSchema.optional() }).parse(req.query);
    return dienste.anlagen.plan(id, bis ?? new Date().getFullYear() + 1);
  });

  app.get('/auswertungen/anlagenspiegel', async (req) => {
    const { jahr } = z.object({ jahr: JahrSchema }).parse(req.query);
    return dienste.anlagen.anlagenspiegel(jahr);
  });

  done();
};
