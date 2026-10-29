import { EntsperrenEingabeSchema, JahrEingabeSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { JahrSchema } from './schemas';

const JahrParam = z.object({ jahr: JahrSchema });

export const geschaeftsjahreRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  app.get('/geschaeftsjahre', async () => dienste.jahre.alle());

  app.post('/geschaeftsjahre', async (req, reply) => {
    const { jahr } = JahrEingabeSchema.parse(req.body);
    return reply.status(201).send(dienste.jahre.sicherstellen(jahr));
  });

  app.post('/geschaeftsjahre/:jahr/entsperren', async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    const { begruendung, bestaetigung } = EntsperrenEingabeSchema.parse(req.body);
    return dienste.jahre.entsperren(jahr, begruendung, bestaetigung);
  });

  app.post('/geschaeftsjahre/:jahr/abschliessen', { config: { sicherungAnlass: 'jahresabschluss' } }, async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    return dienste.abschluss.abschliessen(jahr);
  });

  done();
};
