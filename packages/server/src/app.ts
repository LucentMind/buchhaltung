import { liesBeleg } from '@buchhaltung/agent';
import { deutscheZodMeldungen, type SicherungAnlass } from '@buchhaltung/shared';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z, ZodError } from 'zod';
import { AgentSpeicher } from './agent/speicher';
import { echteLaufzeit, type LaufzeitFabrik } from './agent/laufzeit';
import { Unterhaltungen } from './agent/unterhaltungen';
import type { Db } from './db/connect';
import { DB_DATEI } from './db/datei';
import { Abschluss } from './dienste/abschluss';
import { Anlagen } from './dienste/anlagen';
import { Bankimport } from './dienste/bankimport';
import { Belege } from './dienste/belege';
import { Belegeingang, type BelegLeser } from './dienste/belegeingang';
import { Eingangsordner } from './dienste/belegeingangOrdner';
import { Buchungen } from './dienste/buchungen';
import { Geschaeftsjahre } from './dienste/geschaeftsjahre';
import { Rechnungen } from './dienste/rechnung/rechnungen';
import { Zahlungen } from './dienste/rechnung/zahlungen';
import { AppFehler } from './fehler';
import { Datensicherung } from './sicherung/dienst';
import { abschlussRouten } from './routen/abschluss';
import { agentRouten } from './routen/agent';
import { stammdatenRouten } from './routen/stammdaten';
import { anlagenRouten } from './routen/anlagen';
import { bankimportRouten } from './routen/bankimport';
import { belegeRouten } from './routen/belege';
import { belegeingangRouten } from './routen/belegeingang';
import { buchungenRouten } from './routen/buchungen';
import { exporteRouten } from './routen/exporte';
import { geschaeftsjahreRouten } from './routen/geschaeftsjahre';
import { kontenRouten } from './routen/konten';
import { migrationRouten } from './routen/migration';
import { rechnungenRouten } from './routen/rechnungen';
import { sicherungRouten } from './routen/sicherung';
import { sonstigeRouten } from './routen/sonstiges';
import { ustvaRouten } from './routen/ustva';
import { vorlagenRouten } from './routen/vorlagen';
import { projekteRouten } from './routen/projekte';
import { datumBerlin } from './zeit';

export interface Dienste {
  db: Db;
  jahre: Geschaeftsjahre;
  buchungen: Buchungen;
  anlagen: Anlagen;
  bankimport: Bankimport;
  abschluss: Abschluss;
  belege: Belege;
  rechnungen: Rechnungen;
  zahlungen: Zahlungen;
  agent: Unterhaltungen;
  belegeingang: Belegeingang;
  /** Datensicherung; null ohne Datenordner (nur in Tests). */
  sicherung: Datensicherung | null;
  datenOrdner: string | null;
  /** Uhr der Anwendung (ms seit Epoche); in Tests fest. */
  jetzt: () => number;
}

export interface AppOptionen {
  db: Db;
  /** Pfad zum gebauten Web-Paket (packages/web/dist); ohne Angabe nur API. */
  webDist?: string;
  /** Datenordner für Exporte wie den Importbericht. */
  datenOrdner?: string;
  /** Pfad der DB-Datei; ohne ist Wiederherstellen gesperrt (In-Memory-DB in Tests). */
  dbPfad?: string;
  /** Port des Servers; bestimmt zusammen mit webPort die erlaubten Origins (Standard 3737). */
  port?: number;
  /** Port des Vite-Dev-Servers (Standard 5173). */
  webPort?: number;
  logger?: boolean;
  jetzt?: () => number;
  /** Nur für Tests: Ersatz für die SDK-Sitzung. */
  laufzeitFabrik?: LaufzeitFabrik;
  /** Nur für Tests: Ersatz für liesBeleg (Claude). */
  belegLeser?: BelegLeser;
  /** data/eingang/ überwachen (nur im echten Start, nicht in Tests). */
  eingangUeberwachen?: boolean;
}

// Prüfungen ohne eigenen Text melden ihre Grenzen auf Deutsch; gilt für den ganzen Serverprozess.
z.setErrorMap(deutscheZodMeldungen);

export function buildApp(opt: AppOptionen): FastifyInstance {
  const app = Fastify({ logger: opt.logger ?? false });
  const jahre = new Geschaeftsjahre(opt.db, opt.jetzt);
  const buchungen = new Buchungen(opt.db, jahre);
  const anlagen = new Anlagen(opt.db, jahre);
  const belege = new Belege(opt.db, jahre, opt.datenOrdner ?? null);
  const zahlungen = new Zahlungen(opt.db, buchungen, () => datumBerlin((opt.jetzt ?? Date.now)()));
  const teilDienste: Omit<Dienste, 'agent' | 'sicherung' | 'belegeingang'> = {
    db: opt.db,
    jahre,
    buchungen,
    anlagen,
    bankimport: new Bankimport(opt.db, buchungen, zahlungen),
    abschluss: new Abschluss(opt.db, jahre, buchungen, anlagen),
    belege,
    rechnungen: new Rechnungen({ db: opt.db, jahre, buchungen, belege, heute: () => datumBerlin((opt.jetzt ?? Date.now)()), jetzt: opt.jetzt ?? Date.now }),
    zahlungen,
    datenOrdner: opt.datenOrdner ?? null,
    jetzt: opt.jetzt ?? Date.now,
  };
  // Die Unterhaltungen brauchen die Dienste (Port des Assistenten), die Dienste die Unterhaltungen: erst danach verbinden.
  const dienste = teilDienste as Dienste;
  const agent = new Unterhaltungen(opt.db, dienste, new AgentSpeicher(opt.db), opt.laufzeitFabrik ?? echteLaufzeit, join(opt.datenOrdner ?? process.cwd(), 'agent', 'arbeitsordner'));
  dienste.agent = agent;
  dienste.sicherung = opt.datenOrdner
    ? new Datensicherung({ db: opt.db, datenOrdner: opt.datenOrdner, dbPfad: opt.dbPfad ?? null, dbDatei: opt.dbPfad ? basename(opt.dbPfad) : DB_DATEI, jetzt: dienste.jetzt, beendeAssistent: () => { agent.beendeAlle(); dienste.belegeingang?.anhalten(); }, nachEinspielen: () => { jahre.alleEntsperrungenAufheben(); dienste.belegeingang?.beimStart(); } })
    : null;
  const belegeingang = new Belegeingang({
    db: opt.db, belege: dienste.belege, buchungen, jahre, bankimport: dienste.bankimport, leser: opt.belegLeser ?? liesBeleg, jetzt: dienste.jetzt,
    agentAnmeldungFehlt: () => agent.status().anmeldequelle === 'fehlt',
    nachAenderung: () => dienste.sicherung?.aenderungMerken(),
  });
  belegeingang.beimStart();
  dienste.belegeingang = belegeingang;
  if (opt.eingangUeberwachen && opt.datenOrdner) {
    const stoppen = new Eingangsordner(join(opt.datenOrdner, 'eingang'), belegeingang, dienste.jetzt, () => dienste.sicherung?.wartung ?? false, () => dienste.sicherung?.aenderungMerken()).starte();
    app.addHook('onClose', async () => stoppen());
  }
  app.decorate('dienste', dienste);
  app.addHook('onClose', async () => {
    agent.beendeAlle();
    dienste.sicherung?.schliessen();
  });

  // Schutz vor fremden Webseiten (DNS-Rebinding, Cross-Site-Anfragen an den lokalen Server).
  const port = opt.port ?? 3737;
  const webPort = opt.webPort ?? 5173;
  const ERLAUBTE_ORIGINS = new Set([port, webPort].flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`]));
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? '').toLowerCase();
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
      return reply.status(403).send({ fehler: { code: 'HOST', nachricht: 'Zugriff nur lokal' } });
    }
    const lesend = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    const origin = req.headers.origin;
    const fremdeHerkunft = !lesend && origin !== undefined && !ERLAUBTE_ORIGINS.has(origin);
    if (fremdeHerkunft || req.headers['sec-fetch-site'] === 'cross-site') {
      return reply.status(403).send({ fehler: { code: 'ORIGIN', nachricht: 'Cross-Site-Anfrage abgelehnt' } });
    }
    return undefined;
  });

  // Während einer Wiederherstellung nimmt der Server nur Statusabfragen an.
  app.addHook('onRequest', async (req, reply) => {
    if (!dienste.sicherung?.wartung || !req.url.startsWith('/api/')) return undefined;
    if (req.method === 'GET' && req.url.startsWith('/api/sicherung/status')) return undefined;
    return reply.status(503).send({ fehler: { code: 'WARTUNG', nachricht: 'Wiederherstellung läuft, bitte kurz warten' } });
  });

  // Erfolgreiche schreibende Anfragen merken; Routen mit config.sicherungAnlass stoßen danach eine Sicherung an.
  app.addHook('onResponse', async (req, reply) => {
    const s = dienste.sicherung;
    if (!s || reply.statusCode >= 400 || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/sicherung')) return;
    s.aenderungMerken();
    const anlass = req.routeOptions.config.sicherungAnlass;
    if (anlass) s.anstossen(anlass);
  });

  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim() === '') return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch (e) {
      const fehler = e as Error & { statusCode?: number };
      fehler.statusCode = 400;
      done(fehler, undefined);
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ fehler: { code: 'VALIDIERUNG', nachricht: 'Eingabe ungültig', details: err.flatten() } });
    }
    if (err instanceof AppFehler) {
      return reply.status(err.status).send({ fehler: { code: err.code, nachricht: err.message, details: err.details } });
    }
    if (typeof (err as { statusCode?: number }).statusCode === 'number' && (err as { statusCode: number }).statusCode < 500) {
      return reply.status((err as { statusCode: number }).statusCode).send({ fehler: { code: 'ANFRAGE', nachricht: (err as Error).message } });
    }
    req.log.error(err);
    return reply.status(500).send({ fehler: { code: 'INTERN', nachricht: 'Interner Fehler' } });
  });

  app.register(fastifyMultipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

  app.register(geschaeftsjahreRouten, { prefix: '/api', dienste });
  app.register(buchungenRouten, { prefix: '/api', dienste });
  app.register(kontenRouten, { prefix: '/api', dienste });
  app.register(sonstigeRouten, { prefix: '/api', dienste });
  app.register(migrationRouten, { prefix: '/api', dienste, datenOrdner: opt.datenOrdner });
  app.register(anlagenRouten, { prefix: '/api', dienste });
  app.register(vorlagenRouten, { prefix: '/api', dienste });
  app.register(projekteRouten, { prefix: '/api', dienste });
  app.register(bankimportRouten, { prefix: '/api', dienste });
  app.register(abschlussRouten, { prefix: '/api', dienste });
  app.register(stammdatenRouten, { prefix: '/api', dienste });
  app.register(belegeRouten, { prefix: '/api', dienste });
  app.register(belegeingangRouten, { prefix: '/api', dienste });
  app.register(exporteRouten, { prefix: '/api', dienste });
  app.register(ustvaRouten, { prefix: '/api', dienste });
  app.register(rechnungenRouten, { prefix: '/api', dienste });
  app.register(agentRouten, { prefix: '/api', dienste });
  app.register(sicherungRouten, { prefix: '/api', dienste });

  if (opt.webDist && existsSync(opt.webDist)) {
    app.register(fastifyStatic, { root: opt.webDist, wildcard: false });
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/api?')) {
      return reply.status(404).send({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: `Route ${req.method} ${req.url} nicht gefunden` } });
    }
    if (opt.webDist && existsSync(opt.webDist) && (req.method === 'GET' || req.method === 'HEAD')) {
      return reply.sendFile('index.html');
    }
    if (opt.webDist && existsSync(opt.webDist)) {
      return reply.status(404).send({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: `Route ${req.method} ${req.url} nicht gefunden` } });
    }
    return reply.status(404).send({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: 'Oberfläche nicht gebaut; pnpm build ausführen' } });
  });

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    dienste: Dienste;
  }
  interface FastifyContextConfig {
    /** Nach erfolgreicher Antwort eine Sicherung ins Ziel anstoßen (wenn seit der letzten etwas geändert wurde). */
    sicherungAnlass?: SicherungAnlass;
  }
}
