import type { FastifyPluginCallback } from 'fastify';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import type { Dienste } from '../app';
import { ValidierungsFehler } from '../fehler';

const IdParam = z.object({ id: z.coerce.number().int() });
const ShaParam = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) });

export const belegeRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { belege } = dienste;

  app.post('/buchungen/:id/belege', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const datei = await req.file();
    if (!datei) throw new ValidierungsFehler('Keine Datei übermittelt');
    const daten = await datei.toBuffer();
    return reply.status(201).send(belege.anhaengen(id, datei.filename, daten));
  });

  app.delete('/buchungen/:id/belege/:sha256', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { sha256 } = ShaParam.parse(req.params);
    return belege.entfernen(id, sha256);
  });

  app.get('/belege/:sha256', async (req, reply) => {
    const { sha256 } = ShaParam.parse(req.params);
    const d = belege.datei(sha256);
    reply.header('content-type', d.mime);
    // XML könnte im Browser als XHTML Skripte ausführen: nur als Download und in einer Sandbox.
    // PDFs nicht sandboxen – Chrome zeigt sie unter CSP sandbox nicht an.
    const xml = d.mime === 'application/xml';
    reply.header('content-disposition', `${xml ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(d.dateiname)}`);
    reply.header('x-content-type-options', 'nosniff');
    if (xml) reply.header('content-security-policy', 'sandbox');
    return reply.send(createReadStream(d.pfad));
  });

  done();
};
