import { describe, expect, it } from 'vitest';
import { Anlagen } from '../src/dienste/anlagen';
import { speichereKontoauszugSaldo } from '../src/dienste/bankimport';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { schreibeKlaerung } from '../src/dienste/klaerung';
import { pruefungen, zaehlePruefungen, type Pruefung } from '../src/dienste/pruefungen';
import { testDb } from './helfer';

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: number) => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });

function aufbau() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  const buchungen = new Buchungen(db, jahre);
  buchungen.erstellen({ art: 'manuell', datum: '2025-01-02', text: 'Stammkapital', zeilen: [zeile('1200', 'soll', 2_500_000), zeile('0800', 'haben', 2_500_000)] });
  buchungen.erstellen({ art: 'einfach', datum: '2025-02-28', text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 3490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
  return { db, jahre, buchungen };
}
const codes = (p: { code: string }[]) => p.map((x) => x.code);

describe('pruefungen', () => {
  it('ein sauberes erstes Jahr hat keine Fehler', () => {
    const { db } = aufbau();
    const p = pruefungen(db, 2025);
    expect(p.filter((x) => x.grad === 'fehler')).toEqual([]);
    expect(codes(p).filter((c) => c !== 'BELEG_FEHLT')).toEqual([]);
  });

  it('meldet strukturelle Fehler aus manipulierten Daten', () => {
    const { db } = aufbau();
    db.prepare(`UPDATE buchung SET datum = '2024-12-31' WHERE text = 'Bankgebühren'`).run();
    db.prepare(`DELETE FROM buchungszeile WHERE buchung_id = (SELECT id FROM buchung WHERE text = 'Stammkapital')`).run();
    const p = pruefungen(db, 2025);
    expect(codes(p)).toEqual(expect.arrayContaining(['DATUM_AUSSERHALB', 'BUCHUNG_OHNE_ZEILEN']));
    expect(p.find((x) => x.code === 'DATUM_AUSSERHALB')).toMatchObject({ grad: 'fehler', buchungId: 2 });
  });

  it('meldet Soll ≠ Haben und inaktive Konten', () => {
    const { db } = aufbau();
    db.prepare(`UPDATE buchungszeile SET betrag_cent = 1 WHERE buchung_id = 2 AND seite = 'haben'`).run();
    db.prepare(`UPDATE konto SET aktiv = 0 WHERE nummer = '4970'`).run();
    expect(codes(pruefungen(db, 2025))).toEqual(expect.arrayContaining(['NICHT_AUSGEGLICHEN', 'KONTO_INAKTIV']));
  });

  it('Banksaldo, Geldtransit, Steuerkonten, Kasse, Klärung, Belegnummernlücke', () => {
    const { db, buchungen } = aufbau();
    speichereKontoauszugSaldo(db, { konto: '1200', datum: '2025-06-30', saldoCent: 1 });
    buchungen.erstellen({ art: 'manuell', datum: '2025-03-01', text: 'Transit', zeilen: [zeile('1360', 'soll', 500), zeile('1200', 'haben', 500)] });
    buchungen.erstellen({ art: 'manuell', datum: '2025-03-02', text: 'Kasse', belegnummer: '2025-03-005', zeilen: [zeile('1000', 'soll', 150_000), zeile('1200', 'haben', 150_000)] });
    buchungen.erstellen({ art: 'einfach', datum: '2025-03-03', text: 'Hosting', richtung: 'ausgabe', bruttoCent: 119, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST19', vorlageId: null });
    schreibeKlaerung(db, { quelle: 'bankimport', datum: '2025-03-31', text: 'Amazon', betragCent: -5999 });
    const p = pruefungen(db, 2025);
    expect(p.find((x) => x.code === 'BANKSALDO_ABWEICHUNG')).toMatchObject({ grad: 'fehler', konto: '1200' });
    expect(p.find((x) => x.code === 'GELDTRANSIT')).toMatchObject({ grad: 'fehler', konto: '1360' });
    expect(p.find((x) => x.code === 'STEUERKONTEN_OFFEN')).toMatchObject({ grad: 'hinweis' });
    expect(p.find((x) => x.code === 'KASSE_HOCH')).toMatchObject({ grad: 'hinweis', konto: '1000' });
    expect(p.find((x) => x.code === 'KLAERUNG_OFFEN')).toMatchObject({ grad: 'hinweis' });
    expect(p.find((x) => x.code === 'BELEGNUMMER_LUECKE')?.text).toMatch(/2025-03/);
    expect(p.findIndex((x) => x.grad === 'hinweis')).toBeGreaterThan(p.map((x) => x.grad).lastIndexOf('fehler'));
  });

  it('Kasse unverändert über das Jahr', () => {
    const { db, buchungen } = aufbau();
    buchungen.erstellen({ art: 'manuell', datum: '2025-03-02', text: 'Kasse', zeilen: [zeile('1000', 'soll', 500), zeile('1200', 'haben', 500)] });
    expect(codes(pruefungen(db, 2025))).not.toContain('KASSE_UNVERAENDERT');
    expect(codes(pruefungen(db, 2026))).toContain('KASSE_UNVERAENDERT');
  });

  it('Vorjahr ohne Ergebnisbuchung oder ohne Verwendung', () => {
    const { db, buchungen } = aufbau();
    expect(codes(pruefungen(db, 2026))).toContain('VORJAHR_OHNE_ERGEBNIS');
    buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'Abschluss 2025', zeilen: [zeile('4970', 'haben', 3490), zeile('9990', 'soll', 3490)] }, 'abschluss', 'ergebnis');
    const p = pruefungen(db, 2026);
    expect(codes(p)).not.toContain('VORJAHR_OHNE_ERGEBNIS');
    expect(codes(p)).toContain('VORJAHR_OHNE_VERWENDUNG');
    buchungen.erstellen({ art: 'manuell', datum: '2026-01-01', text: 'Verwendung 2025', zeilen: [zeile('0868', 'soll', 3490), zeile('9990', 'haben', 3490)] }, 'abschluss', 'verwendung');
    expect(codes(pruefungen(db, 2026)).filter((c) => c.startsWith('VORJAHR'))).toEqual([]);
  });

  it('Schrittstatus aus dem Abschluss wird zu Fehlern', () => {
    const { db } = aufbau();
    const p = pruefungen(db, 2025, [{ schritt: 'afa', status: 'offen' }, { schritt: 'ust', status: 'entfaellt' }, { schritt: 'ergebnis', status: 'veraltet' }]);
    expect(p.filter((x) => x.code !== 'BELEG_FEHLT').map((x) => [x.code, x.grad])).toEqual([['SCHRITT_OFFEN', 'fehler'], ['SCHRITT_VERALTET', 'fehler']]);
  });

  it('Steuerkonten-Hinweis nennt den innergemeinschaftlichen Erwerb 1574/1774', () => {
    const { db, buchungen } = aufbau();
    buchungen.erstellen({ art: 'manuell', datum: '2025-05-02', text: 'Innergemeinschaftlicher Erwerb', zeilen: [zeile('4950', 'soll', 22_263), zeile('1574', 'soll', 4230), zeile('1774', 'haben', 4230), zeile('1200', 'haben', 22_263)] });
    expect(pruefungen(db, 2025).find((x) => x.code === 'STEUERKONTEN_OFFEN')?.text).toBe('Steuerkonten zum 31.12. nicht verrechnet: 1574 42,30 €, 1774 -42,30 €');
  });

  it('offene USt-Verrechnung ist in abgeschlossenen Archivjahren nur ein Hinweis', () => {
    const archivjahr = (mitManuellerBuchung: boolean) => {
      const db = testDb();
      const jahre = new Geschaeftsjahre(db);
      const buchungen = new Buchungen(db, jahre);
      buchungen.erstellen({ art: 'einfach', datum: '2025-03-20', text: 'Hosting', richtung: 'ausgabe', bruttoCent: 119, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST19', vorlageId: null }, 'migration');
      if (mitManuellerBuchung) buchungen.erstellen({ art: 'einfach', datum: '2025-03-21', text: 'Gebühr', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
      return { db, jahre };
    };
    const schritte = [{ schritt: 'ust', status: 'offen' as const }, { schritt: 'ergebnis', status: 'offen' as const }];
    const grade = (p: { code: string; grad: string; text: string }[]) => p.filter((x) => x.code === 'SCHRITT_OFFEN').map((x) => [x.grad, x.text.includes('Umsatzsteuer') ? 'ust' : 'ergebnis']);

    const offen = archivjahr(false);
    expect(grade(pruefungen(offen.db, 2025, schritte))).toEqual([['fehler', 'ust'], ['fehler', 'ergebnis']]);
    offen.jahre.abschliessen(2025, 'migriert');
    const p = pruefungen(offen.db, 2025, schritte);
    expect(grade(p)).toEqual([['fehler', 'ergebnis'], ['hinweis', 'ust']]);
    expect(p.find((x) => x.code === 'SCHRITT_OFFEN' && x.grad === 'hinweis')?.text).toMatch(/Excel-Archiv/);

    const gemischt = archivjahr(true);
    gemischt.jahre.abschliessen(2025);
    expect(grade(pruefungen(gemischt.db, 2025, schritte))).toEqual([['fehler', 'ust'], ['fehler', 'ergebnis']]);
  });

  it('Konto ohne Gliederungsposten und Anlage mit Abgang und Restbuchwert', () => {
    const { db, jahre, buchungen } = aufbau();
    db.prepare(`INSERT INTO konto (nummer, name, typ, aktiv) VALUES ('1950', 'Sonstige Verbindlichkeit', 'passiv', 1)`).run();
    buchungen.erstellen({ art: 'manuell', datum: '2025-05-01', text: 'Darlehen', zeilen: [zeile('1200', 'soll', 1000), zeile('1950', 'haben', 1000)] });
    new Anlagen(db, jahre).erstellen({ bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2024-01-15', anschaffungCent: 120_000, nutzungsdauerMonate: 36, methode: 'linear', restwertCent: 0, abgangDatum: '2025-06-30', anschaffungsBuchungId: null, buchwertStartCent: null, buchwertStartJahr: null });
    const p = pruefungen(db, 2025);
    expect(p.find((x) => x.code === 'KONTO_NICHT_ZUGEORDNET')).toMatchObject({ grad: 'hinweis', konto: '1950' });
    expect(p.find((x) => x.code === 'ANLAGE_ABGANG_RESTWERT')).toMatchObject({ grad: 'hinweis' });
  });

  it('kennzeichnet Schrittprüfungen als abschlussbezogen und alles andere als laufend', () => {
    const { db } = aufbau();
    const p = pruefungen(db, 2025, [{ schritt: 'ergebnis', status: 'offen' }, { schritt: 'afa', status: 'veraltet' }]);
    expect(p.find((x) => x.code === 'SCHRITT_OFFEN')).toMatchObject({ bereich: 'abschluss', grad: 'fehler' });
    expect(p.find((x) => x.code === 'SCHRITT_VERALTET')).toMatchObject({ bereich: 'abschluss' });
    db.prepare(`UPDATE buchung SET datum = '2024-12-31' WHERE text = 'Bankgebühren'`).run();
    expect(pruefungen(db, 2025).find((x) => x.code === 'DATUM_AUSSERHALB')).toMatchObject({ bereich: 'laufend' });
  });

  it('zaehlePruefungen trennt laufende Fehler von denen bis zum Abschluss', () => {
    const p: Pruefung[] = [
      { code: 'SCHRITT_OFFEN', grad: 'fehler', bereich: 'abschluss', text: 'a' },
      { code: 'GELDTRANSIT', grad: 'fehler', bereich: 'laufend', text: 'b' },
      { code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'c' },
    ];
    expect(zaehlePruefungen(p)).toEqual({ pruefungen: { fehler: 1, hinweise: 1 }, abschlussFehler: 1 });
  });
});
