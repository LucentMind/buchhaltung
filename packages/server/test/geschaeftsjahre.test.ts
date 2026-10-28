import { describe, expect, it } from 'vitest';
import { JahrGesperrtFehler, ValidierungsFehler } from '../src/fehler';
import { ENTSPERR_DAUER_MS, Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseProtokoll } from '../src/dienste/protokoll';
import { testDb } from './helfer';

function aufbau() {
  let zeit = Date.UTC(2026, 0, 15, 10, 0, 0);
  const uhr = { jetzt: () => zeit, vor: (ms: number) => (zeit += ms) };
  const db = testDb();
  const jahre = new Geschaeftsjahre(db, uhr.jetzt);
  return { db, jahre, uhr };
}

describe('Geschaeftsjahre', () => {
  it('legt Jahre bei Bedarf offen an und listet sie sortiert', () => {
    const { jahre } = aufbau();
    jahre.sicherstellen(2025);
    jahre.sicherstellen(2023);
    jahre.sicherstellen(2025);
    expect(jahre.alle().map((j) => [j.jahr, j.status, j.taxonomieVersion])).toEqual([
      [2023, 'offen', '6.8'],
      [2025, 'offen', '6.9'],
    ]);
    expect(jahre.hole(1999)).toBeUndefined();
  });

  it('offene Jahre sind nie gesperrt', () => {
    const { jahre } = aufbau();
    expect(jahre.istGesperrt(2025)).toBe(false);
    expect(jahre.pruefeSchreibzugriff(2025).status).toBe('offen');
  });

  it('abschließen sperrt und protokolliert', () => {
    const { db, jahre } = aufbau();
    jahre.sicherstellen(2023);
    const j = jahre.abschliessen(2023);
    expect(j.status).toBe('abgeschlossen');
    expect(j.abgeschlossenAm).toBe('2026-01-15T10:00:00.000Z');
    expect(jahre.istGesperrt(2023)).toBe(true);
    expect(() => jahre.pruefeSchreibzugriff(2023)).toThrow(JahrGesperrtFehler);
    expect(leseProtokoll(db, 2023).map((p) => p.aktion)).toEqual(['jahr_abgeschlossen']);
  });

  it('der Sperrfehler nennt Folgejahre und Exportstand', () => {
    const { db, jahre } = aufbau();
    jahre.sicherstellen(2022);
    jahre.sicherstellen(2023);
    jahre.sicherstellen(2024);
    jahre.abschliessen(2022);
    db.prepare(`UPDATE geschaeftsjahr SET ebilanz_exportiert_am = '2023-05-01T00:00:00.000Z' WHERE jahr = 2022`).run();
    try {
      jahre.pruefeSchreibzugriff(2022);
      expect.fail('sollte werfen');
    } catch (e) {
      const f = e as JahrGesperrtFehler;
      expect(f.status).toBe(423);
      expect(f.code).toBe('JAHR_GESPERRT');
      expect(f.details).toEqual({
        jahr: 2022,
        abgeschlossenAm: '2026-01-15T10:00:00.000Z',
        ebilanzExportiertAm: '2023-05-01T00:00:00.000Z',
        folgejahre: [2023, 2024],
      });
    }
  });

  it('entsperren verlangt Jahreszahl und Begründung', () => {
    const { jahre } = aufbau();
    jahre.sicherstellen(2023);
    expect(() => jahre.entsperren(2023, 'Beleg nachgereicht', 2023)).toThrow(ValidierungsFehler); // noch offen
    jahre.abschliessen(2023);
    expect(() => jahre.entsperren(2023, 'Beleg nachgereicht', 2022)).toThrow(/Jahreszahl/);
    expect(() => jahre.entsperren(2023, 'kurz', 2023)).toThrow(/Begründung/);
  });

  it('entsperren öffnet für 60 Minuten, markiert Folgejahre und protokolliert', () => {
    const { db, jahre, uhr } = aufbau();
    for (const j of [2022, 2023, 2024, 2025]) jahre.sicherstellen(j);
    for (const j of [2022, 2023, 2024]) jahre.abschliessen(j);
    jahre.entsperren(2023, 'Bankgebühr vergessen', 2023);
    expect(jahre.hole(2023)?.status).toBe('geaendert_nach_abschluss');
    expect(jahre.hole(2022)?.status).toBe('abgeschlossen');
    expect(jahre.hole(2024)?.status).toBe('geaendert_nach_abschluss');
    expect(jahre.hole(2025)?.status).toBe('offen');
    expect(jahre.istGesperrt(2023)).toBe(false);
    expect(jahre.istGesperrt(2024)).toBe(true);
    const p = leseProtokoll(db, 2023)[0]!;
    expect(p.aktion).toBe('jahr_entsperrt');
    expect(p.begruendung).toBe('Bankgebühr vergessen');
    expect(p.nachher).toEqual({ folgejahre: [2024, 2025] });

    uhr.vor(ENTSPERR_DAUER_MS - 1000);
    expect(jahre.istGesperrt(2023)).toBe(false);
    jahre.pruefeSchreibzugriff(2023); // verlängert
    uhr.vor(ENTSPERR_DAUER_MS - 1000);
    expect(jahre.istGesperrt(2023)).toBe(false);
    uhr.vor(1000);
    expect(jahre.istGesperrt(2023)).toBe(true);
  });

  it('erneutes Abschließen beendet die Entsperrung', () => {
    const { jahre } = aufbau();
    jahre.sicherstellen(2023);
    jahre.abschliessen(2023);
    jahre.entsperren(2023, 'Korrektur AfA', 2023);
    jahre.abschliessen(2023);
    expect(jahre.hole(2023)?.status).toBe('abgeschlossen');
    expect(jahre.istGesperrt(2023)).toBe(true);
  });
});
