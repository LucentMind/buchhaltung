import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { erledigeKlaerung, leseKlaerung, zaehleOffeneKlaerungen } from '../dienste/klaerung';
import { leseProtokoll } from '../dienste/protokoll';
import { zaehlePruefungen } from '../dienste/pruefungen';
import { ueberfaellige } from '../dienste/rechnung/offenePosten';
import { jahresergebnis, kontostaende } from '../dienste/salden';
import { betroffeneJahre } from '../migration/ergebnisuebernahme';
import { datumBerlin } from '../zeit';
import { JahrSchema } from './schemas';

export const sonstigeRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;

  app.get('/protokoll', async (req) => {
    const { jahr } = z.object({ jahr: JahrSchema.optional() }).parse(req.query);
    return leseProtokoll(db, jahr);
  });

  app.get('/klaerung', async (req) => {
    const { status } = z.object({ status: z.enum(['offen', 'erledigt']).optional() }).parse(req.query);
    return leseKlaerung(db, status);
  });

  app.put('/klaerung/:id/erledigt', async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    erledigeKlaerung(db, id);
    return reply.status(204).send();
  });

  app.get('/dashboard', async (req) => {
    const { jahr } = z.object({ jahr: JahrSchema }).parse(req.query);
    const stichtag = `${jahr}-12-31`;
    const ergebnisCent = jahresergebnis(db, jahr);
    const pruefungen = dienste.abschluss.pruefungen(jahr);
    return {
      jahr,
      kontostaende: kontostaende(db, stichtag),
      ergebnisCent,
      jahre: dienste.jahre.alle(),
      offeneKlaerungen: zaehleOffeneKlaerungen(db, jahr),
      belegeImEingang: dienste.belegeingang.anzahl(),
      ...zaehlePruefungen(pruefungen),
      ergebnisuebernahmeJahre: betroffeneJahre(db).map((j) => j.jahr),
      ueberfaelligeRechnungen: ueberfaellige(db, datumBerlin(dienste.jetzt())),
    };
  });

  done();
};
