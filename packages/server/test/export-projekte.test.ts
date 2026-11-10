import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projektApp, szenario } from './projektHelfer';

let app: FastifyInstance;
beforeEach(async () => { ({ app } = await projektApp()); });
afterEach(async () => app.close());

const ohneBom = (text: string) => text.replace(/^﻿/, '');

describe('Projekt-Export', () => {
  it('CSV Projekt-GuV mit BOM, Firmenzeilen und Jahresergebnis', async () => {
    await szenario(app);
    const res = await app.inject({ method: 'GET', url: '/api/exporte/projekte/csv?jahr=2026&teil=guv' });
    expect(res.statusCode).toBe(200);
    expect(res.body.startsWith('﻿')).toBe(true);
    expect(res.headers['content-disposition']).toContain('projekte-2026-guv.csv');
    const zeilen = ohneBom(res.body).trim().split('\r\n');
    expect(zeilen[0]).toBe('Projekt;Umsatz;Direkte Kosten;Deckungsbeitrag;Schlüssel;Gemeinkosten;Ergebnis;Marge');
    expect(zeilen[1]).toBe('AL Alpha;100,00;10,00;90,00;25,0 %;12,50;77,50;77,5 %');
    expect(zeilen).toContain('Ertragsteuern;;;;;;-5,00;');
    expect(zeilen.at(-1)).toBe('Jahresergebnis laut GuV;;;;;;335,00;');
  });

  it('CSV Monate eines Projekts und PDF für alle', async () => {
    const { alpha } = await szenario(app);
    const csv = await app.inject({ method: 'GET', url: `/api/exporte/projekte/csv?jahr=2026&projekt=${alpha}&teil=monate` });
    const zeilen = ohneBom(csv.body).trim().split('\r\n');
    expect(zeilen[0]).toBe('Monat;Einnahmen;Ausgaben;Gemeinkosten;Ergebnis;Kumuliert');
    expect(zeilen).toHaveLength(13);
    expect(zeilen.slice(1).some((z) => z.split(';')[3]!.startsWith('-'))).toBe(false); // Gemeinkosten als positive Kosten
    expect(zeilen.slice(1).some((z) => z.split(';')[3] !== '0,00')).toBe(true);
    const pdf = await app.inject({ method: 'GET', url: '/api/exporte/projekte/pdf?jahr=2026&modus=kumuliert' });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('Kürzel mit Sonderzeichen ergibt einen sicheren Dateinamen', async () => {
    const { alpha } = await szenario(app);
    await app.inject({ method: 'PUT', url: `/api/projekte/${alpha}`, payload: { name: 'Alpha', kuerzel: 'Ä/"1', ton: 1, startDatum: '2025-01-01' } });
    const res = await app.inject({ method: 'GET', url: `/api/exporte/projekte/csv?jahr=2026&projekt=${alpha}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="projekte-ae1-2026-guv.csv"');
  });

  it('einzelnes Projekt bei nur einem Projekt benennt den Bericht; unbekannte id gibt 404', async () => {
    const { id } = JSON.parse((await app.inject({ method: 'POST', url: '/api/projekte', payload: { name: 'Alpha', kuerzel: 'AL', ton: 1, startDatum: '2025-01-01' } })).body);
    const res = await app.inject({ method: 'GET', url: `/api/exporte/projekte/csv?jahr=2026&projekt=${id}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('projekte-al-2026-guv.csv');
    const unbekannt = await app.inject({ method: 'GET', url: '/api/exporte/projekte/csv?jahr=2026&projekt=9999' });
    expect(unbekannt.statusCode).toBe(404);
  });

  it('CSV Kategorien und kumuliert im Dateinamen', async () => {
    const { alpha } = await szenario(app);
    const res = await app.inject({ method: 'GET', url: `/api/exporte/projekte/csv?jahr=2026&modus=kumuliert&projekt=${alpha}&teil=kategorien` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('projekte-al-2026-kumuliert-kategorien.csv');
    expect(ohneBom(res.body).split('\r\n')[0]).toBe('Kategorie;Direkt;Umgelegt;Gesamt;% vom Umsatz;Vorjahr');
  });
});
