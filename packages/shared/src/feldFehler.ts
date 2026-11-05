import { z } from 'zod';

/** Deutsche Meldungen für Prüfungen ohne eigenen Text; eigene Texte der Schemas haben Vorrang. */
export const deutscheZodMeldungen: z.ZodErrorMap = (issue) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      if (issue.received === 'undefined' || issue.received === 'null') return { message: 'Angabe fehlt' };
      if (issue.expected === 'integer') return { message: 'Bitte eine ganze Zahl eingeben' };
      if (issue.expected === 'number') return { message: 'Bitte eine Zahl eingeben' };
      return { message: 'Eingabe ungültig' };
    case z.ZodIssueCode.too_small: {
      const grenze = Number(issue.minimum);
      if (issue.type === 'string') return { message: grenze === 1 ? 'Angabe fehlt' : `Mindestens ${grenze} Zeichen` };
      if (issue.type === 'number') return { message: issue.inclusive ? `Mindestens ${grenze}` : `Muss größer als ${grenze} sein` };
      return { message: 'Zu wenige Angaben' };
    }
    case z.ZodIssueCode.too_big: {
      const grenze = Number(issue.maximum);
      if (issue.type === 'string') return { message: `Höchstens ${grenze} Zeichen` };
      if (issue.type === 'number') return { message: issue.inclusive ? `Höchstens ${grenze}` : `Muss kleiner als ${grenze} sein` };
      return { message: 'Zu viele Angaben' };
    }
    case z.ZodIssueCode.invalid_enum_value:
    case z.ZodIssueCode.invalid_literal:
    case z.ZodIssueCode.invalid_union:
    case z.ZodIssueCode.invalid_union_discriminator:
      return { message: 'Bitte einen gültigen Wert wählen' };
    default:
      return { message: 'Eingabe ungültig' };
  }
};

/** Prüft eine Eingabe und liefert je Feld (Pfad mit Punkt) eine Meldung; bei gültiger Eingabe ein leeres Objekt. */
export function feldFehler(schema: z.ZodTypeAny, wert: unknown): Record<string, string> {
  const ergebnis = schema.safeParse(wert, { errorMap: deutscheZodMeldungen });
  if (ergebnis.success) return {};
  const fehler: Record<string, string> = {};
  // Spätere Prüfungen eines Felds sind genauer (erst Länge, dann Format), deshalb gewinnt die letzte.
  for (const issue of ergebnis.error.issues) fehler[issue.path.join('.')] = issue.message;
  return fehler;
}
