import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { BuchhaltungsPort } from '../port';
import { ausfuehren } from './ergebnis';

const NUR_LESEN = { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } } as const;
const SCHREIBT = { annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } } as const;

/** Projekte lesen und auswerten; Buchungen Projekten zuordnen (ändert keine Buchung, nur die Projektrechnung). */
export function projektTools(port: BuchhaltungsPort) {
  return [
    tool('projekte_liste', 'Projekte mit Kürzel, Status und Startdatum.', {}, async () => ausfuehren('projekte_liste', () => port.projekte()), NUR_LESEN),
    tool(
      'projektauswertung',
      'Projekt-GuV: Umsatz, direkte Kosten, Deckungsbeitrag, umgelegte Gemeinkosten (nach Umsatzanteil je Jahr) und Ergebnis je Projekt. Mit projektId die Detailauswertung (Monate, Kategorien, Anlagen). Beträge in Cent, Ertrag positiv.',
      { jahr: z.number().int(), modus: z.enum(['jahr', 'kumuliert']).default('jahr'), projektId: z.number().int().optional() },
      async ({ jahr, modus = 'jahr', projektId }) => ausfuehren('projektauswertung', () => port.projektauswertung(jahr, modus, projektId)),
      NUR_LESEN,
    ),
    tool(
      'projekt_zuordnen',
      'Ordnet Buchungen einem Projekt zu (projektId null = allgemein). Nur Buchungen mit Ertrags- oder Aufwandskonto; andere werden übersprungen und gezählt. Storno und Original gehen zusammen. Geht auch in abgeschlossenen Jahren.',
      { buchungIds: z.array(z.number().int()).min(1).max(5000), projektId: z.number().int().nullable() },
      async ({ buchungIds, projektId }) => ausfuehren('projekt_zuordnen', () => port.projektZuordnen(buchungIds, projektId)),
      SCHREIBT,
    ),
  ];
}
