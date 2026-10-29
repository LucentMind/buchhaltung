import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BuchungEingabeZ, KontoEingabeZ, StammdatenZ } from '../src/werkzeuge/schemas';

describe('Zod-4-Schemas', () => {
  it('akzeptiert eine einfache Buchung und füllt Defaults', () => {
    const e = z.object(BuchungEingabeZ).parse({
      eingabe: { art: 'einfach', datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'RC19_EU' },
    });
    expect(e.eingabe.art).toBe('einfach');
    if (e.eingabe.art === 'einfach') expect(e.eingabe.vorlageId).toBeNull();
  });

  it('lehnt Cent-Beträge mit Nachkommastellen und falsche Kontonummern ab', () => {
    const r = z.object(BuchungEingabeZ).safeParse({
      eingabe: { art: 'einfach', datum: '2026-03-12', text: 'x', richtung: 'ausgabe', bruttoCent: 59.99, finanzkonto: '120', gegenkonto: '4964', steuerschluessel: 'KEIN' },
    });
    expect(r.success).toBe(false);
  });

  it('verlangt bei manuellen Buchungen zwei Zeilen', () => {
    const r = z.object(BuchungEingabeZ).safeParse({ eingabe: { art: 'manuell', datum: '2026-03-12', text: 'x', zeilen: [{ konto: '1200', seite: 'soll', betragCent: 100 }] } });
    expect(r.success).toBe(false);
  });

  it('Konto-Eingabe mit Defaults', () => {
    const k = z.object(KontoEingabeZ).parse({ eingabe: { nummer: '4964', name: 'Software-Abos', typ: 'aufwand' } });
    expect(k.eingabe.aktiv).toBe(true);
    expect(k.eingabe.taxonomiePosition).toBeNull();
  });

  it('Stammdaten sind ein Teil-Update: nur übergebene Felder, keine stillen Vorbelegungen', () => {
    const nur = z.object(StammdatenZ).parse({ eingabe: { finanzamt: 'München' } });
    expect(nur.eingabe).toEqual({ finanzamt: 'München' });
    const soll = z.object(StammdatenZ).parse({ eingabe: { versteuerung: 'soll', bundesland: 'NW' } });
    expect(soll.eingabe).toEqual({ versteuerung: 'soll', bundesland: 'NW' });
    expect(z.object(StammdatenZ).safeParse({ eingabe: { bundesland: 'XX' } }).success).toBe(false);
    expect(z.object(StammdatenZ).safeParse({ eingabe: { versteuerung: 'monatlich' } }).success).toBe(false);
  });
});
