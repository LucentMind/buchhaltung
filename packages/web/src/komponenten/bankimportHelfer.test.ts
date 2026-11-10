import { describe, expect, it } from 'vitest';
import type { VorschauZeile } from '../api/hooks';
import { hinweisText, klaerungenMitKontoBuchen, vorbelegung, zuUebernahme, type ZeilenAuswahl } from './bankimportHelfer';

const zeile = (z: Partial<VorschauZeile> & Pick<VorschauZeile, 'nr'>): VorschauZeile => ({
  datum: null, betragCent: null, text: '', saldoCent: null, gegenpartei: '', entgeltCent: 0, notiz: '', vorschlag: null, duplikat: false, moeglichesDuplikat: null, fehler: null, ...z,
});

const vorschau: VorschauZeile[] = [
  zeile({ nr: 1, datum: '2025-02-28', betragCent: -3490, text: 'Beispielbank Entgelt', saldoCent: 401_234, vorschlag: { quelle: 'vorlage', vorlageId: 1, name: 'Bankgebühren', gegenkonto: '4970', steuerschluessel: 'KEIN' } }),
  zeile({ nr: 2, datum: '2025-03-15', betragCent: 119_000, text: 'Kunde Rechnung', saldoCent: 520_234 }),
  zeile({ nr: 3, datum: '2025-03-31', betragCent: -5999, text: 'Beispielshop', saldoCent: 514_235, duplikat: true }),
  zeile({ nr: 4, text: 'kaputt', fehler: 'Ungültiges Datum' }),
];

describe('vorbelegung', () => {
  it('setzt Aktionen nach Vorschlag, Duplikat und Fehler', () => {
    expect(vorbelegung(vorschau)).toEqual([
      { nr: 1, aktion: 'buchen', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: 1 },
      { nr: 2, aktion: 'klaerung', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null },
      { nr: 3, aktion: 'ueberspringen', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null },
      { nr: 4, aktion: 'ueberspringen', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null },
    ]);
  });

  it('mögliches Duplikat wird zur Klärung vorbelegt und behält den Vorschlag', () => {
    const z = zeile({ nr: 1, datum: '2025-02-05', betragCent: -890, text: 'Kontoführungsentgelt', vorschlag: { quelle: 'vorlage', vorlageId: 1, name: 'Bankgebühren', gegenkonto: '4970', steuerschluessel: 'KEIN' }, moeglichesDuplikat: '2025-02-003' });
    expect(vorbelegung([z])).toEqual([{ nr: 1, aktion: 'klaerung', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: 1 }]);
  });
});

describe('zuUebernahme', () => {
  it('baut die Anfrage ohne Fehlerzeilen und mit letztem Saldo', () => {
    const auswahl = vorbelegung(vorschau);
    auswahl[1] = { ...auswahl[1]!, aktion: 'buchen', gegenkonto: '8400', steuerschluessel: 'UST19' };
    const u = zuUebernahme(vorschau, auswahl, 5, true);
    expect(u.profilId).toBe(5);
    expect(u.zeilen).toHaveLength(3);
    expect(u.zeilen[1]).toEqual({ datum: '2025-03-15', betragCent: 119_000, text: 'Kunde Rechnung', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null, aktion: 'buchen', entgeltCent: 0 });
    expect(u.zeilen[2]).toMatchObject({ aktion: 'ueberspringen', gegenkonto: null });
    expect(u.saldo).toEqual({ datum: '2025-03-31', saldoCent: 514_235 });
    expect(zuUebernahme(vorschau, auswahl, 5, false).saldo).toBeNull();
  });

  it('sendet ein gewähltes Projekt nur bei Erfolgskonten; ohne Wahl entscheidet die Vorlage', () => {
    const auswahl = vorbelegung(vorschau);
    const guv = new Set(['4970', '8400']);
    expect(zuUebernahme(vorschau, auswahl, 5, false, guv).zeilen[0]).not.toHaveProperty('projektId');
    auswahl[0] = { ...auswahl[0]!, projektId: 3 };
    auswahl[1] = { ...auswahl[1]!, aktion: 'buchen', gegenkonto: '1360', projektId: 3 };
    const u = zuUebernahme(vorschau, auswahl, 5, false, guv);
    expect(u.zeilen[0]).toMatchObject({ projektId: 3 });
    expect(u.zeilen[1]).not.toHaveProperty('projektId');
    auswahl[0] = { ...auswahl[0]!, projektId: null };
    expect(zuUebernahme(vorschau, auswahl, 5, false, guv).zeilen[0]).toMatchObject({ projektId: null });
  });

  it('lässt Zeilen mit Lesefehler weg, auch wenn Datum und Betrag 0 vorhanden sind', () => {
    const mitNullbetrag: VorschauZeile[] = [
      ...vorschau,
      zeile({ nr: 5, datum: '2025-04-01', betragCent: 0, text: 'Nullbuchung', saldoCent: null, fehler: 'Betrag ist null' }),
    ];
    const auswahl: ZeilenAuswahl[] = [
      ...vorbelegung(vorschau),
      { nr: 5, aktion: 'ueberspringen', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null },
    ];
    const u = zuUebernahme(mitNullbetrag, auswahl, 5, false);
    expect(u.zeilen.map((z) => z.text)).not.toContain('Nullbuchung');
    expect(u.zeilen).toHaveLength(3);
  });

  it('nimmt bei absteigend sortierter Datei den Tagesendsaldo des letzten Datums', () => {
    const absteigend: VorschauZeile[] = [
      zeile({ nr: 1, datum: '2025-03-31', betragCent: -2_000, text: 'Später am Tag', saldoCent: 508_000 }),
      zeile({ nr: 2, datum: '2025-03-31', betragCent: 10_000, text: 'Früher am Tag', saldoCent: 510_000 }),
      zeile({ nr: 3, datum: '2025-03-15', betragCent: 500_000, text: 'Vortag', saldoCent: 500_000 }),
    ];
    const u = zuUebernahme(absteigend, vorbelegung(absteigend), 5, true);
    expect(u.saldo).toEqual({ datum: '2025-03-31', saldoCent: 508_000 });
  });

  it('nimmt bei aufsteigend sortierter Datei mit mehreren Zeilen am letzten Datum den Tagesendsaldo', () => {
    const aufsteigend: VorschauZeile[] = [
      zeile({ nr: 1, datum: '2025-03-31', betragCent: 10_000, text: 'Früher am Tag', saldoCent: 510_000 }),
      zeile({ nr: 2, datum: '2025-03-31', betragCent: -2_000, text: 'Später am Tag', saldoCent: 508_000 }),
    ];
    expect(zuUebernahme(aufsteigend, vorbelegung(aufsteigend), 5, true).saldo).toEqual({ datum: '2025-03-31', saldoCent: 508_000 });
  });
});

describe('Vorschläge ohne Konto, Entgelt, Notiz und Hinweise', () => {
  const land = zeile({ nr: 1, datum: '2026-01-26', betragCent: -38_561, text: 'LERNPORTAL, MOUNTAIN VIEW US', entgeltCent: 561, notiz: 'LERNPORTAL … Entgelt Auslandseinsatz: 5,61 EUR', vorschlag: { quelle: 'land', vorlageId: null, name: 'Land US', gegenkonto: null, steuerschluessel: 'RC19_DRITT' } });
  const historie = zeile({ nr: 2, datum: '2026-07-15', betragCent: 238_000, text: 'Beispiel Software GmbH · R-00002', vorschlag: { quelle: 'historie', vorlageId: null, name: 'wie Beleg 2025-09-001', gegenkonto: '8400', steuerschluessel: 'UST19' }, moeglichesDuplikat: '2026-07-003' });

  it('Länderkürzel: Klärung mit vorbelegtem Steuerschlüssel; Historie mit möglichem Duplikat: Klärung mit Vorschlag', () => {
    expect(vorbelegung([land, historie])).toEqual([
      { nr: 1, aktion: 'klaerung', gegenkonto: '', steuerschluessel: 'RC19_DRITT', vorlageId: null },
      { nr: 2, aktion: 'klaerung', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null },
    ]);
  });

  it('gibt Entgelt und Notiz an die Übernahme weiter', () => {
    const auswahl: ZeilenAuswahl[] = [{ nr: 1, aktion: 'buchen', gegenkonto: '4945', steuerschluessel: 'RC19_DRITT', vorlageId: null }];
    expect(zuUebernahme([land], auswahl, 1, false).zeilen[0]).toMatchObject({ entgeltCent: 561, notiz: 'LERNPORTAL … Entgelt Auslandseinsatz: 5,61 EUR' });
  });

  it('Hinweistext nennt Quelle, Entgelt und möglichen Duplikat', () => {
    expect(hinweisText(land)).toBe('Land US: RC19_DRITT · davon Entgelt 5,61 € → 4970');
    expect(hinweisText(historie)).toBe('wie Beleg 2025-09-001 · ähnlich Beleg 2026-07-003');
    expect(hinweisText(vorschau[0]!)).toBe('Vorlage Bankgebühren');
    expect(hinweisText(vorschau[2]!)).toBe('bereits gebucht');
    expect(hinweisText(vorschau[3]!)).toBe('Ungültiges Datum');
  });
});

describe('Rechnungsvorschlag', () => {
  const mitRechnung = (stufe: 'sicher' | 'wahrscheinlich'): VorschauZeile => ({
    nr: 1, datum: '2026-11-10', betragCent: 154_700, text: 'KUNDENFIRMA R-00012', saldoCent: null, gegenpartei: 'KUNDENFIRMA', entgeltCent: 0, notiz: '', duplikat: false, moeglichesDuplikat: null, fehler: null,
    vorschlag: { quelle: 'rechnung', vorlageId: null, name: 'Zahlung zu R-00012', gegenkonto: '1400', steuerschluessel: 'KEIN', rechnung: { stufe, kundeId: 1, teile: [{ rechnungId: 7, nummer: 'R-00012', betragCent: 154_700 }], gruende: [] } },
  });

  it('sicherer Rechnungsvorschlag wird gebucht und trägt Kunde und Rechnungen', () => {
    const v = [mitRechnung('sicher')];
    const a = vorbelegung(v);
    expect(a[0]).toMatchObject({ aktion: 'buchen', gegenkonto: '1400' });
    expect(zuUebernahme(v, a, 1, false).zeilen[0]).toMatchObject({ kundeId: 1, rechnungen: [{ rechnungId: 7, betragCent: 154_700 }] });
  });

  it('wahrscheinlicher Rechnungsvorschlag wartet auf Bestätigung', () => {
    const v = [mitRechnung('wahrscheinlich')];
    const a = vorbelegung(v);
    expect(a[0]).toMatchObject({ aktion: 'klaerung', gegenkonto: '1400' });
    expect(zuUebernahme(v, a, 1, false).zeilen[0]).not.toHaveProperty('rechnungen');
  });

  it('Kunde mit offenen Rechnungen ohne Treffer: Klärung mit Hinweis, „Zeilen mit Konto buchen“ bucht nicht', () => {
    const z = zeile({ nr: 1, datum: '2026-11-20', betragCent: 50_000, text: 'KUNDENFIRMA GMBH Teilzahlung', vorschlag: { quelle: 'kunde', vorlageId: null, name: 'Kunde mit offenen Rechnungen – Zahlung zuordnen', gegenkonto: null, steuerschluessel: 'KEIN', kundeId: 1 } });
    const a = vorbelegung([z]);
    expect(a).toEqual([{ nr: 1, aktion: 'klaerung', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null }]);
    expect(hinweisText(z)).toBe('Kunde mit offenen Rechnungen – Zahlung zuordnen');
    expect(klaerungenMitKontoBuchen([z], [{ ...a[0]!, gegenkonto: '8400' }])[0]!.aktion).toBe('klaerung');
  });
});

describe('klaerungenMitKontoBuchen', () => {
  it('schaltet Klärungszeilen mit Konto auf buchen, lässt mögliche Duplikate in der Klärung', () => {
    const v = [
      zeile({ nr: 1, vorschlag: { quelle: 'vorlage', vorlageId: 1, name: 'Bankgebühren', gegenkonto: '4970', steuerschluessel: 'KEIN' } }),
      zeile({ nr: 2, moeglichesDuplikat: '2025-02-003', vorschlag: { quelle: 'vorlage', vorlageId: 1, name: 'Bankgebühren', gegenkonto: '4970', steuerschluessel: 'KEIN' } }),
      zeile({ nr: 3 }),
      zeile({ nr: 4, vorschlag: { quelle: 'rechnung', vorlageId: null, name: 'Zahlung zu R-00012', gegenkonto: '1400', steuerschluessel: 'KEIN', rechnung: { stufe: 'wahrscheinlich', kundeId: 1, teile: [{ rechnungId: 7, nummer: 'R-00012', betragCent: 100 }], gruende: [] } } }),
    ];
    const auswahl: ZeilenAuswahl[] = [
      { nr: 1, aktion: 'klaerung', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: 1 },
      { nr: 2, aktion: 'klaerung', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: 1 },
      { nr: 3, aktion: 'klaerung', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null },
      { nr: 4, aktion: 'klaerung', gegenkonto: '1400', steuerschluessel: 'KEIN', vorlageId: null },
    ];
    expect(klaerungenMitKontoBuchen(v, auswahl).map((a) => a.aktion)).toEqual(['buchen', 'klaerung', 'klaerung', 'klaerung']);
  });
});
