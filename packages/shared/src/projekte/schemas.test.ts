import { describe, expect, it } from 'vitest';
import { KundeEingabeSchema, RechnungEntwurfSchema } from '../rechnung/schemas';
import { BankimportZeileEingabeSchema, BuchungEingabeSchema, VorlageEingabeSchema } from '../schemas';
import { KontoKategorieSchema, ProjektEingabeSchema, SammelZuordnungSchema } from './schemas';

describe('ProjektEingabeSchema', () => {
  it('setzt Standardwerte', () => {
    expect(ProjektEingabeSchema.parse({ name: 'Alpha', kuerzel: 'AL', startDatum: '2025-08-01' })).toEqual({
      name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv', startDatum: '2025-08-01', endeDatum: null,
    });
  });
  it('prüft Kürzel, Ton und Ende nach Start', () => {
    expect(ProjektEingabeSchema.safeParse({ name: 'A', kuerzel: 'SIEBENZ', startDatum: '2025-01-01' }).success).toBe(false);
    expect(ProjektEingabeSchema.safeParse({ name: 'A', kuerzel: 'A', ton: 5, startDatum: '2025-01-01' }).success).toBe(false);
    const r = ProjektEingabeSchema.safeParse({ name: 'A', kuerzel: 'A', startDatum: '2025-02-01', endeDatum: '2025-01-31' });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]!.path).toEqual(['endeDatum']);
  });
});

describe('Projektfelder an bestehenden Schemas', () => {
  it('Buchung: projektId optional, null erlaubt', () => {
    const basis = { art: 'einfach', datum: '2026-01-05', text: 'x', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' } as const;
    expect(BuchungEingabeSchema.parse(basis)).not.toHaveProperty('projektId');
    expect(BuchungEingabeSchema.parse({ ...basis, projektId: null }).projektId).toBeNull();
    expect(BuchungEingabeSchema.parse({ ...basis, projektId: 3 }).projektId).toBe(3);
  });
  it('Vorlage, Kunde, Bank-Import-Zeile, Rechnungsentwurf', () => {
    expect(VorlageEingabeSchema.parse({ name: 'V', gegenkonto: '4970', richtung: 'ausgabe' }).projektId).toBeNull();
    expect(KundeEingabeSchema.parse({ typ: 'unternehmen', name: 'K' }).standardProjektId).toBeNull();
    expect(BankimportZeileEingabeSchema.parse({ datum: '2026-01-01', betragCent: -1, text: 't', aktion: 'buchen', projektId: 2 }).projektId).toBe(2);
    const e = RechnungEntwurfSchema.parse({ kundeId: 1, rechnungsdatum: '2026-01-01', leistungVon: '2026-01-01', preisart: 'netto', positionen: [] });
    expect(e.projektId).toBeUndefined();
  });
  it('Sammelzuordnung und Kontokategorie', () => {
    expect(SammelZuordnungSchema.safeParse({ buchungIds: [], projektId: 1 }).success).toBe(false);
    expect(KontoKategorieSchema.parse({ kategorie: null }).kategorie).toBeNull();
    expect(KontoKategorieSchema.safeParse({ kategorie: 'miete' }).success).toBe(false);
  });
});
