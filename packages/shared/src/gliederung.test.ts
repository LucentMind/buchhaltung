import { describe, expect, it } from 'vitest';
import { bilanzGliederung, bilanzPosten, guvGliederung, guvPosten, type KontoSaldo } from './gliederung';

const s = (konto: string, typ: KontoSaldo['typ'], saldoCent: number, name = konto): KontoSaldo => ({ konto, name, typ, saldoCent });

describe('bilanzPosten', () => {
  it('ordnet nach Typ und SKR03-Bereich zu', () => {
    expect(bilanzPosten(s('0490', 'aktiv', 1))).toBe('AV');
    expect(bilanzPosten(s('1200', 'aktiv', 1))).toBe('UV');
    expect(bilanzPosten(s('0800', 'passiv', -1))).toBe('EK');
    expect(bilanzPosten(s('0955', 'passiv', -1))).toBe('RST');
    expect(bilanzPosten(s('1600', 'passiv', -1))).toBe('VERB');
    expect(bilanzPosten(s('1576', 'steuer', 1345))).toBe('UV');
    expect(bilanzPosten(s('1790', 'steuer', -2257))).toBe('VERB');
    expect(bilanzPosten(s('0868', 'eigenkapital_ergebnis', 1))).toBe('EK');
    expect(bilanzPosten(s('9990', 'eigenkapital_ergebnis', 1))).toBe('SAMMEL');
    expect(bilanzPosten(s('1950', 'passiv', -1))).toBeNull();
    expect(bilanzPosten(s('4970', 'aufwand', 1))).toBeNull();
  });
});

describe('bilanzGliederung', () => {
  const salden = [
    s('1200', 'aktiv', 2_398_850, 'Bank'), s('1000', 'aktiv', 50_000, 'Kasse'), s('0800', 'passiv', -2_500_000, 'Gezeichnetes Kapital'),
    s('0868', 'eigenkapital_ergebnis', 51_000, 'Verlustvortrag'), s('1790', 'steuer', -1_900), s('9990', 'eigenkapital_ergebnis', 2_050),
    s('4970', 'aufwand', 2_050), s('0027', 'aktiv', 0),
  ];
  it('Bilanz einer kleinen GmbH geht auf, 9990 und GuV-Konten bleiben außen vor', () => {
    const b = bilanzGliederung(salden, -2_050, '2023-12-31');
    const posten = (seite: 'aktiva' | 'passiva', k: string) => b[seite].find((p) => p.schluessel === k)!;
    expect(posten('aktiva', 'AV').betragCent).toBe(0);
    expect(posten('aktiva', 'UV').betragCent).toBe(2_448_850);
    expect(posten('passiva', 'EK').betragCent).toBe(2_446_950);
    expect(posten('passiva', 'VERB').betragCent).toBe(1_900);
    expect(b.summeAktivaCent).toBe(2_448_850);
    expect(b.summePassivaCent).toBe(2_448_850);
    expect(b.differenzCent).toBe(0);
    expect(b.nichtZugeordnet).toEqual([]);
    const ek = posten('passiva', 'EK').konten;
    expect(ek).toContainEqual({ konto: '0860/0868', name: 'Gewinn-/Verlustvortrag', typ: 'eigenkapital_ergebnis', saldoCent: 51_000 });
    expect(ek).toContainEqual({ konto: '----', name: 'Jahresfehlbetrag', typ: 'eigenkapital_ergebnis', saldoCent: 2_050 });
    expect(ek.some((k) => k.konto === '9990')).toBe(false);
    expect(b.aktiva.some((p) => p.schluessel === 'FEHLBETRAG')).toBe(false);
  });

  it('negatives Eigenkapital erscheint als Fehlbetrag auf der Aktivseite', () => {
    // Bücher: 100 (Bank) − 2.500.000 (Kapital) + 2.499.900 (Verlustvortrag) + 500.000 (Fehlbetrag) − 500.000 (Verbindlichkeit) = 0
    const b = bilanzGliederung(
      [s('1200', 'aktiv', 100), s('0800', 'passiv', -2_500_000), s('0868', 'eigenkapital_ergebnis', 2_499_900), s('1600', 'passiv', -500_000)],
      -500_000,
      '2026-12-31',
    );
    expect(b.passiva.find((p) => p.schluessel === 'EK')!.betragCent).toBe(0);
    expect(b.aktiva.find((p) => p.schluessel === 'FEHLBETRAG')!.betragCent).toBe(499_900);
    expect(b.summeAktivaCent).toBe(500_000);
    expect(b.summePassivaCent).toBe(500_000);
    expect(b.differenzCent).toBe(0);
  });

  it('nicht zugeordnete Konten werden gemeldet und nach Vorzeichen eingeordnet', () => {
    const b = bilanzGliederung([s('1200', 'aktiv', 100), s('1950', 'passiv', -100)], 0, '2026-12-31');
    expect(b.nichtZugeordnet.map((k) => k.konto)).toEqual(['1950']);
    expect(Object.is(b.passiva.find((p) => p.schluessel === 'EK')!.betragCent, 0)).toBe(true);
    expect(b.passiva.find((p) => p.schluessel === 'SONST')!.betragCent).toBe(100);
    expect(b.differenzCent).toBe(0);
  });
});

describe('guvGliederung', () => {
  it('ordnet Erlöse, Abschreibungen, sonstige Aufwendungen und Ertragsteuern zu', () => {
    expect(guvPosten(s('8400', 'ertrag', -1))).toBe('UMSATZ');
    expect(guvPosten(s('2650', 'ertrag', -1))).toBe('SONST_ERTRAG');
    expect(guvPosten(s('4830', 'aufwand', 1))).toBe('ABSCHREIBUNG');
    expect(guvPosten(s('4855', 'aufwand', 1))).toBe('ABSCHREIBUNG');
    expect(guvPosten(s('4806', 'aufwand', 1))).toBe('SONST_AUFWAND');
    expect(guvPosten(s('4380', 'aufwand', 1))).toBe('SONST_AUFWAND');
    expect(guvPosten(s('4350', 'aufwand', 1))).toBe('SONST_STEUER');
    expect(guvPosten(s('4359', 'aufwand', 1))).toBe('SONST_STEUER');
    expect(guvPosten(s('4360', 'aufwand', 1))).toBe('SONST_AUFWAND');
    expect(guvPosten(s('2200', 'aufwand', 1))).toBe('ERTRAGSTEUER');
    expect(guvPosten(s('4320', 'aufwand', 1))).toBe('ERTRAGSTEUER');
    expect(guvPosten(s('1200', 'aktiv', 1))).toBeNull();
    const g = guvGliederung([s('4970', 'aufwand', 35_420), s('4830', 'aufwand', 37_447), s('8400', 'ertrag', -500_000), s('2200', 'aufwand', 15_000), s('1200', 'aktiv', 5)], 2025);
    const p = (k: string) => g.posten.find((x) => x.schluessel === k)!.betragCent;
    expect(p('UMSATZ')).toBe(500_000);
    expect(p('ABSCHREIBUNG')).toBe(37_447);
    expect(p('SONST_AUFWAND')).toBe(35_420);
    expect(p('ERTRAGSTEUER')).toBe(15_000);
    expect(p('PERSONAL')).toBe(0);
    expect(g.ertraegeCent).toBe(500_000);
    expect(g.aufwendungenCent).toBe(87_867);
    expect(g.jahresergebnisCent).toBe(412_133);
    expect(g.nichtZugeordnet).toEqual([]);
  });

  it('weist nicht zugeordnete Konten netto als Aufwandsposten SONST aus', () => {
    const g = guvGliederung([s('8400', 'ertrag', -500_000), s('9000', 'ertrag', -10_000), s('5000', 'aufwand', 3_000), s('4970', 'aufwand', 1_000)], 2025);
    const p = (k: string) => g.posten.find((x) => x.schluessel === k)!.betragCent;
    expect(g.nichtZugeordnet.map((k) => k.konto)).toEqual(['9000', '5000']);
    expect(p('SONST')).toBe(-7_000);
    expect(g.ertraegeCent).toBe(510_000);
    expect(g.aufwendungenCent).toBe(4_000);
    expect(g.jahresergebnisCent).toBe(506_000);
    expect(g.ertraegeCent - g.aufwendungenCent).toBe(g.jahresergebnisCent);
    const ertraege = g.posten.filter((x) => x.schluessel === 'UMSATZ' || x.schluessel === 'SONST_ERTRAG').reduce((a, x) => a + x.betragCent, 0);
    const aufwand = g.posten.filter((x) => !['UMSATZ', 'SONST_ERTRAG'].includes(x.schluessel)).reduce((a, x) => a + x.betragCent, 0);
    expect(ertraege - aufwand).toBe(g.jahresergebnisCent);
  });

  it('zeigt nur nicht zugeordnete Erträge in SONST als negativen Aufwand', () => {
    const g = guvGliederung([s('9000', 'ertrag', -10_000)], 2025);
    expect(g.posten.find((x) => x.schluessel === 'SONST')!.betragCent).toBe(-10_000);
    expect(g.jahresergebnisCent).toBe(10_000);
  });
});
