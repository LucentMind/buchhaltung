import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buche, dienst, umgebung, type Umgebung } from './sicherungHelfer';

let u: Umgebung;
beforeEach(async () => { u = await umgebung(); });
afterEach(async () => u.aufraeumen());

const zuordnungen = () => u.db.prepare('SELECT buchung_id, projekt_id FROM buchung_projekt ORDER BY buchung_id').all();

describe('Sicherung und Projekte', () => {
  it('stellt Projekte, Zuordnungen und Verlauf mit wieder her', async () => {
    const p = (await u.app.inject({ method: 'POST', url: '/api/projekte', payload: { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01' } })).json() as { id: number };
    const b = await buche(u.app);
    await u.app.inject({ method: 'PUT', url: `/api/buchungen/${b}/projekt`, payload: { projektId: p.id } });
    const vorher = zuordnungen();
    expect(vorher).toEqual([{ buchung_id: b, projekt_id: p.id }]);
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    const archiv = (await s.sichern()).datei;
    u.uhr.ms += 60_000;
    await u.app.inject({ method: 'PUT', url: `/api/buchungen/${b}/projekt`, payload: { projektId: null } });
    expect(zuordnungen()).toEqual([]);
    const v = await s.vorbereitenAusZiel(archiv);
    await s.ausfuehren(v.id, '28.10.2026');
    expect(zuordnungen()).toEqual(vorher);
    expect(u.db.prepare('SELECT name FROM projekt').all()).toEqual([{ name: 'Alpha' }]);
    expect(u.db.prepare('SELECT COUNT(*) AS n FROM projekt_verlauf').get()).toEqual({ n: 1 });
  });
});
