import type { BelegEingang } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { aufnahmeMeldung, centAlsEingabe, erkanntText, passt, statusText } from './belegeingangHelfer';

const e = (x: Partial<BelegEingang>): BelegEingang => ({
  id: 1, sha256: 'a'.repeat(64), dateiname: 'a.pdf', mime: 'application/pdf', groesseBytes: 1, quelle: 'ablage', status: 'erkannt', hinweis: null, datum: '2025-03-03', betragCent: 11_900, steuerCent: null,
  aussteller: null, rechnungsnummer: null, erkanntDurch: 'text', kostenUsd: 0, erstelltAm: '2026-10-29T10:00:00.000Z', stufe: 'sicher', kandidaten: [], moeglichDoppeltMit: null, ...x,
});

describe('belegeingangHelfer', () => {
  it('filtert nach Stufe', () => {
    expect(passt(e({ stufe: 'mehrdeutig' }), 'unsicher')).toBe(true);
    expect(passt(e({ stufe: 'moeglich' }), 'unsicher')).toBe(true);
    expect(passt(e({ stufe: null }), 'nicht_erkannt')).toBe(true);
    expect(passt(e({ stufe: 'sicher' }), 'kein_treffer')).toBe(false);
  });
  it('Texte für Status, Herkunft und Aufnahme', () => {
    expect(statusText(e({ status: 'wird_gelesen' }))).toBe('wird gelesen …');
    expect(statusText(e({ status: 'nicht_erkannt', hinweis: 'Deckel erreicht' }))).toBe('Deckel erreicht');
    expect(erkanntText(e({ erkanntDurch: 'claude', kostenUsd: 0.034 }))).toBe('Claude · 0,03 $');
    expect(aufnahmeMeldung('b.pdf', { art: 'duplikat', ort: 'buchung', buchungId: 4, belegnummer: '2025-03-004' })).toBe('b.pdf: hängt schon an Buchung 2025-03-004');
    expect(centAlsEingabe(11_900)).toBe('119,00');
  });
});
