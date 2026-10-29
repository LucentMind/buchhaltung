import { describe, expect, it } from 'vitest';
import { naechsteBelegnummer } from '../src/dienste/belegnummer';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseProtokoll } from '../src/dienste/protokoll';
import { JahrGesperrtFehler, NichtGefundenFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db, () => Date.UTC(2026, 0, 15));
  const buchungen = new Buchungen(db, jahre);
  return { db, jahre, buchungen };
}

const bankgebuehr = (datum: string, cent = 3490) =>
  ({ art: 'einfach', vorlageId: null, datum, text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: cent, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' }) as const;

describe('Buchungen.erstellen', () => {
  it('erzeugt aus einfacher Eingabe Zeilen mit Steuer-Split und vergibt Belegnummer', () => {
    const { buchungen } = aufbau();
    const b = buchungen.erstellen({
      art: 'einfach', vorlageId: null, datum: '2025-04-21', text: 'Kauf Buchhaltungssoftware', richtung: 'ausgabe',
      bruttoCent: 14_351, finanzkonto: '1200', gegenkonto: '0027', steuerschluessel: 'VST19',
    });
    expect(b).toMatchObject({ jahr: 2025, datum: '2025-04-21', belegnummer: '2025-04-001', herkunft: 'manuell', stornoFuerId: null });
    expect(b.zeilen.map((z) => [z.konto, z.seite, z.betragCent, z.steuerschluessel, z.erzeugtDurchSteuer])).toEqual([
      ['0027', 'soll', 12_060, 'VST19', false],
      ['1576', 'soll', 2291, null, true],
      ['1200', 'haben', 14_351, null, false],
    ]);
    expect(b.zeilen[0]?.kontoName).toBe('EDV-Software');
  });

  it('zählt Belegnummern je Monat hoch und respektiert eigene Nummern', () => {
    const { db, buchungen, jahre } = aufbau();
    const b1 = buchungen.erstellen(bankgebuehr('2025-01-31'));
    const b2 = buchungen.erstellen(bankgebuehr('2025-01-31'));
    const b3 = buchungen.erstellen(bankgebuehr('2025-02-28'));
    const b4 = buchungen.erstellen({ ...bankgebuehr('2025-02-28'), belegnummer: 'R-2025-7' });
    expect([b1.belegnummer, b2.belegnummer, b3.belegnummer, b4.belegnummer]).toEqual(['2025-01-001', '2025-01-002', '2025-02-001', 'R-2025-7']);
    expect(naechsteBelegnummer(db, jahre.holeOderFehler(2025).id, '2025-02-05')).toBe('2025-02-002');
    expect(() => buchungen.erstellen({ ...bankgebuehr('2025-02-28'), belegnummer: 'R-2025-7' })).toThrow(/Belegnummer/);
  });

  it('nimmt manuelle Zeilen an und verlangt Ausgleich', () => {
    const { buchungen } = aufbau();
    const b = buchungen.erstellen({
      art: 'manuell', datum: '2025-03-01', text: 'Geldtransit',
      zeilen: [
        { konto: '1360', seite: 'soll', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '1200', seite: 'haben', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    });
    expect(b.zeilen).toHaveLength(2);
    expect(() =>
      buchungen.erstellen({
        art: 'manuell', datum: '2025-03-01', text: 'schief',
        zeilen: [
          { konto: '1360', seite: 'soll', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
          { konto: '1200', seite: 'haben', betragCent: 49_999, steuerschluessel: null, erzeugtDurchSteuer: false },
        ],
      }),
    ).toThrow(ValidierungsFehler);
  });

  it('lehnt unbekannte oder inaktive Konten ab', () => {
    const { db, buchungen } = aufbau();
    expect(() => buchungen.erstellen({ ...bankgebuehr('2025-01-31'), gegenkonto: '4999' })).toThrow(/Konto 4999/);
    db.prepare(`UPDATE konto SET aktiv = 0 WHERE nummer = '4970'`).run();
    expect(() => buchungen.erstellen(bankgebuehr('2025-01-31'))).toThrow(/inaktiv/);
  });

  it('rollt bei Fehler alles zurück', () => {
    const { db, buchungen } = aufbau();
    expect(() => buchungen.erstellen({ ...bankgebuehr('2025-01-31'), gegenkonto: '4999' })).toThrow();
    expect((db.prepare('SELECT COUNT(*) AS n FROM buchung').get() as { n: number }).n).toBe(0);
  });
});

describe('Buchungen in abgeschlossenen Jahren', () => {
  it('blockiert erstellen, ändern, löschen und storno mit 423', () => {
    const { buchungen, jahre } = aufbau();
    const b = buchungen.erstellen(bankgebuehr('2024-12-31'));
    jahre.abschliessen(2024);
    expect(() => buchungen.erstellen(bankgebuehr('2024-11-30'))).toThrow(JahrGesperrtFehler);
    expect(() => buchungen.aendern(b.id, bankgebuehr('2024-12-30'))).toThrow(JahrGesperrtFehler);
    expect(() => buchungen.loeschen(b.id)).toThrow(JahrGesperrtFehler);
    expect(() => buchungen.stornieren(b.id)).toThrow(JahrGesperrtFehler);
  });

  it('protokolliert nach Entsperren Vorher/Nachher, in offenen Jahren nicht', () => {
    const { db, buchungen, jahre } = aufbau();
    const offen = buchungen.erstellen(bankgebuehr('2025-01-31'));
    buchungen.aendern(offen.id, bankgebuehr('2025-01-31', 2990));
    expect(leseProtokoll(db, 2025)).toEqual([]);

    const alt = buchungen.erstellen(bankgebuehr('2024-12-31'));
    jahre.abschliessen(2024);
    jahre.entsperren(2024, 'Betrag laut Kontoauszug korrigiert', 2024);
    const neu = buchungen.aendern(alt.id, bankgebuehr('2024-12-31', 2990));
    buchungen.loeschen(neu.id);
    const aktionen = leseProtokoll(db, 2024).map((p) => p.aktion);
    expect(aktionen).toEqual(['geloescht', 'geaendert', 'jahr_entsperrt', 'jahr_abgeschlossen']);
    const geaendert = leseProtokoll(db, 2024).find((p) => p.aktion === 'geaendert')!;
    expect((geaendert.vorher as { zeilen: { betragCent: number }[] }).zeilen[0]?.betragCent).toBe(3490);
    expect((geaendert.nachher as { zeilen: { betragCent: number }[] }).zeilen[0]?.betragCent).toBe(2990);
  });
});

describe('Buchungen.aendern', () => {
  it('leitet eine automatische Belegnummer bei Monatswechsel neu ab, eigene bleiben', () => {
    const { buchungen } = aufbau();
    const auto = buchungen.erstellen(bankgebuehr('2025-01-31'));
    expect(auto.belegnummer).toBe('2025-01-001');
    expect(buchungen.aendern(auto.id, bankgebuehr('2025-02-15')).belegnummer).toBe('2025-02-001');
    const eigen = buchungen.erstellen({ ...bankgebuehr('2025-01-31'), belegnummer: 'R-1' });
    expect(buchungen.aendern(eigen.id, bankgebuehr('2025-03-10')).belegnummer).toBe('R-1');
  });

  it('protokolliert bei Jahreswechsel unter beiden nicht offenen Jahren', () => {
    const { db, buchungen, jahre } = aufbau();
    const b = buchungen.erstellen(bankgebuehr('2024-12-31'));
    jahre.sicherstellen(2023);
    jahre.abschliessen(2024);
    jahre.abschliessen(2023);
    jahre.entsperren(2024, 'Datum korrigiert', 2024);
    jahre.entsperren(2023, 'Datum korrigiert', 2023);
    const neu = buchungen.aendern(b.id, bankgebuehr('2023-12-31'));
    expect(neu.jahr).toBe(2023);
    expect(leseProtokoll(db, 2024).some((p) => p.aktion === 'geaendert')).toBe(true);
    expect(leseProtokoll(db, 2023).some((p) => p.aktion === 'geaendert')).toBe(true);
  });
});

describe('Buchungen.stornieren', () => {
  it('erzeugt Gegenbuchung mit vertauschten Seiten und Verweis', () => {
    const { buchungen } = aufbau();
    const b = buchungen.erstellen(bankgebuehr('2025-05-31'));
    const s = buchungen.stornieren(b.id);
    expect(s.text).toBe('Storno: Bankgebühren');
    expect(s.stornoFuerId).toBe(b.id);
    expect(s.datum).toBe('2025-05-31');
    expect(s.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([
      ['1200', 'soll', 3490],
      ['4970', 'haben', 3490],
    ]);
    expect(() => buchungen.stornieren(b.id)).toThrow(/bereits storniert/);
    expect(() => buchungen.stornieren(s.id)).toThrow(/Stornobuchung/);
  });

  it('protokolliert in entsperrtem Jahr den Verweis auf das Original', () => {
    const { db, buchungen, jahre } = aufbau();
    const b = buchungen.erstellen(bankgebuehr('2024-12-31'));
    jahre.abschliessen(2024);
    jahre.entsperren(2024, 'Storno nachtragen', 2024);
    const storno = buchungen.stornieren(b.id);
    const neuester = leseProtokoll(db, 2024)[0]!;
    expect(neuester.aktion).toBe('erstellt');
    expect((neuester.nachher as { stornoFuerId: number }).stornoFuerId).toBe(b.id);
    expect(buchungen.hole(storno.id).stornoFuerId).toBe(b.id);
  });
});

describe('Buchungen.liste und hole', () => {
  it('filtert nach Jahr, Konto und Text, sortiert nach Datum', () => {
    const { buchungen } = aufbau();
    buchungen.erstellen(bankgebuehr('2025-02-28'));
    buchungen.erstellen({ ...bankgebuehr('2025-01-31'), text: 'IHK Beitrag', gegenkonto: '4380' });
    buchungen.erstellen(bankgebuehr('2024-12-31'));
    expect(buchungen.liste({ jahr: 2025 }).map((b) => b.datum)).toEqual(['2025-01-31', '2025-02-28']);
    expect(buchungen.liste({ jahr: 2025, konto: '4380' })).toHaveLength(1);
    expect(buchungen.liste({ text: 'ihk' })).toHaveLength(1);
    expect(buchungen.liste()).toHaveLength(3);
    expect(() => buchungen.hole(999)).toThrow(NichtGefundenFehler);
  });

  it('Löschen entfernt die Zeilen mit', () => {
    const { db, buchungen } = aufbau();
    const b = buchungen.erstellen(bankgebuehr('2025-02-28'));
    buchungen.loeschen(b.id);
    expect((db.prepare('SELECT COUNT(*) AS n FROM buchungszeile').get() as { n: number }).n).toBe(0);
  });
});

describe('Ist-Schlüssel UST19_NF/UST7_NF', () => {
  const erloes = (steuerschluessel: 'UST19_NF' | 'UST7_NF') =>
    ({ art: 'einfach', vorlageId: null, datum: '2026-01-10', text: 'Erlös', richtung: 'einnahme', bruttoCent: 11_900, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel }) as const;

  it('nur der Rechnungsdienst darf sie buchen', () => {
    const { buchungen } = aufbau();
    expect(() => buchungen.erstellen(erloes('UST19_NF'))).toThrow(/UST19_NF ist Rechnungen vorbehalten/);
    expect(() => buchungen.erstellen({ art: 'manuell', datum: '2026-01-10', text: 'x', zeilen: [{ konto: '1400', seite: 'soll', betragCent: 107, steuerschluessel: null, erzeugtDurchSteuer: false }, { konto: '8300', seite: 'haben', betragCent: 100, steuerschluessel: 'UST7_NF', erzeugtDurchSteuer: false }, { konto: '1761', seite: 'haben', betragCent: 7, steuerschluessel: null, erzeugtDurchSteuer: true }] }))
      .toThrow(/UST7_NF ist Rechnungen vorbehalten/);
    const b = buchungen.erstellen(erloes('UST19_NF'), 'manuell', null, { rechnungsdienst: true });
    expect(b.zeilen.map((z) => z.steuerschluessel)).toContain('UST19_NF');
    const normal = buchungen.erstellen({ ...erloes('UST19_NF'), steuerschluessel: 'UST19' });
    expect(() => buchungen.aendern(normal.id, erloes('UST19_NF'))).toThrow(ValidierungsFehler);
  });
});
