import { BankimportProfilEingabeSchema, BankimportUebernehmenSchema, KontoNummerSchema, KontoauszugSaldoEingabeSchema } from '@buchhaltung/shared';
import type { FastifyPluginCallback, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Dienste } from '../app';
import { erkenneCsv, leseKontoauszugSalden, speichereKontoauszugSaldo } from '../dienste/bankimport';
import { ValidierungsFehler } from '../fehler';
import { JahrSchema } from './schemas';

const IdParam = z.object({ id: z.coerce.number().int() });

async function dateiPuffer(req: FastifyRequest): Promise<Buffer> {
  const datei = await req.file();
  if (!datei) throw new ValidierungsFehler('Keine Datei im Feld „datei“');
  return datei.toBuffer();
}

export const bankimportRouten: FastifyPluginCallback<{ dienste: Dienste }> = (app, { dienste }, done) => {
  const { bankimport, db } = dienste;

  app.get('/bankimport/profile', async () => bankimport.profile());
  app.post('/bankimport/profile', async (req, reply) => reply.status(201).send(bankimport.profilErstellen(BankimportProfilEingabeSchema.parse(req.body))));
  app.put('/bankimport/profile/:id', async (req) => bankimport.profilAendern(IdParam.parse(req.params).id, BankimportProfilEingabeSchema.parse(req.body)));
  app.delete('/bankimport/profile/:id', async (req, reply) => {
    bankimport.profilLoeschen(IdParam.parse(req.params).id);
    return reply.status(204).send();
  });

  app.post('/bankimport/erkennen', async (req) => erkenneCsv(await dateiPuffer(req)));

  app.post('/bankimport/vorschau', async (req) => {
    const { profilId } = z.object({ profilId: z.coerce.number().int() }).parse(req.query);
    return bankimport.vorschau(await dateiPuffer(req), profilId);
  });

  // belegeSicher: nach neuen Bankbuchungen passen wartende Belege oft sicher (Hinweis in der Oberfläche).
  app.post('/bankimport/uebernehmen', { config: { sicherungAnlass: 'bankimport' } }, async (req) => {
    const ergebnis = bankimport.uebernehmen(BankimportUebernehmenSchema.parse(req.body));
    // Die Buchungen sind committet: der Hinweis darf die Antwort nicht mehr scheitern lassen.
    let belegeSicher = 0;
    try {
      belegeSicher = dienste.belegeingang.anzahlSicher();
    } catch {
      // Hinweis entfällt
    }
    return { ...ergebnis, belegeSicher };
  });

  app.get('/kontoauszug-saldo', async (req) => {
    const { konto, jahr } = z.object({ konto: KontoNummerSchema.optional(), jahr: JahrSchema.optional() }).parse(req.query);
    return leseKontoauszugSalden(db, konto, jahr);
  });
  app.post('/kontoauszug-saldo', async (req, reply) => reply.status(201).send(speichereKontoauszugSaldo(db, KontoauszugSaldoEingabeSchema.parse(req.body))));

  done();
};
