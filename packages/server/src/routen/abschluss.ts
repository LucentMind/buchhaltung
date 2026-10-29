import { AbschlussSchrittSchema, EinstellungenSchema, RueckstellungEingabeSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { leseEinstellungen, schreibeEinstellungen } from '../dienste/einstellungen';
import { JahrSchema } from './schemas';

const JahrParam = z.object({ jahr: JahrSchema });

export const abschlussRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { abschluss, db } = dienste;

  app.get('/geschaeftsjahre/:jahr/abschluss', async (req) => abschluss.status(JahrParam.parse(req.params).jahr));

  app.post('/geschaeftsjahre/:jahr/abschluss/:schritt', async (req, reply) => {
    const { jahr, schritt } = JahrParam.extend({ schritt: AbschlussSchrittSchema }).parse(req.params);
    const buchungen = abschluss.ausfuehren(jahr, schritt);
    // Ersetzte Abschlussbuchungen nehmen ihre Belegverknüpfungen mit; Dateien ohne Verweis aufräumen.
    dienste.belege.verwaisteLoeschen();
    return reply.status(201).send(buchungen);
  });

  app.put('/geschaeftsjahre/:jahr/abschluss/rueckstellung', async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    const buchungen = abschluss.rueckstellungUeberschreiben(jahr, RueckstellungEingabeSchema.parse(req.body));
    dienste.belege.verwaisteLoeschen();
    return buchungen;
  });

  app.delete('/geschaeftsjahre/:jahr/abschluss/rueckstellung', async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    const buchungen = abschluss.rueckstellungZuruecksetzen(jahr);
    dienste.belege.verwaisteLoeschen();
    return buchungen;
  });

  app.get('/pruefungen', async (req) => abschluss.pruefungen(z.object({ jahr: JahrSchema }).parse(req.query).jahr));

  app.get('/einstellungen', async () => leseEinstellungen(db));
  app.put('/einstellungen', async (req) => schreibeEinstellungen(db, EinstellungenSchema.parse(req.body)));

  done();
};
