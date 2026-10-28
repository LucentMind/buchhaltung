import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { testDb } from './helfer';

const erzeugt: Date[] = [];
vi.mock('../src/export/pdf', async (original) => {
  const echt = await original<typeof import('../src/export/pdf')>();
  return {
    ...echt,
    pdfAusAuswertung: (a: Parameters<typeof echt.pdfAusAuswertung>[0], firma: string, erstellt: Date) => {
      erzeugt.push(erstellt);
      return echt.pdfAusAuswertung(a, firma, erstellt);
    },
  };
});

let app: FastifyInstance;
beforeEach(async () => {
  erzeugt.length = 0;
  app = buildApp({ db: testDb(), jetzt: () => Date.UTC(2026, 0, 15, 10) });
  await app.ready();
});
afterEach(async () => {
  await app.close();
});

describe('PDF-Route der Auswertungen', () => {
  it('stempelt mit der Uhr der Anwendung, nicht mit der Systemzeit', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/exporte/auswertung/journal/pdf?jahr=2025' });
    expect(res.statusCode).toBe(200);
    expect(erzeugt.map((d) => d.toISOString())).toEqual(['2026-01-15T10:00:00.000Z']);
  });
});
