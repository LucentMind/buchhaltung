import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { pdfAusAuswertung, winAnsiText } from '../src/export/pdf';
import { testDb } from './helfer';

let app: FastifyInstance;
beforeEach(async () => {
  app = buildApp({ db: testDb() });
  await app.ready();
  await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum: '2025-02-01', text: 'Gebühr für Überweisung (Umlaute: äöüß €)', richtung: 'ausgabe', bruttoCent: 3_490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' } });
});
afterEach(async () => {
  await app.close();
});

const seiten = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('PDF-Export', () => {
  it('erzeugt ein PDF mit Seiten aus dem Tabellenmodell', async () => {
    const pdf = await pdfAusAuswertung(
      { titel: 'Test', jahr: 2025, dateiname: 'test', querformat: false, tabellen: [{ titel: 'T', spalten: [{ titel: 'Text', art: 'text' }, { titel: 'Betrag', art: 'betrag' }], zeilen: Array.from({ length: 120 }, (_, i) => ({ zellen: [`Zeile ${i} äöü`, i * 100] })), hinweis: 'Hinweis' }] },
      'Muster GmbH',
      new Date(Date.UTC(2026, 0, 15)),
    );
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(seiten(pdf)).toBeGreaterThanOrEqual(2);
  });

  it('liefert jede Auswertung als PDF-Download', async () => {
    for (const [art, extra] of [['journal', ''], ['kontenblatt', '&konto=1200'], ['saldenliste', ''], ['bilanz', ''], ['guv', ''], ['anlagenspiegel', ''], ['protokoll', '']] as const) {
      const res = await app.inject({ method: 'GET', url: `/api/exporte/auswertung/${art}/pdf?jahr=2025${extra}` });
      expect(res.statusCode, art).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toMatch(new RegExp(`^attachment; filename="${art}-2025`));
      expect(res.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    }
  });

  it('erzeugt auch mit Zeichen außerhalb von WinAnsi ein PDF', async () => {
    const pdf = await pdfAusAuswertung(
      { titel: 'Test − ≠ → Ω', jahr: 2025, dateiname: 'test', querformat: false, tabellen: [{ titel: 'T ✓', spalten: [{ titel: 'Text Σ', art: 'text' }], zeilen: [{ zellen: ['a − b ≠ c → d 😀'] }], hinweis: 'x ≠ y' }] },
      'Muster GmbH',
      new Date(Date.UTC(2026, 0, 15)),
    );
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('setzt bei leerer Firma „Buchhaltung“ als Autor ein', async () => {
    const pdf = await pdfAusAuswertung({ titel: 'Test', jahr: 2025, dateiname: 'test', querformat: false, tabellen: [] }, '', new Date(Date.UTC(2026, 0, 15)));
    const text = pdf.toString('latin1');
    const verweis = /\/Author (\d+) 0 R/.exec(text);
    expect(verweis).not.toBeNull();
    expect(text).toContain(`\n${verweis![1]} 0 obj\n(Buchhaltung)\n`);
  });
});

describe('winAnsiText', () => {
  it('ersetzt Minuszeichen, Ungleich und Pfeil', () => {
    expect(winAnsiText('a \u2212 b \u2260 c \u2192 d')).toBe('a - b <> c -> d');
  });

  it('behält Latin-1, typografische Anführungszeichen und WinAnsi-Zusatzzeichen', () => {
    const erlaubt = 'Äöüß é ÿ ½ · × \u00a0 „Zitat“ ‚x‘ ’ € … – — • ™ Š š Ž ž Œ œ Ÿ ƒ † ‡ ˆ ‰ ‹ › ˜\n\t';
    expect(winAnsiText(erlaubt)).toBe(erlaubt);
  });

  it('ersetzt alles Übrige durch ein Fragezeichen, ein Zeichen pro Codepunkt', () => {
    expect(winAnsiText('Ω Σ ✓ \u0100 😀')).toBe('? ? ? ? ?');
    expect(winAnsiText('\u0080\u0001')).toBe('??');
  });
});
