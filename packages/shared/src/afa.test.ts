import { describe, expect, it } from 'vitest';
import { afaPlan, type AfaAnlage } from './afa';

const basis: AfaAnlage = {
  anschaffungDatum: '2017-12-05', anschaffungCent: 112_340, nutzungsdauerMonate: 36, methode: 'linear',
  restwertCent: 0, abgangDatum: null, buchwertStartCent: null, buchwertStartJahr: null,
};

describe('afaPlan', () => {
  it('Mobiltelefon 1.123,40 € ab 12/2017, 36 Monate: monatsgenau, letztes Jahr erhält den Rest', () => {
    expect(afaPlan(basis, 2021)).toEqual([
      { jahr: 2017, monate: 1, buchwertBeginnCent: 112_340, afaCent: 3121, buchwertEndeCent: 109_219 },
      { jahr: 2018, monate: 12, buchwertBeginnCent: 109_219, afaCent: 37_446, buchwertEndeCent: 71_773 },
      { jahr: 2019, monate: 12, buchwertBeginnCent: 71_773, afaCent: 37_447, buchwertEndeCent: 34_326 },
      { jahr: 2020, monate: 11, buchwertBeginnCent: 34_326, afaCent: 34_326, buchwertEndeCent: 0 },
      { jahr: 2021, monate: 0, buchwertBeginnCent: 0, afaCent: 0, buchwertEndeCent: 0 },
    ]);
  });

  it('liefert nichts vor dem Anschaffungsjahr', () => {
    expect(afaPlan(basis, 2016)).toEqual([]);
  });

  it('GWG: volle Abschreibung im Anschaffungsjahr', () => {
    const gwg: AfaAnlage = { ...basis, anschaffungDatum: '2025-05-01', anschaffungCent: 65_000, nutzungsdauerMonate: 36, methode: 'gwg_sofort' };
    expect(afaPlan(gwg, 2026)).toEqual([
      { jahr: 2025, monate: 8, buchwertBeginnCent: 65_000, afaCent: 65_000, buchwertEndeCent: 0 },
      { jahr: 2026, monate: 0, buchwertBeginnCent: 0, afaCent: 0, buchwertEndeCent: 0 },
    ]);
  });

  it('Restwert bleibt stehen', () => {
    const a: AfaAnlage = { ...basis, anschaffungDatum: '2025-01-15', anschaffungCent: 120_000, nutzungsdauerMonate: 24, restwertCent: 20_000 };
    expect(afaPlan(a, 2026).map((j) => [j.afaCent, j.buchwertEndeCent])).toEqual([[50_000, 70_000], [50_000, 20_000]]);
  });

  it('Startbuchwert: Fortschreibung über die Restnutzungsdauer', () => {
    const a: AfaAnlage = { ...basis, anschaffungDatum: '2022-04-01', anschaffungCent: 300_000, nutzungsdauerMonate: 60, buchwertStartCent: 165_000, buchwertStartJahr: 2025 };
    expect(afaPlan(a, 2027)).toEqual([
      { jahr: 2025, monate: 12, buchwertBeginnCent: 165_000, afaCent: 73_333, buchwertEndeCent: 91_667 },
      { jahr: 2026, monate: 12, buchwertBeginnCent: 91_667, afaCent: 73_334, buchwertEndeCent: 18_333 },
      { jahr: 2027, monate: 3, buchwertBeginnCent: 18_333, afaCent: 18_333, buchwertEndeCent: 0 },
    ]);
  });

  it('Startbuchwert ohne Restnutzungsdauer: keine AfA mehr', () => {
    const a: AfaAnlage = { ...basis, anschaffungDatum: '2018-01-01', anschaffungCent: 100_000, nutzungsdauerMonate: 36, buchwertStartCent: 0, buchwertStartJahr: 2025 };
    expect(afaPlan(a, 2025)).toEqual([{ jahr: 2025, monate: 0, buchwertBeginnCent: 0, afaCent: 0, buchwertEndeCent: 0 }]);
  });

  it('Abgang: AfA bis zum Abgangsmonat, Restbuchwert bleibt', () => {
    const a: AfaAnlage = { ...basis, anschaffungDatum: '2025-01-15', anschaffungCent: 120_000, nutzungsdauerMonate: 24, restwertCent: 20_000, abgangDatum: '2026-03-15' };
    expect(afaPlan(a, 2027)).toEqual([
      { jahr: 2025, monate: 12, buchwertBeginnCent: 120_000, afaCent: 50_000, buchwertEndeCent: 70_000 },
      { jahr: 2026, monate: 3, buchwertBeginnCent: 70_000, afaCent: 12_500, buchwertEndeCent: 57_500 },
      { jahr: 2027, monate: 0, buchwertBeginnCent: 57_500, afaCent: 0, buchwertEndeCent: 57_500 },
    ]);
  });
});
