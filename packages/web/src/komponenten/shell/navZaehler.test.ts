import { describe, expect, it } from 'vitest';
import type { Dashboard, FristEintrag } from '../../api/hooks';
import { navZaehler } from './navZaehler';

const frist = (f: Partial<FristEintrag>): FristEintrag => ({ jahr: 2025, art: 'kst', name: 'Körperschaftsteuererklärung', faelligAm: '2026-07-31', erledigtAm: null, notiz: '', ueberfaellig: true, hinweis: null, ...f });

describe('navZaehler', () => {
  it('zählt Fehler, überfällige offene Fristen, Klärungen, Belege und überfällige Rechnungen', () => {
    const dashboard = { pruefungen: { fehler: 3, hinweise: 11 }, offeneKlaerungen: 2, belegeImEingang: 4, ueberfaelligeRechnungen: { anzahl: 3, summeCent: 450_000 } } as Dashboard;
    const fristen = [frist({}), frist({ art: 'gewst' }), frist({ art: 'ust', erledigtAm: '2026-10-28' }), frist({ art: 'offenlegung', ueberfaellig: false })];
    expect(navZaehler(dashboard, fristen)).toEqual({ fehler: 3, fristen: 2, klaerungen: 2, belege: 4, ueberfaellig: 3 });
  });

  it('liefert Nullen, solange nichts geladen ist', () => {
    expect(navZaehler(undefined, [])).toEqual({ fehler: 0, fristen: 0, klaerungen: 0, belege: 0, ueberfaellig: 0 });
  });
});
