import { KontoNummerSchema, REVISIONS_STATUS_ARTEN } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { createReadStream, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Dienste } from '../app';
import { kontensaldenDateien, pruefeEbilanz } from '../dienste/ebilanz';
import { ausfuellhilfe } from '../dienste/elster';
import { leseStammdaten } from '../dienste/stammdaten';
import { ustvaHilfe } from '../dienste/ustva';
import { csvAusAuswertung } from '../export/csv';
import { pdfAusAuswertung } from '../export/pdf';
import { AUSWERTUNGS_ARTEN, auswertung, elsterAuswertung, ustvaAuswertung } from '../export/tabellen';
import { DateiExport, exportOrdner } from '../export/uebertragung';
import { ValidierungsFehler } from '../fehler';
import { JahrSchema } from './schemas';
import { UstvaParams } from './ustva';

const AuswertungParams = z.object({ art: z.enum(AUSWERTUNGS_ARTEN), format: z.enum(['csv', 'pdf']) });
const AuswertungQuery = z.object({ jahr: JahrSchema, konto: KontoNummerSchema.optional() });
const JahrParam = z.object({ jahr: JahrSchema });
const ElsterParams = z.object({ art: z.enum(['ust', 'kst', 'gewst']), jahr: JahrSchema });
const EbilanzBody = z.object({ revisionStatus: z.enum(REVISIONS_STATUS_ARTEN).default('E') });

const TYPEN: Record<string, string> = {
  xbrl: 'application/xml',
  xml: 'application/xml',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
  md: 'text/markdown; charset=utf-8',
};

export const exporteRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const jetzt = () => new Date(dienste.jetzt());
  const uebertragung = new DateiExport(dienste, jetzt);

  app.get('/exporte/auswertung/:art/:format', async (req, reply) => {
    const { art, format } = AuswertungParams.parse(req.params);
    const { jahr, konto } = AuswertungQuery.parse(req.query);
    const a = auswertung(dienste, art, jahr, konto);
    if (format === 'csv') {
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${a.dateiname}.csv"`);
      return reply.send(csvAusAuswertung(a));
    }
    const pdf = await pdfAusAuswertung(a, leseStammdaten(dienste.db).firma, jetzt());
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `attachment; filename="${a.dateiname}.pdf"`);
    return reply.send(pdf);
  });

  app.get('/elster/:art/:jahr', async (req) => {
    const { art, jahr } = ElsterParams.parse(req.params);
    return ausfuellhilfe(dienste, art, jahr);
  });

  app.get('/exporte/elster/:art/:jahr', async (req, reply) => {
    const { art, jahr } = ElsterParams.parse(req.params);
    const a = elsterAuswertung(ausfuellhilfe(dienste, art, jahr));
    const pdf = await pdfAusAuswertung(a, leseStammdaten(dienste.db).firma, jetzt());
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `attachment; filename="${a.dateiname}.pdf"`);
    return reply.send(pdf);
  });

  app.get('/exporte/ustva/:jahr/:zeitraum', async (req, reply) => {
    const { jahr, zeitraum } = UstvaParams.parse(req.params);
    dienste.jahre.holeOderFehler(jahr);
    const a = ustvaAuswertung(ustvaHilfe(dienste.db, jahr, zeitraum));
    const pdf = await pdfAusAuswertung(a, leseStammdaten(dienste.db).firma, jetzt());
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `attachment; filename="${a.dateiname}.pdf"`);
    return reply.send(pdf);
  });

  app.post('/exporte/elster/:art/:jahr', async (req) => {
    const { art, jahr } = ElsterParams.parse(req.params);
    return uebertragung.steuererklaerung(art, jahr);
  });

  app.get('/exporte/ebilanz/:jahr', async (req) => pruefeEbilanz(dienste.db, dienste.jahre, JahrParam.parse(req.params).jahr));

  app.post('/exporte/ebilanz/:jahr', async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    const { revisionStatus } = EbilanzBody.parse(req.body ?? {});
    const pruefung = pruefeEbilanz(dienste.db, dienste.jahre, jahr);
    const ergebnis = await uebertragung.ebilanz(jahr, revisionStatus);
    return { ...ergebnis, pruefung };
  });

  app.post('/exporte/kontensalden/:jahr', async (req) => {
    const { jahr } = JahrParam.parse(req.params);
    dienste.jahre.holeOderFehler(jahr);
    const { xlsx, csv } = kontensaldenDateien(dienste.db, jahr);
    const ordner = exportOrdner(dienste);
    const namen = [`ebilanz-kontensalden-${jahr}.xlsx`, `ebilanz-kontensalden-${jahr}.csv`] as const;
    writeFileSync(join(ordner, namen[0]), xlsx);
    writeFileSync(join(ordner, namen[1]), csv);
    return { dateien: namen };
  });

  app.get('/exporte', async () => {
    if (!dienste.datenOrdner) return [];
    const ordner = exportOrdner(dienste);
    return readdirSync(ordner)
      .map((name) => ({ name, st: statSync(join(ordner, name)) }))
      .filter((d) => d.st.isFile())
      .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)
      .map((d) => ({ name: d.name, groesseBytes: d.st.size, geaendertAm: d.st.mtime.toISOString() }));
  });

  app.get('/exporte/dateien/:name', async (req, reply) => {
    const { name } = z.object({ name: z.string() }).parse(req.params);
    // Nur einfache Dateinamen im Exportordner; kein Pfadtrenner, keine Punktfolgen.
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) throw new ValidierungsFehler('Ungültiger Dateiname');
    const pfad = join(exportOrdner(dienste), name);
    try {
      if (!statSync(pfad).isFile()) throw new Error('keine Datei');
    } catch {
      return reply.status(404).send({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: `Datei ${name} nicht gefunden` } });
    }
    reply.header('content-type', TYPEN[name.split('.').pop() ?? ''] ?? 'application/octet-stream');
    reply.header('content-disposition', `attachment; filename="${name}"`);
    return reply.send(createReadStream(pfad));
  });

  done();
};
