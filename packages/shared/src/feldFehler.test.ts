import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { feldFehler } from './feldFehler';
import { RechnungEinstellungSchema } from './rechnung/schemas';
import { StammdatenSchema } from './schemas';

const EINSTELLUNG = { iban: '', bic: '', formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}' };

describe('feldFehler', () => {
  it('liefert bei gültiger Eingabe nichts', () => {
    expect(feldFehler(RechnungEinstellungSchema, EINSTELLUNG)).toEqual({});
  });

  it('ordnet Meldungen dem Feld zu', () => {
    expect(feldFehler(RechnungEinstellungSchema, { ...EINSTELLUNG, email: 'kein-at' })).toEqual({ email: 'E-Mail-Adresse ungültig' });
  });

  it('nennt bei mehreren Verstößen die genauere Meldung des Felds', () => {
    expect(feldFehler(StammdatenSchema, { firma: 'Muster GmbH', plz: '123456' }).plz).toBe('Postleitzahl hat fünf Ziffern');
  });

  it('meldet auch Grenzen ohne eigenen Text auf Deutsch', () => {
    const schema = z.object({ text: z.string().max(3), tage: z.number().int().min(1).max(90), datum: z.string() });
    expect(feldFehler(schema, { text: 'abcd', tage: 0 })).toEqual({ text: 'Höchstens 3 Zeichen', tage: 'Mindestens 1', datum: 'Angabe fehlt' });
    expect(feldFehler(schema, { text: '', tage: 1.5, datum: '' }).tage).toBe('Bitte eine ganze Zahl eingeben');
    expect(feldFehler(schema, { text: '', tage: Number.NaN, datum: '' }).tage).toBe('Bitte eine Zahl eingeben');
  });

  it('schreibt Pfade verschachtelter Felder mit Punkt', () => {
    const schema = z.object({ zeilen: z.array(z.object({ konto: z.string().min(1, 'Konto fehlt') })) });
    expect(feldFehler(schema, { zeilen: [{ konto: '' }] })).toEqual({ 'zeilen.0.konto': 'Konto fehlt' });
  });
});
