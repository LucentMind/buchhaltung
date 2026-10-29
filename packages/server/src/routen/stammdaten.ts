import { FRIST_ARTEN, FristStatusEingabeSchema, KontoNummerSchema, StammdatenSchema, kontoTypVorschlag, type Konto } from '@buchhaltung/shared';
import { SKR03_VOLLSTAENDIG } from '@buchhaltung/shared/skr03';
import { TAXONOMIE_VERSIONEN, sucheTaxonomie, taxonomieAuszug, taxonomieVorschlag } from '@buchhaltung/shared/taxonomie';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { fristenUebersicht, setzeFristStatus } from '../dienste/fristen';
import { leseStammdaten, schreibeStammdaten } from '../dienste/stammdaten';
import { NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { datumBerlin } from '../zeit';
import { JahrSchema } from './schemas';

export const stammdatenRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { db } = dienste;

  app.get('/stammdaten', async () => leseStammdaten(db));
  app.put('/stammdaten', async (req) => schreibeStammdaten(db, StammdatenSchema.parse(req.body), datumBerlin(dienste.jetzt())));

  // Suche im Taxonomie-Auszug für die Zuordnung der Konten (höchstens 50 Treffer).
  app.get('/taxonomie/:version', async (req) => {
    const { version } = z.object({ version: z.enum(TAXONOMIE_VERSIONEN) }).parse(req.params);
    const { suche } = z.object({ suche: z.string().max(100).default('') }).parse(req.query);
    return sucheTaxonomie(taxonomieAuszug(version), suche, 50);
  });

  // Bezeichnungen aller Positionen einer Taxonomie für die lesbare Anzeige der Zuordnung.
  app.get('/taxonomie/:version/bezeichnungen', async (req) => {
    const { version } = z.object({ version: z.enum(TAXONOMIE_VERSIONEN) }).parse(req.params);
    return Object.fromEntries(taxonomieAuszug(version).positionen.map((p) => [p.name, p.bezeichnung]));
  });

  // Suche im vollständigen SKR03 (Nummernpräfix oder Textteil, höchstens 50 Treffer) mit Typ- und Positionsvorschlag.
  app.get('/skr03', async (req) => {
    const { suche } = z.object({ suche: z.string().max(100).default('') }).parse(req.query);
    const s = suche.trim().toLowerCase();
    if (!s) return [];
    const vorhanden = new Set((db.prepare('SELECT nummer FROM konto').all() as { nummer: string }[]).map((r) => r.nummer));
    return SKR03_VOLLSTAENDIG.filter((k) => k.nummer.startsWith(s) || k.name.toLowerCase().includes(s))
      .slice(0, 50)
      .map((k) => {
        const typ = kontoTypVorschlag(k.nummer);
        return { ...k, typVorschlag: typ, taxonomieVorschlag: taxonomieVorschlag(k.nummer, typ), angelegt: vorhanden.has(k.nummer) };
      });
  });

  // Übernimmt ein einzelnes SKR03-Konto mit vorgeschlagenem Typ und vorgeschlagener E-Bilanz-Position.
  app.post('/skr03/:nummer', async (req, reply) => {
    const { nummer } = z.object({ nummer: KontoNummerSchema }).parse(req.params);
    const k = SKR03_VOLLSTAENDIG.find((x) => x.nummer === nummer);
    if (!k) throw new NichtGefundenFehler(`SKR03-Konto ${nummer}`);
    if (db.prepare('SELECT 1 FROM konto WHERE nummer = ?').get(nummer)) throw new ValidierungsFehler(`Konto ${nummer} existiert bereits`);
    const typ = kontoTypVorschlag(nummer);
    // KontoEingabeSchema begrenzt Namen auf 100 Zeichen.
    db.prepare('INSERT INTO konto (nummer, name, typ, taxonomie_position, aktiv) VALUES (?, ?, ?, ?, 1)').run(nummer, k.name.slice(0, 100), typ, taxonomieVorschlag(nummer, typ));
    const r = db.prepare('SELECT id, nummer, name, typ, taxonomie_position, aktiv FROM konto WHERE nummer = ?').get(nummer) as { id: number; nummer: string; name: string; typ: Konto['typ']; taxonomie_position: string | null; aktiv: 0 | 1 };
    const konto: Konto = { id: r.id, nummer: r.nummer, name: r.name, typ: r.typ, taxonomiePosition: r.taxonomie_position, aktiv: r.aktiv === 1 };
    return reply.status(201).send(konto);
  });

  const heute = () => datumBerlin(dienste.jetzt());

  app.get('/fristen', async () => fristenUebersicht(db, heute()));

  app.put('/fristen/:jahr/:art', async (req, reply) => {
    const { jahr, art } = z.object({ jahr: JahrSchema, art: z.enum(FRIST_ARTEN) }).parse(req.params);
    const e = FristStatusEingabeSchema.parse(req.body);
    setzeFristStatus(db, jahr, art, e.erledigtAm, e.notiz);
    return reply.status(204).send();
  });

  done();
};
