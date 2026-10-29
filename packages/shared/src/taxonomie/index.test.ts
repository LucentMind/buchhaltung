import { describe, expect, it } from 'vitest';
import { SKR03_VORBELEGT } from '../konten';
import { GUV_ERGEBNIS_POSITION, JAHRESERGEBNIS_POSITION, STEUER_HABEN_POSITION, TAXONOMIE_VERSIONEN, sucheTaxonomie, taxonomieAuszug, taxonomiePosition, taxonomieVorschlag } from './index';

describe('Taxonomie-Auszug', () => {
  it('enthält beide Versionen mit den Wurzeln und Mussfeldern', () => {
    for (const v of TAXONOMIE_VERSIONEN) {
      const a = taxonomieAuszug(v);
      expect(a.positionen.length).toBeGreaterThan(500);
      expect(taxonomiePosition(a, 'bs.ass')).toMatchObject({ teil: 'bilanz', saldo: 'debit', kennzeichen: 'summenmuss', oberposition: null });
      expect(taxonomiePosition(a, 'bs.eqLiab')).toMatchObject({ saldo: 'credit', oberposition: null });
      expect(taxonomiePosition(a, GUV_ERGEBNIS_POSITION)).toMatchObject({ teil: 'guv' });
      // 6.8 führt Kasse als „Mussfeld, Kontennachweis erwünscht“; 6.9 kennt dieses Kennzeichen nicht mehr.
      const kasseKennzeichen = v === '6.8' ? 'mussKontennachweis' : 'muss';
      expect(taxonomiePosition(a, 'bs.ass.currAss.cashEquiv.cash')).toMatchObject({ kennzeichen: kasseKennzeichen, oberposition: 'bs.ass.currAss.cashEquiv' });
      expect(taxonomiePosition(a, JAHRESERGEBNIS_POSITION)).toBeDefined();
      expect(taxonomiePosition(a, STEUER_HABEN_POSITION)).toBeDefined();
    }
    expect(() => taxonomieAuszug('6.1')).toThrow(/6.1/);
  });

  it('jede Oberposition liegt im Auszug', () => {
    for (const v of TAXONOMIE_VERSIONEN) {
      const a = taxonomieAuszug(v);
      for (const p of a.positionen) if (p.oberposition) expect(taxonomiePosition(a, p.oberposition), p.name).toBeDefined();
    }
  });

  it('jeder Vorschlag für vorbelegte Konten und SKR03-Bereiche existiert in beiden Versionen', () => {
    const nummern = [...SKR03_VORBELEGT.map((k) => [k.nummer, k.typ] as const)];
    for (const v of TAXONOMIE_VERSIONEN) {
      const a = taxonomieAuszug(v);
      for (const [nummer, typ] of nummern) {
        const vorschlag = taxonomieVorschlag(nummer, typ);
        if (nummer === '9990') expect(vorschlag).toBeNull();
        else expect(vorschlag && taxonomiePosition(a, vorschlag), `${nummer} → ${vorschlag}`).toBeDefined();
      }
      for (let n = 0; n <= 8999; n += 7) {
        const nummer = String(n).padStart(4, '0');
        for (const typ of ['aktiv', 'passiv', 'aufwand', 'ertrag', 'steuer'] as const) {
          const vorschlag = taxonomieVorschlag(nummer, typ);
          if (vorschlag) expect(taxonomiePosition(a, vorschlag), `${nummer}/${typ} → ${vorschlag}`).toBeDefined();
        }
      }
    }
  });

  it('kein Vorschlag liegt auf einer Oberposition, deren Unterpositionen in der XBRL-Datei stehen', () => {
    // Steht eine Unterposition (auch als NIL-Mussfeld) in der Datei, errechnet eBilanz-Online die Oberposition daraus neu.
    const ausgegeben = new Set(['muss', 'mussKontennachweis', 'summenmuss']);
    const nummern = [...SKR03_VORBELEGT.map((k) => [k.nummer, k.typ] as const)];
    for (let n = 0; n <= 8999; n += 7) for (const typ of ['aktiv', 'passiv', 'aufwand', 'ertrag', 'steuer'] as const) nummern.push([String(n).padStart(4, '0'), typ]);
    for (const v of TAXONOMIE_VERSIONEN) {
      const a = taxonomieAuszug(v);
      for (const [nummer, typ] of nummern) {
        const vorschlag = taxonomieVorschlag(nummer, typ);
        if (!vorschlag) continue;
        const kinder = a.positionen.filter((p) => p.oberposition === vorschlag && p.kennzeichen && ausgegeben.has(p.kennzeichen)).map((p) => p.name);
        expect(kinder, `${v}: ${nummer}/${typ} → ${vorschlag}`).toEqual([]);
      }
    }
  });

  it('ordnet die Kernkonten wie erwartet zu', () => {
    expect(taxonomieVorschlag('1200', 'aktiv')).toBe('bs.ass.currAss.cashEquiv.bank');
    expect(taxonomieVorschlag('1400', 'aktiv')).toBe('bs.ass.currAss.receiv.trade.other');
    expect(taxonomieVorschlag('1450', 'aktiv')).toBe('bs.ass.currAss.receiv.trade.other');
    expect(taxonomieVorschlag('1600', 'passiv')).toBe('bs.eqLiab.liab.trade.genOther');
    expect(taxonomieVorschlag('0868', 'eigenkapital_ergebnis')).toBe('bs.eqLiab.equity.retainedEarnings');
    expect(taxonomieVorschlag('8400', 'ertrag')).toBe('is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.generalRateVAT');
    expect(taxonomieVorschlag('1776', 'steuer')).toBe('bs.ass.currAss.receiv.other.vat');
    expect(taxonomieVorschlag('1700', 'passiv')).toBe('bs.eqLiab.liab.other.other');
    expect(taxonomieVorschlag('4806', 'aufwand')).toBe('is.netIncome.regular.operatingTC.otherCost.miscellaneous');
    expect(taxonomieVorschlag('4830', 'aufwand')).toBe('is.netIncome.regular.operatingTC.deprAmort.fixAss.tan.other');
  });

  it('sucht nach Name und Bezeichnung', () => {
    const a = taxonomieAuszug('6.9');
    const t = sucheTaxonomie(a, 'Guthaben bei Kreditinstituten');
    expect(t.map((p) => p.name)).toContain('bs.ass.currAss.cashEquiv.bank');
    expect(sucheTaxonomie(a, 'bs.', 5)).toHaveLength(5);
  });
});
