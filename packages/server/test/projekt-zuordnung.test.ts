// packages/server/test/projekt-zuordnung.test.ts
import { describe, expect, it } from 'vitest';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { erstelleVorlage } from '../src/dienste/vorlagen';
import { projektVon, setzeProjekt } from '../src/dienste/projektZuordnung';
import { leseProtokoll } from '../src/dienste/protokoll';
import { ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db, () => Date.UTC(2026, 0, 15));
  const buchungen = new Buchungen(db, jahre);
  const projekt = (name: string, status = 'aktiv') =>
    Number(db.prepare(`INSERT INTO projekt (name, kuerzel, status, start_datum) VALUES (?, ?, ?, '2025-01-01')`).run(name, name.slice(0, 2).toUpperCase(), status).lastInsertRowid);
  return { db, jahre, buchungen, projekt };
}

const gebuehr = (datum = '2026-01-10') => ({ art: 'einfach', vorlageId: null, datum, text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 990, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' }) as const;
const geldtransit = { art: 'manuell', datum: '2026-01-11', text: 'Umbuchung', zeilen: [{ konto: '1360', seite: 'soll', betragCent: 500 }, { konto: '1200', seite: 'haben', betragCent: 500 }] } as const;

describe('Projekt beim Erfassen', () => {
  it('setzt das Projekt, liest es zurück und schreibt den Verlauf', () => {
    const { db, buchungen, projekt } = aufbau();
    const alpha = projekt('Alpha');
    const b = buchungen.erstellen({ ...gebuehr(), projektId: alpha });
    expect(b.projektId).toBe(alpha);
    expect(buchungen.liste({ projekt: alpha }).map((x) => x.id)).toEqual([b.id]);
    expect(buchungen.liste({ projekt: 'allgemein' })).toEqual([]);
    expect(db.prepare('SELECT projekt_alt_id, projekt_neu_id, quelle FROM projekt_verlauf').all()).toEqual([{ projekt_alt_id: null, projekt_neu_id: alpha, quelle: 'erfassung' }]);
  });

  it('ohne GuV-Zeile: Fehler mit klarer Meldung, nichts gebucht', () => {
    const { db, buchungen, projekt } = aufbau();
    const alpha = projekt('Alpha');
    expect(() => buchungen.erstellen({ ...geldtransit, projektId: alpha } as never)).toThrow(ValidierungsFehler);
    expect(db.prepare('SELECT COUNT(*) AS n FROM buchung').get()).toEqual({ n: 0 });
  });

  it('nicht aktive Projekte sind nicht neu wählbar', () => {
    const { buchungen, projekt } = aufbau();
    const beta = projekt('Beta', 'beendet');
    expect(() => buchungen.erstellen({ ...gebuehr(), projektId: beta })).toThrow(/nicht aktiv/);
  });

  it('Vorlage gibt das Projekt vor, explizit null überschreibt', () => {
    const { db, buchungen, projekt } = aufbau();
    const alpha = projekt('Alpha');
    // Das Projektfeld der Vorlage speichert erst Task 7; hier direkt in die Spalte schreiben.
    const v = erstelleVorlage(db, { name: 'Gebühr', textMuster: '', gegenkonto: '4970', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: null, projektId: null });
    db.prepare('UPDATE vorlage SET projekt_id = ? WHERE id = ?').run(alpha, v.id);
    expect(buchungen.erstellen({ ...gebuehr(), vorlageId: v.id }, 'vorlage').projektId).toBe(alpha);
    expect(buchungen.erstellen({ ...gebuehr(), vorlageId: v.id, projektId: null }, 'vorlage').projektId).toBeNull();
    expect(db.prepare(`SELECT quelle FROM projekt_verlauf`).all()).toEqual([{ quelle: 'vorlage' }]);
  });
});

describe('Storno und Umhängen', () => {
  it('Storno übernimmt das Projekt; Umhängen eines Partners hängt beide um', () => {
    const { db, buchungen, projekt } = aufbau();
    const alpha = projekt('Alpha');
    const beta = projekt('Beta');
    const b = buchungen.erstellen({ ...gebuehr(), projektId: alpha });
    const s = buchungen.stornieren(b.id);
    expect(s.projektId).toBe(alpha);
    expect(setzeProjekt(db, s.id, beta, 'umhaengen')).toBe(true);
    expect([projektVon(db, b.id), projektVon(db, s.id)]).toEqual([beta, beta]);
    expect(setzeProjekt(db, b.id, beta, 'umhaengen')).toBe(false);
    setzeProjekt(db, b.id, null, 'umhaengen');
    expect([projektVon(db, b.id), projektVon(db, s.id)]).toEqual([null, null]);
  });

  it('geht im abgeschlossenen Jahr ohne Entsperren und ohne Änderungsprotokoll', () => {
    const { db, jahre, buchungen, projekt } = aufbau();
    const alpha = projekt('Alpha');
    const b = buchungen.erstellen(gebuehr('2025-03-01'));
    db.prepare(`UPDATE geschaeftsjahr SET status = 'abgeschlossen' WHERE jahr = 2025`).run();
    const vorher = leseProtokoll(db).length;
    setzeProjekt(db, b.id, alpha, 'umhaengen');
    expect(projektVon(db, b.id)).toBe(alpha);
    expect(leseProtokoll(db).length).toBe(vorher);
    expect(jahre.alle().find((j) => j.jahr === 2025)?.status).toBe('abgeschlossen');
  });

  it('Ändern: weggelassen = unverändert, null = allgemein; ohne GuV-Zeile fällt die Zuordnung weg', () => {
    const { buchungen, projekt } = aufbau();
    const alpha = projekt('Alpha');
    const b = buchungen.erstellen({ ...gebuehr(), projektId: alpha });
    expect(buchungen.aendern(b.id, { ...gebuehr(), text: 'neu' }).projektId).toBe(alpha);
    expect(buchungen.aendern(b.id, { ...gebuehr(), projektId: null }).projektId).toBeNull();
    buchungen.aendern(b.id, { ...gebuehr(), projektId: alpha });
    expect(buchungen.aendern(b.id, geldtransit as never).projektId).toBeNull();
  });
});
