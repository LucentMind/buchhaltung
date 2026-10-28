import { KontoEingabeSchema, KontoNummerSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { bilanz, guv, ustUebersicht } from '../dienste/auswertungen';
import { kontoAendern, kontoAnlegen, leseKonten } from '../dienste/konten';
import { kontenblatt, saldenliste } from '../dienste/salden';
import { JahrSchema } from './schemas';

const JahrQuery = z.object({ jahr: JahrSchema });

export const kontenRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;

  app.get('/konten', async (req) => {
    const { aktiv } = z.object({ aktiv: z.enum(['0', '1']).optional() }).parse(req.query);
    const konten = leseKonten(db);
    return aktiv === undefined ? konten : konten.filter((k) => k.aktiv === (aktiv === '1'));
  });

  app.post('/konten', async (req, reply) => reply.status(201).send(kontoAnlegen(db, KontoEingabeSchema.parse(req.body))));

  app.put('/konten/:nummer', async (req) => {
    const { nummer } = z.object({ nummer: KontoNummerSchema }).parse(req.params);
    return kontoAendern(db, nummer, KontoEingabeSchema.parse(req.body));
  });

  app.get('/auswertungen/saldenliste', async (req) => saldenliste(db, JahrQuery.parse(req.query).jahr));

  app.get('/auswertungen/kontenblatt', async (req) => {
    const { jahr, konto } = JahrQuery.extend({ konto: KontoNummerSchema }).parse(req.query);
    return kontenblatt(db, konto, jahr);
  });

  app.get('/auswertungen/journal', async (req) => dienste.buchungen.liste({ jahr: JahrQuery.parse(req.query).jahr }));

  app.get('/auswertungen/bilanz', async (req) => bilanz(db, JahrQuery.parse(req.query).jahr));
  app.get('/auswertungen/guv', async (req) => guv(db, JahrQuery.parse(req.query).jahr));
  app.get('/auswertungen/ust', async (req) => ustUebersicht(db, JahrQuery.parse(req.query).jahr));

  done();
};
