import { describe, expect, it } from 'vitest';
import { SEITEN, kontextzeile, systemPrompt } from '../src/prompt';

describe('System-Prompt', () => {
  it('enthält die Pflichtregeln', () => {
    for (const begriff of ['Cent', '9990', 'JAHR_GESPERRT', 'ABSCHLUSSBUCHUNG', 'buchung_vorschau', 'AskUserQuestion', 'RC19_EU', '1571', 'Read', 'anhaenge_liste', '[Buchung ', 'System-Hinweis']) {
      expect(systemPrompt('Muster GmbH')).toContain(begriff);
    }
  });
  it('nennt die Firma aus den Stammdaten und kommt ohne sie aus', () => {
    expect(systemPrompt('Muster GmbH')).toMatch(/^Du bist der Buchhaltungsassistent der Muster GmbH, einer GmbH \(Kleinstkapitalgesellschaft/);
    expect(systemPrompt('  ')).toMatch(/^Du bist der Buchhaltungsassistent einer GmbH \(Kleinstkapitalgesellschaft/);
    expect(systemPrompt('Muster GmbH')).not.toMatch(/Ein-Personen|Buchungen je Jahr/);
  });
  it('enthält kein Datum und keine Jahreszahl des laufenden Betriebs (Cache-Stabilität)', () => {
    expect(systemPrompt('Muster GmbH')).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(systemPrompt('Muster GmbH')).not.toContain('Heute');
  });
});

describe('Kontextzeile', () => {
  it('nennt Datum, Jahr, Seite, Auswahl und Anhänge', () => {
    const z = kontextzeile({
      heute: '2026-10-28',
      kontext: { jahr: 2026, seite: '/abschluss', auswahl: { buchungId: 123 } },
      jahrStatus: 'offen',
      anhaenge: [{ id: 4, dateiname: 'rechnung-adobe.pdf', mime: 'application/pdf', groesseBytes: 1, pfad: 'C:/x/4.pdf', belegSha256: null }],
    });
    expect(z).toBe('[Kontext] Heute 2026-10-28. Geschäftsjahr 2026 (offen). Seite: Abschluss. Markiert: Buchung 123. Anhänge: #4 rechnung-adobe.pdf (application/pdf, Pfad C:/x/4.pdf).');
  });
  it('kommt ohne Auswahl und Anhänge aus und kennt unbekannte Routen', () => {
    expect(kontextzeile({ heute: '2026-10-28', kontext: { jahr: 2025, seite: '/irgendwas', auswahl: { konto: '1200' } }, jahrStatus: 'abgeschlossen', anhaenge: [] }))
      .toBe('[Kontext] Heute 2026-10-28. Geschäftsjahr 2025 (abgeschlossen). Seite: /irgendwas. Markiert: Konto 1200.');
    expect(SEITEN['/buchen']).toBe('Buchen');
  });
});
