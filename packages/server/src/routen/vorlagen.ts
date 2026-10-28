import { VorlageEingabeSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { aendereVorlage, erstelleVorlage, holeVorlage, leseVorlagen, loescheVorlage } from '../dienste/vorlagen';

const IdParam = z.object({ id: z.coerce.number().int() });

export const vorlagenRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;
  app.get('/vorlagen', async () => leseVorlagen(db));
  app.get('/vorlagen/:id', async (req) => holeVorlage(db, IdParam.parse(req.params).id));
  app.post('/vorlagen', async (req, reply) => reply.status(201).send(erstelleVorlage(db, VorlageEingabeSchema.parse(req.body))));
  app.put('/vorlagen/:id', async (req) => aendereVorlage(db, IdParam.parse(req.params).id, VorlageEingabeSchema.parse(req.body)));
  app.delete('/vorlagen/:id', async (req, reply) => {
    loescheVorlage(db, IdParam.parse(req.params).id);
    return reply.status(204).send();
  });
  done();
};
