// packages/server/src/routen/projekte.ts
import { AuswertungModusSchema, KontoNummerSchema, ProjektZuordnungSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import {
  afaUmhaengen, leseKontoKategorien, leseProjekte, leseProjektEinstellung, projektAendern, projektAnlegen, projektLoeschen, sammelZuordnen,
  schreibeProjektEinstellung, setzeAnlageProjekt, setzeKontoKategorie,
} from '../dienste/projekte';
import { Projektauswertung } from '../dienste/projektauswertung';
import { projektVon, setzeProjekt } from '../dienste/projektZuordnung';
import { JahrSchema } from './schemas';

const IdParam = z.object({ id: z.coerce.number().int() });
const KontoParam = z.object({ nummer: KontoNummerSchema });
const AuswertungQuery = z.object({ jahr: JahrSchema, modus: AuswertungModusSchema.default('jahr') });

export const projekteRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;
  app.get('/projekte', async () => leseProjekte(db));
  app.post('/projekte', async (req, reply) => reply.status(201).send(projektAnlegen(db, req.body)));
  app.put('/projekte/:id', async (req) => projektAendern(db, IdParam.parse(req.params).id, req.body));
  app.delete('/projekte/:id', async (req, reply) => {
    projektLoeschen(db, IdParam.parse(req.params).id);
    return reply.status(204).send();
  });
  app.put('/buchungen/:id/projekt', async (req) => {
    const id = IdParam.parse(req.params).id;
    const { projektId } = ProjektZuordnungSchema.parse(req.body);
    setzeProjekt(db, id, projektId, 'umhaengen', { jetzt: dienste.jetzt });
    return { buchungId: id, projektId: projektVon(db, id) };
  });
  app.put('/anlagen/:id/projekt', async (req) => setzeAnlageProjekt(db, IdParam.parse(req.params).id, req.body, (id) => dienste.anlagen.hole(id)));
  app.post('/projekte/:id/afa-umhaengen', async (req) => {
    const { jahr } = z.object({ jahr: JahrSchema }).parse(req.body);
    return afaUmhaengen(db, IdParam.parse(req.params).id, jahr, dienste.anlagen.liste());
  });
  app.post('/projekte/zuordnen', async (req) => sammelZuordnen(db, req.body));
  app.get('/konten/kategorien', async () => leseKontoKategorien(db));
  app.put('/konten/:nummer/kategorie', async (req) => setzeKontoKategorie(db, KontoParam.parse(req.params).nummer, req.body));
  app.get('/einstellungen/projekte', async () => leseProjektEinstellung(db));
  app.put('/einstellungen/projekte', async (req) => schreibeProjektEinstellung(db, req.body));
  const auswertung = new Projektauswertung(db, dienste.anlagen);
  app.get('/projekte/auswertung', async (req) => {
    const q = AuswertungQuery.parse(req.query);
    return auswertung.vergleich(q.jahr, q.modus);
  });
  app.get('/projekte/:id/auswertung', async (req) => {
    const q = AuswertungQuery.parse(req.query);
    return auswertung.detail(IdParam.parse(req.params).id, q.jahr, q.modus);
  });
  done();
};
