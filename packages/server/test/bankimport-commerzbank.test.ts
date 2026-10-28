import type { BankimportProfilEingabe } from '@buchhaltung/shared';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Bankimport } from '../src/dienste/bankimport';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { saldoBis } from '../src/dienste/salden';
import { testDb } from './helfer';

const FIXTURE = readFileSync(fileURLToPath(new URL('./fixtures/bank-beispiel.csv', import.meta.url)));
const profil: BankimportProfilEingabe = {
  name: 'Commerzbank', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0,
  spalteDatum: 'Buchungstag', spalteBetrag: 'Betrag', spalteText: 'Buchungstext', spalteEmpfaenger: 'Empfänger', spalteSender: 'Sender', spalteZweck: 'Verwendungszweck',
  spalteSaldo: null, datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',',
};

function aufbau() {
  const db = testDb();
  const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
  const bankimport = new Bankimport(db, buchungen);
  return { db, buchungen, bankimport, profilId: bankimport.profilErstellen(profil).id };
}

describe('Bank-Import im Commerzbank-Format', () => {
  it('Vorschau: Texte, Entgelte und Vorschläge aus Vorlage, Historie und Land', () => {
    const { buchungen, bankimport, profilId } = aufbau();
    buchungen.erstellen({ art: 'einfach', datum: '2025-09-22', text: 'Beispiel Software GmbH, Rechnung R-00001', richtung: 'einnahme', bruttoCent: 119_000, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
    const v = bankimport.vorschau(FIXTURE, profilId);
    expect(v.map((z) => [z.datum, z.betragCent, z.text, z.entgeltCent, z.vorschlag && [z.vorschlag.quelle, z.vorschlag.gegenkonto, z.vorschlag.steuerschluessel]])).toEqual([
      ['2026-10-14', -1827, 'CLOUDABO* TEAM SUB, SAN FRANCISC', 27, ['land', null, 'RC19_DRITT']],
      ['2026-09-30', -2180, 'Kontoführung', 0, ['vorlage', '4970', 'KEIN']],
      ['2026-09-14', -41_270, 'TEXTKI *PLUS SUBSCR, DUBLIN IE', 0, ['land', null, 'RC19_EU']],
      ['2026-09-14', -1827, 'CLOUDABO* TEAM SUB, SAN FRANCISC', 27, ['land', null, 'RC19_DRITT']],
      ['2026-08-03', -16_648, 'Webhost Online Ser · WH0000TEST000001', 0, null],
      ['2026-07-15', 238_000, 'Beispiel Software GmbH · R-00002, R-00003', 0, ['historie', '8400', 'UST19']],
      ['2026-01-29', -10_490, 'VERSANDHAUS EU S.A R.L., NIEDERLASSUNG DEUTSCHLAND · 302-0000000-0000001 Versandhaus.de 1ABCDEFGH2IJK3', 0, null],
      ['2026-01-26', -38_561, 'LERNPORTAL, MOUNTAIN VIEW US', 561, ['land', null, 'RC19_DRITT']],
    ]);
    expect(v.every((z) => z.fehler === null && !z.duplikat)).toBe(true);
    expect(v[0]!.notiz).toContain('Karte Nr. 4111');
  });

  it('Übernahme mit Reverse Charge und Entgelt; danach Historie und Duplikate', () => {
    const { db, buchungen, bankimport, profilId } = aufbau();
    const v = bankimport.vorschau(FIXTURE, profilId);
    const cloud = v[0]!;
    const lernportal = v[7]!;
    const manuell = buchungen.erstellen({ art: 'einfach', datum: '2026-09-30', text: 'Kontoführung September', richtung: 'ausgabe', bruttoCent: 2180, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
    const zeile = (z: typeof cloud, gegenkonto: string) => ({ datum: z.datum!, betragCent: z.betragCent!, text: z.text, entgeltCent: z.entgeltCent, notiz: z.notiz, gegenkonto, steuerschluessel: 'RC19_DRITT' as const, vorlageId: null, aktion: 'buchen' as const });
    expect(bankimport.uebernehmen({ profilId, saldo: null, zeilen: [zeile(cloud, '4806'), zeile(lernportal, '4945')] })).toMatchObject({ gebucht: 2 });

    const gebucht = buchungen.liste({ herkunft: 'bankimport' });
    const zeilenVon = (text: string) => gebucht.find((b) => b.text === text)!.zeilen.map((z) => [z.konto, z.seite, z.betragCent]).sort();
    expect(zeilenVon('LERNPORTAL, MOUNTAIN VIEW US')).toEqual([['1200', 'haben', 38_561], ['1577', 'soll', 7220], ['1787', 'haben', 7220], ['4945', 'soll', 38_000], ['4970', 'soll', 561]]);
    expect(gebucht.find((b) => b.text.startsWith('CLOUDABO'))!.notiz).toContain('Entgelt Auslandseinsatz: 0,27 EUR');
    expect(saldoBis(db, '1200', '2026-12-31')).toBe(-1827 - 38_561 - 2180);

    const erneut = bankimport.vorschau(FIXTURE, profilId);
    expect(erneut[0]).toMatchObject({ duplikat: true });
    expect(erneut[3]!.vorschlag).toMatchObject({ quelle: 'historie', gegenkonto: '4806', steuerschluessel: 'RC19_DRITT' });
    expect(erneut[1]).toMatchObject({ duplikat: false, moeglichesDuplikat: manuell.belegnummer });
  });
});
