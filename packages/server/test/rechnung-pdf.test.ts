import { describe, expect, it } from 'vitest';
import { mahnungPdf, rechnungPdf } from '../src/export/rechnungPdf';
import { beispielDaten } from './rechnungDaten';
import { entwurf, rechnungsApp } from './rechnungHelfer';

const erstellt = new Date('2026-11-02T10:00:00Z');
const seiten = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page[^s]/g) ?? []).length;

describe('Rechnungs-PDF', () => {
  it('PDF/A-3b mit eingebetteter Roboto und sRGB-OutputIntent', async () => {
    const pdf = await rechnungPdf(beispielDaten(), { erstellt });
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.7')).toBe(true);
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(text).toContain('<pdfaid:conformance>B</pdfaid:conformance>');
    expect(text).toContain('/OutputIntents');
    expect(text).toMatch(/\/FontName \/[A-Z]{6}\+Roboto/);
    expect(text).not.toContain('/BaseFont /Helvetica');
    expect(seiten(pdf)).toBe(1);
  });

  it('viele Positionen brechen auf mehrere Seiten um', async () => {
    const p = beispielDaten().positionen[0]!;
    const pdf = await rechnungPdf(beispielDaten({ positionen: Array.from({ length: 60 }, (_, i) => ({ ...p, pos: i + 1 })) }), { erstellt });
    expect(seiten(pdf)).toBeGreaterThan(1);
  });

  it('Mahnung', async () => {
    const pdf = await mahnungPdf(beispielDaten(), { stufe: 1, datum: '2026-11-20', frist: '2026-11-30', offenCent: 154_700, text: 'sicher haben Sie …' }, { erstellt });
    expect(pdf.toString('latin1').startsWith('%PDF-')).toBe(true);
  });
});

describe('Vorschau-Route', () => {
  it('liefert ein PDF für einen Entwurf', async () => {
    const ctx = await rechnungsApp();
    try {
      const r = await entwurf(ctx.app);
      const res = await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}/vorschau` });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    } finally {
      await ctx.aufraeumen();
    }
  });
});
