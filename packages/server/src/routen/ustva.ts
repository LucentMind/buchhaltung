import { USTVA_ZEITRAEUME, UstvaAbgabeEingabeSchema, UstvaEinstellungSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { markiereUebermittelt, nimmLetzteAbgabeZurueck, schreibeUstvaEinstellung, ustvaDetail } from '../dienste/ustva';
import { ustvaJahresuebersicht } from '../dienste/ustvaJahr';
import { datumBerlin } from '../zeit';
import { JahrSchema } from './schemas';

const JahrParam = z.object({ jahr: JahrSchema });
export const UstvaParams = z.object({ jahr: JahrSchema, zeitraum: z.enum(USTVA_ZEITRAEUME) });

export const ustvaRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;
  const heute = () => datumBerlin(dienste.jetzt());
  const jetztIso = () => new Date(dienste.jetzt()).toISOString();

  app.get('/ustva/:jahr', async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    dienste.jahre.holeOderFehler(jahr);
    return ustvaJahresuebersicht(db, jahr, heute());
  });

  app.put('/ustva/:jahr/einstellung', async (req, reply) => {
    const { jahr } = JahrParam.parse(req.params);
    dienste.jahre.holeOderFehler(jahr);
    schreibeUstvaEinstellung(db, jahr, UstvaEinstellungSchema.parse(req.body), jetztIso());
    return reply.status(204).send();
  });

  app.get('/ustva/:jahr/:zeitraum', async (req) => {
    const { jahr, zeitraum } = UstvaParams.parse(req.params);
    dienste.jahre.holeOderFehler(jahr);
    return ustvaDetail(db, jahr, zeitraum, heute());
  });

  app.post('/ustva/:jahr/:zeitraum/abgaben', async (req, reply) => {
    const { jahr, zeitraum } = UstvaParams.parse(req.params);
    dienste.jahre.holeOderFehler(jahr);
    return reply.status(201).send(markiereUebermittelt(db, jahr, zeitraum, UstvaAbgabeEingabeSchema.parse(req.body), heute(), jetztIso()));
  });

  app.delete('/ustva/:jahr/:zeitraum/abgaben/letzte', async (req, reply) => {
    const { jahr, zeitraum } = UstvaParams.parse(req.params);
    nimmLetzteAbgabeZurueck(db, jahr, zeitraum);
    return reply.status(204).send();
  });

  done();
};
