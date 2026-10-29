import { SicherungEinstellungenSchema, WiederherstellungAusfuehrenSchema, WiederherstellungQuelleSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { AppFehler, ValidierungsFehler } from '../fehler';
import type { Datensicherung } from '../sicherung/dienst';

const NameParam = z.object({ name: z.string().max(200) });
const IdParam = z.object({ id: z.string().regex(/^[0-9a-f]{16}$/) });
const UPLOAD_MAX_BYTES = 2 * 1024 ** 3;

export const sicherungRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const s = (): Datensicherung => {
    if (!dienste.sicherung) throw new AppFehler('KEIN_DATENORDNER', 'Kein Datenordner konfiguriert', 500);
    return dienste.sicherung;
  };

  app.get('/sicherung/status', async () => s().status());
  app.put('/sicherung/einstellungen', async (req) => s().zielordnerSetzen(SicherungEinstellungenSchema.parse(req.body).zielordner));
  app.post('/sicherung', async () => s().sichern('manuell'));
  app.get('/sicherung/archive', async () => s().archive());
  app.post('/sicherung/archive/:name/pruefen', async (req) => s().archivPruefen(NameParam.parse(req.params).name));
  app.post('/sicherung/pruefung', async () => s().pruefen());
  app.post('/sicherung/verwaiste-belege', async () => s().verwaisteEntfernen(dienste.belege));

  app.post('/sicherung/wiederherstellung', async (req) => {
    if (req.isMultipart()) {
      const datei = await req.file({ limits: { fileSize: UPLOAD_MAX_BYTES } });
      if (!datei) throw new ValidierungsFehler('Keine Datei übermittelt');
      return s().vorbereitenAusUpload(datei.file, datei.filename, () => datei.file.truncated);
    }
    return s().vorbereitenAusZiel(WiederherstellungQuelleSchema.parse(req.body).archiv);
  });

  app.post('/sicherung/wiederherstellung/:id/ausfuehren', async (req) => {
    const { id } = IdParam.parse(req.params);
    return s().ausfuehren(id, WiederherstellungAusfuehrenSchema.parse(req.body).bestaetigung);
  });

  app.delete('/sicherung/wiederherstellung/:id', async (req, reply) => {
    s().verwerfen(IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  done();
};
