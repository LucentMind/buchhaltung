import { describe, expect, it } from 'vitest';
import { berechneSteuern, verlustabzug } from './steuern';

describe('verlustabzug', () => {
  it('Verlust erhöht den Vortrag, Gewinn zehrt ihn auf', () => {
    expect(verlustabzug(-35_420, 0)).toEqual({ abzugCent: 0, vortragNeuCent: 35_420 });
    expect(verlustabzug(1_000_000, 400_000)).toEqual({ abzugCent: 400_000, vortragNeuCent: 0 });
    expect(verlustabzug(300_000, 400_000)).toEqual({ abzugCent: 300_000, vortragNeuCent: 100_000 });
  });
  it('über 1 Mio. € nur 60 % des Mehrbetrags', () => {
    expect(verlustabzug(300_000_000, 250_000_000)).toEqual({ abzugCent: 220_000_000, vortragNeuCent: 30_000_000 });
  });
  it('mit 70 % des Mehrbetrags (§ 10d EStG 2024 bis 2027)', () => {
    expect(verlustabzug(300_000_000, 250_000_000, 70)).toEqual({ abzugCent: 240_000_000, vortragNeuCent: 10_000_000 });
  });
});

describe('berechneSteuern', () => {
  it('Gewinn 10.000 € mit je 4.000 € Verlustvortrag, Hebesatz 400 %', () => {
    const s = berechneSteuern({ ergebnisCent: 1_000_000, nichtAbziehbarCent: 0, verlustvortragKstCent: 400_000, verlustvortragGewstCent: 400_000, hebesatzProzent: 400, jahr: 2025 });
    expect(s.steuerlichesErgebnisCent).toBe(1_000_000);
    expect(s.kst).toEqual({ verlustabzugCent: 400_000, zvECent: 600_000, steuerCent: 90_000, solzCent: 4950, verlustvortragNeuCent: 0 });
    expect(s.gewst).toEqual({ verlustabzugCent: 400_000, gewerbeertragCent: 600_000, messbetragCent: 21_000, steuerCent: 84_000, verlustvortragNeuCent: 0 });
    expect(s.summeCent).toBe(178_950);
  });

  it('Verlust: keine Steuer, Vorträge wachsen', () => {
    const s = berechneSteuern({ ergebnisCent: -35_420, nichtAbziehbarCent: 0, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, hebesatzProzent: 400, jahr: 2025 });
    expect(s.summeCent).toBe(0);
    expect(s.kst.verlustvortragNeuCent).toBe(35_420);
    expect(s.gewst.verlustvortragNeuCent).toBe(35_420);
    expect(s.kst.zvECent).toBe(0);
  });

  it('nicht abziehbare Steuern werden hinzugerechnet', () => {
    const s = berechneSteuern({ ergebnisCent: 900_000, nichtAbziehbarCent: 100_000, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, hebesatzProzent: 0, jahr: 2025 });
    expect(s.steuerlichesErgebnisCent).toBe(1_000_000);
    expect(s.kst.steuerCent).toBe(150_000);
    expect(s.gewst.steuerCent).toBe(0);
  });

  it('Mindestbesteuerung: KSt 2024 bis 2027 mit 70 %, sonst und bei der GewSt 60 %', () => {
    const eingabe = { ergebnisCent: 300_000_000, nichtAbziehbarCent: 0, verlustvortragKstCent: 250_000_000, verlustvortragGewstCent: 250_000_000, hebesatzProzent: 400 };
    const s2025 = berechneSteuern({ ...eingabe, jahr: 2025 });
    expect(s2025.kst.verlustabzugCent).toBe(240_000_000);
    expect(s2025.gewst.verlustabzugCent).toBe(220_000_000);
    expect(berechneSteuern({ ...eingabe, jahr: 2023 }).kst.verlustabzugCent).toBe(220_000_000);
    expect(berechneSteuern({ ...eingabe, jahr: 2028 }).kst.verlustabzugCent).toBe(220_000_000);
  });

  it('rundet zvE auf volle Euro und Gewerbeertrag auf volle 100 Euro ab', () => {
    const s = berechneSteuern({ ergebnisCent: 123_456, nichtAbziehbarCent: 0, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, hebesatzProzent: 400, jahr: 2025 });
    expect(s.kst).toMatchObject({ zvECent: 123_400, steuerCent: 18_510, solzCent: 1018 });
    expect(s.gewst).toMatchObject({ gewerbeertragCent: 120_000, messbetragCent: 4200, steuerCent: 16_800 });
  });
});
