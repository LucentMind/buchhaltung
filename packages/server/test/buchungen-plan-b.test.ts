import { describe, expect, it } from 'vitest';
import { Abschluss } from '../src/dienste/abschluss';
import { Anlagen } from '../src/dienste/anlagen';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseProtokoll } from '../src/dienste/protokoll';
import { AbschlussbuchungFehler, JahrGesperrtFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

const ergebnisZeilen = [
  { konto: '4970', seite: 'haben' as const, betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false },
  { konto: '9990', seite: 'soll' as const, betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false },
];

describe('Buchungen Plan B', () => {
  it('Abschlussbuchungen sind nicht manuell änderbar, stornierbar oder löschbar', () => {
    const db = testDb();
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    const b = buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'Abschluss', zeilen: ergebnisZeilen }, 'abschluss', 'ergebnis');
    expect(() => buchungen.aendern(b.id, { art: 'manuell', datum: '2025-12-31', text: 'x', zeilen: ergebnisZeilen })).toThrow(AbschlussbuchungFehler);
    expect(() => buchungen.loeschen(b.id)).toThrow(AbschlussbuchungFehler);
    expect(() => buchungen.stornieren(b.id)).toThrow(AbschlussbuchungFehler);
    buchungen.loeschenAbschlussbuchung(b.id);
    expect(buchungen.liste({ jahr: 2025 })).toEqual([]);
  });

  it('filtert nach Abschlussschritt und Herkunft', () => {
    const db = testDb();
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'Abschluss', zeilen: ergebnisZeilen }, 'abschluss', 'ergebnis');
    buchungen.erstellen({ art: 'einfach', datum: '2025-02-28', text: 'Gebühr', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
    expect(buchungen.liste({ jahr: 2025, abschlussSchritt: 'ergebnis' }).map((b) => b.text)).toEqual(['Abschluss']);
    expect(buchungen.liste({ jahr: 2025, herkunft: 'manuell' }).map((b) => b.text)).toEqual(['Gebühr']);
  });

  it('sperreUmgehen bucht in ein abgeschlossenes Jahr und protokolliert', () => {
    const db = testDb();
    const jahre = new Geschaeftsjahre(db);
    const buchungen = new Buchungen(db, jahre);
    jahre.sicherstellen(2023);
    jahre.abschliessen(2023, 'migriert');
    const eingabe = { art: 'manuell' as const, datum: '2023-12-31', text: 'Ergebnisübernahme', zeilen: ergebnisZeilen };
    expect(() => buchungen.erstellen(eingabe, 'migration', 'ergebnis')).toThrow(JahrGesperrtFehler);
    const b = buchungen.erstellen(eingabe, 'migration', 'ergebnis', { sperreUmgehen: true });
    expect(b).toMatchObject({ jahr: 2023, herkunft: 'migration', abschlussSchritt: 'ergebnis' });
    expect(jahre.hole(2023)?.status).toBe('abgeschlossen');
    expect(leseProtokoll(db, 2023).map((p) => p.aktion)).toEqual(['erstellt', 'migriert']);
    expect(jahre.istGesperrt(2023)).toBe(true);
  });

  it('loeschenAbschlussbuchung lehnt normale Buchungen ab und umgeht die Sperre nur auf Wunsch', () => {
    const db = testDb();
    const jahre = new Geschaeftsjahre(db);
    const buchungen = new Buchungen(db, jahre);
    const normal = buchungen.erstellen({ art: 'einfach', datum: '2025-02-28', text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 3490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
    expect(() => buchungen.loeschenAbschlussbuchung(normal.id)).toThrow(ValidierungsFehler);
    const ergebnis = buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'Abschluss', zeilen: ergebnisZeilen }, 'migration', 'ergebnis', { sperreUmgehen: true });
    jahre.abschliessen(2025);
    expect(() => buchungen.loeschenAbschlussbuchung(ergebnis.id)).toThrow(JahrGesperrtFehler);
    buchungen.loeschenAbschlussbuchung(ergebnis.id, { sperreUmgehen: true });
    expect(buchungen.liste({ jahr: 2025, abschlussSchritt: 'ergebnis' })).toEqual([]);
    expect(leseProtokoll(db, 2025).some((p) => p.buchungId === ergebnis.id && p.aktion === 'geloescht')).toBe(true);
  });

  it('die Ergebnisübernahme lässt sich in gesperrten Jahren wiederholen', () => {
    const db = testDb();
    const jahre = new Geschaeftsjahre(db);
    const buchungen = new Buchungen(db, jahre);
    const abschluss = new Abschluss(db, jahre, buchungen, new Anlagen(db, jahre));
    buchungen.erstellen({ art: 'manuell', datum: '2024-05-02', text: 'Bankgebühren Archiv', zeilen: [
      { konto: '4970', seite: 'soll', betragCent: 3490, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1200', seite: 'haben', betragCent: 3490, steuerschluessel: null, erzeugtDurchSteuer: false },
    ] }, 'migration');
    jahre.abschliessen(2024);
    abschluss.uebernehmenMigriert(2024);
    jahre.abschliessen(2025);
    expect(() => abschluss.uebernehmenMigriert(2024)).not.toThrow();
    expect(buchungen.liste({ jahr: 2024, abschlussSchritt: 'ergebnis' })).toHaveLength(1);
    expect(buchungen.liste({ jahr: 2025, abschlussSchritt: 'verwendung' })).toHaveLength(1);
  });
});
