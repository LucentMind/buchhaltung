import { AGENT_HERZSCHLAG_MS, MODELLE } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import type { Dienste } from '../app';
import { leseAgentEinstellungen, schreibeAgentEinstellungen } from '../dienste/agentEinstellungen';
import { ValidierungsFehler } from '../fehler';

const IdParam = z.object({ id: z.coerce.number().int() });
const ModellSchema = z.enum(MODELLE);
const KontextSchema = z.object({
  jahr: z.number().int().min(2000).max(2100),
  seite: z.string().max(100),
  auswahl: z.object({ buchungId: z.number().int().optional(), konto: z.string().regex(/^\d{4}$/).optional() }).optional(),
});
const NachrichtSchema = z.object({ text: z.string().trim().min(1).max(20_000), anhangIds: z.array(z.number().int()).max(20).default([]), kontext: KontextSchema });
const AntwortSchema = z.discriminatedUnion('entscheidung', [
  z.object({ entscheidung: z.literal('freigeben'), eingabe: z.record(z.unknown()).optional() }),
  z.object({ entscheidung: z.literal('ablehnen'), kommentar: z.string().max(1000).optional() }),
  z.object({ entscheidung: z.literal('antworten'), antworten: z.record(z.string()) }),
]);
const PatchSchema = z.object({ titel: z.string().trim().min(1).max(100).optional(), modell: ModellSchema.optional(), budgetUsd: z.number().positive().max(1000).optional() });
const EinstellungenSchema = z.object({ modell: ModellSchema, budgetUsd: z.number().positive().max(1000) });
const AufraeumenSchema = z.object({ aelterAlsTage: z.number().int().min(1).max(3650).default(90) });

export const agentRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { agent, db } = dienste;
  /** Offene SSE-Antworten; beim Herunterfahren werden sie beendet, sonst wartet app.close() auf die nie endenden Verbindungen. */
  const offeneStroeme = new Set<ServerResponse>();
  app.addHook('preClose', async () => {
    for (const raw of offeneStroeme) raw.end();
    offeneStroeme.clear();
  });

  app.get('/agent/status', async () => ({ ...agent.status(), arbeitsordnerBytes: agent.arbeitsordnerGroesse(), unterhaltungen: agent.liste().length }));
  app.get('/agent/einstellungen', async () => leseAgentEinstellungen(db));
  app.put('/agent/einstellungen', async (req) => schreibeAgentEinstellungen(db, EinstellungenSchema.parse(req.body)));
  app.post('/agent/aufraeumen', async (req) => ({ geloescht: agent.anhaengeAufraeumen(AufraeumenSchema.parse(req.body ?? {}).aelterAlsTage) }));

  app.get('/agent/unterhaltungen', async () => agent.liste());
  app.post('/agent/unterhaltungen', async (req, reply) => {
    const { modell } = z.object({ modell: ModellSchema.optional() }).parse(req.body ?? {});
    return reply.status(201).send(agent.anlegen(modell));
  });
  app.get('/agent/unterhaltungen/:id', async (req) => agent.hole(IdParam.parse(req.params).id));
  app.patch('/agent/unterhaltungen/:id', async (req) => agent.aendern(IdParam.parse(req.params).id, PatchSchema.parse(req.body)));
  app.delete('/agent/unterhaltungen/:id', async (req, reply) => {
    agent.loeschen(IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  app.post('/agent/unterhaltungen/:id/nachrichten', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    agent.sende(id, NachrichtSchema.parse(req.body));
    return reply.status(202).send({ ok: true });
  });

  app.post('/agent/unterhaltungen/:id/anhaenge', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const datei = await req.file();
    if (!datei) throw new ValidierungsFehler('Keine Datei übermittelt');
    return reply.status(201).send(agent.anhangSpeichern(id, datei.filename, await datei.toBuffer()));
  });

  app.post('/agent/unterhaltungen/:id/freigaben/:anfrageId', async (req, reply) => {
    const { id, anfrageId } = IdParam.extend({ anfrageId: z.string().min(1).max(100) }).parse(req.params);
    agent.freigabe(id, anfrageId, AntwortSchema.parse(req.body));
    return reply.status(204).send();
  });

  app.post('/agent/unterhaltungen/:id/unterbrechen', async (req, reply) => {
    await agent.unterbrechen(IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  // Server-Sent Events ohne Plugin; die Host- und Origin-Prüfung des onRequest-Hooks in app.ts greift vor diesem Handler.
  app.get('/agent/unterhaltungen/:id/stream', (req, reply) => {
    const { id } = IdParam.parse(req.params);
    agent.hole(id); // 404 vor dem Hijack
    // Last-Event-ID setzt der Browser beim eigenen Reconnect; `?ab=` nutzt der Client, wenn er nach einem
    // endgültigen Abbruch (z. B. Proxy-Fehler beim Serverneustart) eine neue EventSource öffnet.
    const abQuery = (req.query as { ab?: string }).ab;
    const abNr = Number(req.headers['last-event-id'] ?? abQuery ?? 0) || 0;
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    raw.write(': verbunden\n\n');
    offeneStroeme.add(raw);
    const ab = agent.abonniere(id, abNr, (e) => raw.write(`id: ${e.nr}\nevent: ${e.art}\ndata: ${JSON.stringify(e)}\n\n`));
    // Benanntes Ereignis statt Kommentar: der Client sieht es und erkennt so eine tote Verbindung (z. B. hinter dem Vite-Proxy).
    const ping = setInterval(() => raw.write('event: ping\ndata: {}\n\n'), AGENT_HERZSCHLAG_MS);
    const ende = () => {
      ab();
      clearInterval(ping);
      offeneStroeme.delete(raw);
    };
    req.raw.on('close', ende);
    raw.on('close', ende);
    raw.on('error', ende);
  });

  done();
};
