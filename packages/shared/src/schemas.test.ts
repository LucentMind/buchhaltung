import { describe, expect, it } from 'vitest';
import { SKR03_VORBELEGT, istGuvKonto, kontoTypVorschlag } from './konten';
import { VORLAGEN_VORBELEGT } from './vorlagen';
import { STEUERSCHLUESSEL, steuerschluesselNachCode } from './steuerschluessel';
import { AnlageEingabeSchema, BankimportProfilEingabeSchema, BankimportUebernehmenSchema, BuchungEingabeSchema, EinfacheBuchungEingabeSchema, EinstellungenSchema, EntsperrenEingabeSchema, KontoNummerSchema, VorlageEingabeSchema } from './schemas';

describe('Konten', () => {
  it('enthält alle Konten aus dem Excel-Archiv als aktive Konten', () => {
    const aktive = SKR03_VORBELEGT.filter((k) => k.aktiv).map((k) => k.nummer);
    for (const n of ['0027', '0490', '0800', '0867', '0868', '1000', '1200', '1360', '1576', '1770', '1780', '1790', '4360', '4380', '4390', '4830', '4840', '4950', '4957', '4970']) {
      expect(aktive, `Konto ${n}`).toContain(n);
    }
  });
  it('hat eindeutige vierstellige Nummern', () => {
    const nummern = SKR03_VORBELEGT.map((k) => k.nummer);
    expect(new Set(nummern).size).toBe(nummern.length);
    for (const n of nummern) expect(n).toMatch(/^\d{4}$/);
  });
  it('kennt GuV-Konten', () => {
    expect(istGuvKonto('aufwand')).toBe(true);
    expect(istGuvKonto('ertrag')).toBe(true);
    expect(istGuvKonto('aktiv')).toBe(false);
    expect(istGuvKonto('steuer')).toBe(false);
    expect(istGuvKonto('eigenkapital_ergebnis')).toBe(false);
  });
  it('kontoTypVorschlag schätzt den Typ nach Kontenklasse', () => {
    expect(kontoTypVorschlag('0490')).toBe('aktiv');
    expect(kontoTypVorschlag('0800')).toBe('passiv');
    expect(kontoTypVorschlag('0955')).toBe('passiv');
    expect(kontoTypVorschlag('1200')).toBe('aktiv');
    expect(kontoTypVorschlag('1576')).toBe('steuer');
    expect(kontoTypVorschlag('1600')).toBe('passiv');
    expect(kontoTypVorschlag('1776')).toBe('steuer');
    expect(kontoTypVorschlag('2650')).toBe('ertrag');
    expect(kontoTypVorschlag('3400')).toBe('aufwand');
    expect(kontoTypVorschlag('4970')).toBe('aufwand');
    expect(kontoTypVorschlag('8400')).toBe('ertrag');
    expect(kontoTypVorschlag('9000')).toBe('passiv');
  });
  it('die vorbelegten Konten entsprechen dem Typvorschlag', () => {
    for (const k of SKR03_VORBELEGT) {
      if (k.typ === 'eigenkapital_ergebnis') continue;
      expect(kontoTypVorschlag(k.nummer), k.nummer).toBe(k.typ);
    }
  });
});

describe('Steuerschlüssel', () => {
  it('verweist nur auf vorbelegte Konten', () => {
    const nummern = new Set(SKR03_VORBELEGT.map((k) => k.nummer));
    for (const s of STEUERSCHLUESSEL) {
      if (s.steuerkonto) expect(nummern.has(s.steuerkonto), s.code).toBe(true);
    }
  });
  it('findet nach Code und wirft bei unbekanntem', () => {
    expect(steuerschluesselNachCode('VST19')).toMatchObject({ satzProzent: 19, steuerkonto: '1576' });
    expect(steuerschluesselNachCode('UST19')).toMatchObject({ satzProzent: 19, steuerkonto: '1776' });
    expect(steuerschluesselNachCode('KEIN')).toMatchObject({ satzProzent: 0, steuerkonto: null });
    // @ts-expect-error absichtlich falscher Code
    expect(() => steuerschluesselNachCode('XYZ')).toThrow(/Unbekannter Steuerschlüssel/);
  });
});

describe('Schemas', () => {
  it('akzeptiert eine einfache Buchung', () => {
    const r = BuchungEingabeSchema.safeParse({
      art: 'einfach',
      datum: '2025-03-31',
      text: 'Bankgebühren',
      richtung: 'ausgabe',
      bruttoCent: 3490,
      finanzkonto: '1200',
      gegenkonto: '4970',
      steuerschluessel: 'KEIN',
    });
    expect(r.success).toBe(true);
  });
  it('lehnt ungültiges Datum und Float-Betrag ab', () => {
    const basis = { art: 'einfach', text: 'x', richtung: 'ausgabe', finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' };
    expect(BuchungEingabeSchema.safeParse({ ...basis, datum: '2023-02-30', bruttoCent: 100 }).success).toBe(false);
    expect(BuchungEingabeSchema.safeParse({ ...basis, datum: '2023-02-28', bruttoCent: 10.5 }).success).toBe(false);
    expect(BuchungEingabeSchema.safeParse({ ...basis, datum: '2023-02-28', bruttoCent: 0 }).success).toBe(false);
  });
  it('verlangt bei manueller Buchung mindestens zwei Zeilen', () => {
    const r = BuchungEingabeSchema.safeParse({
      art: 'manuell',
      datum: '2025-01-02',
      text: 'Geldtransit',
      zeilen: [{ konto: '1360', seite: 'soll', betragCent: 100 }],
    });
    expect(r.success).toBe(false);
  });
  it('prüft Kontonummern und Entsperren-Eingabe', () => {
    expect(KontoNummerSchema.safeParse('0800').success).toBe(true);
    expect(KontoNummerSchema.safeParse('800').success).toBe(false);
    expect(EntsperrenEingabeSchema.safeParse({ begruendung: 'Beleg nachgereicht', bestaetigung: 2023 }).success).toBe(true);
    expect(EntsperrenEingabeSchema.safeParse({ begruendung: 'kurz', bestaetigung: 2023 }).success).toBe(false);
  });
});

describe('Plan-B-Schemas', () => {
  it('Anlage: Startbuchwert und Startjahr nur zusammen', () => {
    const basis = { bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2025-03-10', anschaffungCent: 120_000, nutzungsdauerMonate: 36, methode: 'linear' };
    expect(AnlageEingabeSchema.parse(basis)).toMatchObject({ restwertCent: 0, abgangDatum: null, buchwertStartCent: null, buchwertStartJahr: null });
    expect(AnlageEingabeSchema.safeParse({ ...basis, buchwertStartCent: 5000 }).success).toBe(false);
    expect(AnlageEingabeSchema.safeParse({ ...basis, buchwertStartCent: 5000, buchwertStartJahr: 2025 }).success).toBe(true);
    expect(AnlageEingabeSchema.safeParse({ ...basis, methode: 'degressiv' }).success).toBe(false);
  });

  it('Vorlage: Regex wird geprüft, Defaults gesetzt', () => {
    const v = VorlageEingabeSchema.parse({ name: 'Bankgebühren', gegenkonto: '4970', richtung: 'ausgabe' });
    expect(v).toMatchObject({ textMuster: '', finanzkonto: '1200', steuerschluessel: 'KEIN', importRegex: null });
    expect(VorlageEingabeSchema.safeParse({ name: 'x', gegenkonto: '4970', richtung: 'ausgabe', importRegex: '(' }).success).toBe(false);
    expect(VorlageEingabeSchema.safeParse({ name: 'x', gegenkonto: '4970', richtung: 'ausgabe', importRegex: 'bankgeb|entgelt' }).success).toBe(true);
  });

  it('Bankimport-Profil: Trennzeichen und Formate sind Aufzählungen', () => {
    const p = BankimportProfilEingabeSchema.parse({ name: 'Bank', trennzeichen: ';', kodierung: 'utf-8', spalteDatum: 'Buchungstag', spalteBetrag: 'Betrag', spalteText: 'Verwendungszweck', datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',' });
    expect(p).toMatchObject({ finanzkonto: '1200', kopfzeilenUeberspringen: 0, spalteEmpfaenger: null, spalteSaldo: null });
    expect(BankimportProfilEingabeSchema.safeParse({ name: 'Bank', trennzeichen: '|', kodierung: 'utf-8', spalteDatum: 'a', spalteBetrag: 'b', spalteText: 'c', datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',' }).success).toBe(false);
  });

  it('Bankimport-Übernahme: Betrag darf nicht null sein', () => {
    const ok = BankimportUebernehmenSchema.parse({ profilId: 1, zeilen: [{ datum: '2025-02-28', betragCent: -3490, text: 'Bankgebühren', gegenkonto: '4970', aktion: 'buchen' }] });
    expect(ok.zeilen[0]).toMatchObject({ steuerschluessel: 'KEIN', vorlageId: null });
    expect(ok.saldo).toBeNull();
    expect(BankimportUebernehmenSchema.safeParse({ profilId: 1, zeilen: [{ datum: '2025-02-28', betragCent: 0, text: 'x', aktion: 'buchen' }] }).success).toBe(false);
  });

  it('Einstellungen haben Defaults; einfache Buchung kennt vorlageId', () => {
    expect(EinstellungenSchema.parse({})).toEqual({ hebesatzProzent: 0, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: null });
    const b = EinfacheBuchungEingabeSchema.parse({ art: 'einfach', datum: '2025-01-31', text: 'x', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: 3 });
    expect(b.vorlageId).toBe(3);
  });
});

describe('Vorlagen-Regex', () => {
  it('alle vorbelegten Import-Regex sind gültige Regulärausdrücke', () => {
    for (const v of VORLAGEN_VORBELEGT) {
      if (v.importRegex === null) continue;
      expect(() => new RegExp(v.importRegex as string, 'i'), v.name).not.toThrow();
    }
  });
  it('IHK-Vorlage erkennt „IHK“ als eigenes Wort im Verwendungszweck', () => {
    const ihk = VORLAGEN_VORBELEGT.find((v) => v.name === 'IHK-Beitrag');
    expect(ihk?.importRegex).not.toBeNull();
    expect(new RegExp(ihk!.importRegex as string, 'i').test('IHK Beitrag 2025')).toBe(true);
  });
  it('Auslagenerstattung erkennt den Verwendungszweck nur bei der Bank-Vorlage', () => {
    const bank = VORLAGEN_VORBELEGT.find((v) => v.name === 'Auslagenerstattung (Bank)');
    expect(new RegExp(bank!.importRegex as string, 'i').test('Max Muster Auslagen Oktober')).toBe(true);
    expect(VORLAGEN_VORBELEGT.find((v) => v.name === 'Auslagenerstattung (Kasse)')?.importRegex).toBeNull();
  });
  it('Bankgebühren-Vorlage erkennt Kontoführungsentgelt', () => {
    const bank = VORLAGEN_VORBELEGT.find((v) => v.name === 'Bankgebühren');
    expect(bank?.importRegex).not.toBeNull();
    expect(new RegExp(bank!.importRegex as string, 'i').test('Kontoführungsentgelt')).toBe(true);
  });
});
