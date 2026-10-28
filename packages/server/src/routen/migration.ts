import type { FastifyPluginCallback } from 'fastify';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Dienste } from '../app';
import { ValidierungsFehler } from '../fehler';
import { anpassungsvorschlag, bucheAnpassung } from '../migration/anpassung';
import { betroffeneJahre, ergebnisUebernehmen } from '../migration/ergebnisuebernahme';
import { leseArchiv } from '../migration/excel';
import { berichtAlsMarkdown, importiereArchiv } from '../migration/import';

export const migrationRouten: FastifyPluginCallback<{ dienste: Dienste; datenOrdner?: string }> = (app, { dienste, datenOrdner }, done) => {
  app.post('/migration/excel', async (req) => {
    const { ersetzen } = z.object({ ersetzen: z.enum(['0', '1']).default('0') }).parse(req.query);
    const datei = await req.file();
    if (!datei) throw new ValidierungsFehler('Keine Datei im Feld „datei“');
    const puffer = await datei.toBuffer();
    const bericht = importiereArchiv(dienste.db, leseArchiv(puffer), { ersetzen: ersetzen === '1', jahre: dienste.jahre });
    // Der Neuimport leert alle Buchungen (samt Belegverknüpfungen); die Dateien bleiben sonst liegen.
    dienste.belege.verwaisteLoeschen();
    if (datenOrdner) {
      const ordner = join(datenOrdner, 'exports');
      mkdirSync(ordner, { recursive: true });
      writeFileSync(join(ordner, 'import-bericht.md'), berichtAlsMarkdown(bericht), 'utf8');
    }
    return bericht;
  });

  app.get('/migration/anpassungsvorschlag', async () => anpassungsvorschlag(dienste.db));

  app.post('/migration/anpassung', async (_req, reply) => reply.status(201).send(bucheAnpassung(dienste.db, dienste.buchungen)));

  app.get('/migration/ergebnisuebernahme', async () => betroffeneJahre(dienste.db));

  app.post('/migration/ergebnisuebernahme', async (_req, reply) => {
    const buchungen = ergebnisUebernehmen(dienste.db, dienste.abschluss);
    dienste.belege.verwaisteLoeschen();
    return reply.status(201).send(buchungen);
  });

  done();
};
