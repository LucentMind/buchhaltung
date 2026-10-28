import type { Ereignis } from '@buchhaltung/shared';
import { z } from 'zod';

const Eingabe = z.record(z.string(), z.unknown());
const Stufe = z.enum(['normal', 'buchung', 'kritisch']);
const Vorschau = z.object({
  datum: z.string(),
  belegnummer: z.string(),
  text: z.string(),
  zeilen: z.array(z.object({ konto: z.string(), seite: z.enum(['soll', 'haben']), betragCent: z.number().int(), steuerschluessel: z.string().nullable(), erzeugtDurchSteuer: z.boolean(), kontoName: z.string() })),
  sollCent: z.number().int(),
  habenCent: z.number().int(),
}).nullable();
const Frage = z.object({
  question: z.string(),
  header: z.string(),
  options: z.array(z.object({ label: z.string(), description: z.string() })),
  multiSelect: z.boolean(),
});

export const EreignisSchema = z.discriminatedUnion('art', [
  z.object({ art: z.literal('status'), status: z.enum(['bereit', 'denkt', 'werkzeug', 'wartet_auf_freigabe', 'unterbrochen', 'fehler']), text: z.string().optional() }),
  z.object({ art: z.literal('init'), sdkSessionId: z.string(), anmeldequelle: z.enum(['unbekannt', 'claude_login', 'api_key', 'auth_token', 'fehlt']), modell: z.string() }),
  z.object({ art: z.literal('text_delta'), nachrichtId: z.string(), text: z.string() }),
  z.object({ art: z.literal('nachricht'), nachrichtId: z.string(), text: z.string() }),
  z.object({ art: z.literal('werkzeug_start'), toolUseId: z.string(), tool: z.string(), eingabe: Eingabe }),
  z.object({ art: z.literal('werkzeug_ende'), toolUseId: z.string(), ok: z.boolean(), ergebnisKurz: z.string(), dauerMs: z.number() }),
  z.object({ art: z.literal('freigabe_anfrage'), anfrageId: z.string(), toolUseId: z.string(), tool: z.string(), stufe: Stufe, eingabe: Eingabe, vorschau: Vorschau }),
  z.object({ art: z.literal('freigabe_erledigt'), anfrageId: z.string(), ergebnis: z.enum(['freigegeben', 'bearbeitet', 'abgelehnt', 'verfallen', 'beantwortet']), eingabe: Eingabe.optional() }),
  z.object({ art: z.literal('rueckfrage'), anfrageId: z.string(), toolUseId: z.string(), fragen: z.array(Frage) }),
  z.object({ art: z.literal('runde_ende'), kostenUsd: z.number(), kostenGesamtUsd: z.number(), tokens: z.object({ eingabe: z.number(), ausgabe: z.number(), cacheLesen: z.number(), cacheSchreiben: z.number() }), dauerMs: z.number(), subtype: z.string() }),
  z.object({ art: z.literal('fehler'), code: z.string(), text: z.string() }),
]);

/** Wirft bei ungültigen Ereignissen; der Server ruft das vor dem Senden an den Browser auf. */
export function pruefeEreignis(e: unknown): Ereignis {
  return EreignisSchema.parse(e) as Ereignis;
}
