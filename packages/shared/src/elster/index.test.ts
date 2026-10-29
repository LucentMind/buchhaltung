import { describe, expect, it } from 'vitest';
import { ausfuellhilfeGewst, ausfuellhilfeKst, ausfuellhilfeUst, copyWert, elsterSeiten, elsterTabelle } from './index';

const ust = {
  umsatz19Cent: 1_234_567, umsatz7Cent: 0, freiCent: 50_000, igErwerbCent: 10_000, igErwerbSteuerCent: 1_900, rcEuCent: 5_000, rcDrittCent: 1_850, rcEuSteuerGebuchtCent: 950, rcDrittSteuerGebuchtCent: 352, rcSteuerGebuchtCent: 950 + 352,
  ust19GebuchtCent: 234_568, ust7GebuchtCent: 0, vorsteuerCent: 12_345, vorsteuerIgCent: 1_900, vorsteuer13bCent: 950 + 352, vorauszahlungenCent: 200_000,
};

describe('copyWert', () => {
  it('formatiert für ELSTER', () => {
    expect(copyWert(1_234_567, 'euro')).toBe('12345');
    expect(copyWert(1_234_567, 'euroCent')).toBe('12345,67');
    expect(copyWert(-35_420, 'euroCent')).toBe('-354,20');
    expect(copyWert(-36_899, 'euro')).toBe('-368');
    expect(copyWert(0, 'euro')).toBe('0');
  });
});

describe('elsterTabelle', () => {
  it('nimmt die Tabelle des Jahres oder das nächstältere mit Warnung', () => {
    expect(elsterTabelle(2025)).toMatchObject({ tabellenJahr: 2025, warnung: null });
    expect(elsterTabelle(2026).tabellenJahr).toBe(2025);
    expect(elsterTabelle(2026).warnung).toMatch(/2025/);
    expect(elsterTabelle(2020).tabellenJahr).toBe(2024);
  });
});

describe('Ausfüllhilfen', () => {
  it('Umsatzsteuer: Bemessungsgrundlagen in vollen Euro, Vorsteuer mit Cent, nur Felder mit Wert außer Pflichtfeld 177', () => {
    const h = ausfuellhilfeUst(2025, ust);
    const feld = (s: string) => h.felder.find((f) => f.schluessel === s);
    expect(feld('ust.umsatz19')).toMatchObject({ kennzahl: '177', wertCent: 1_234_567, copy: '12345', geprueft: true });
    expect(feld('ust.umsatz19')?.herleitung).toMatch(/gebucht 2\.345,68 €.*19 % aus 12\.345 € = 2\.345,55 €/);
    expect(feld('ust.umsatz7')).toBeUndefined();
    expect(feld('ust.igLieferung')).toMatchObject({ copy: '500' });
    expect(feld('ust.igErwerb19')).toMatchObject({ kennzahl: '89', copy: '100' });
    expect(feld('ust.rc13b')).toMatchObject({ kennzahl: '846', copy: '50' });
    expect(feld('ust.rc13bSteuer')).toMatchObject({ kennzahl: '847', copy: '9,50' });
    expect(feld('ust.rc13bDritt')).toMatchObject({ kennzahl: '852', copy: '18', geprueft: false });
    expect(feld('ust.rc13bDrittSteuer')).toMatchObject({ kennzahl: '853', wertCent: 352, copy: '3,52', geprueft: false });
    expect(feld('ust.rc13bSteuer')?.herleitung).toMatch(/gebucht auf 1787 für RC19_EU: 9,50 €.*19 % aus 50,00 € = 9,50 €/);
    expect(feld('ust.rc13bDrittSteuer')?.herleitung).toMatch(/gebucht auf 1787 für RC19_DRITT: 3,52 €.*19 % aus 18,50 € = 3,52 €/);
    expect(feld('ust.vorsteuer')).toMatchObject({ kennzahl: '320', copy: '123,45' });
    expect(feld('ust.vorsteuerIgErwerb')).toMatchObject({ kennzahl: '761', copy: '19,00' });
    expect(feld('ust.vorsteuer13b')).toMatchObject({ kennzahl: '467', copy: '13,02' });
    expect(feld('ust.verbleibend')?.wertCent).toBe(234_568 + 1_900 + 1_302 - 12_345 - 1_900 - 1_302 - 200_000);
    expect(h.hinweis).toMatch(/keine steuerliche Beratung/);
  });

  it('Kz 847/853: gebuchte Steuer je Schlüssel, auch wenn sie um einen Cent von BMG × 19 % abweicht', () => {
    const h = ausfuellhilfeUst(2025, { ...ust, rcEuSteuerGebuchtCent: 951, rcDrittSteuerGebuchtCent: 351, rcSteuerGebuchtCent: 951 + 351 });
    const feld = (s: string) => h.felder.find((f) => f.schluessel === s);
    expect(feld('ust.rc13bSteuer')).toMatchObject({ kennzahl: '847', wertCent: 951, copy: '9,51' });
    expect(feld('ust.rc13bSteuer')?.herleitung).toMatch(/gebucht auf 1787 für RC19_EU: 9,51 €.*19 % aus 50,00 € = 9,50 €/);
    expect(feld('ust.rc13bDrittSteuer')).toMatchObject({ kennzahl: '853', wertCent: 351, copy: '3,51' });
    expect(feld('ust.rc13bDrittSteuer')?.herleitung).toMatch(/gebucht auf 1787 für RC19_DRITT: 3,51 €.*19 % aus 18,50 € = 3,52 €/);
  });

  it('Körperschaftsteuer aus der Steuerherleitung', () => {
    const h = ausfuellhilfeKst(2025, { ergebnisCent: -35_420, kstCent: 0, solzCent: 0, gewstCent: 0, steuerlichesErgebnisCent: -35_420, vortragVorCent: 600_000, verlustabzugCent: 0, zvECent: 0, vortragNeuCent: 635_420 });
    expect(h.felder.map((f) => [f.schluessel, f.zeile, f.copy, f.aktion])).toEqual([
      ['kst.jahresergebnis', '11', '-354,20', 'eintragen'],
      ['kst.einkuenfte', '300', '-354,20', 'pruefen'],
      ['kst.verlustvortragAnfang', '11', '6000,00', 'eintragen'],
      ['kst.verlustNegativ', '19', '354,20', 'eintragen'],
      ['kst.verlustvortragEnde', '28', '6354,20', 'pruefen'],
      ['kst.gesamtbetrag', '53', '-354,20', 'pruefen'],
      ['kst.zvE', '70', '0', 'pruefen'],
    ]);
    expect(h.felder[0]).toMatchObject({ formular: 'Anlage GK', seite: '2 - Bilanzielles Ergebnis', geprueft: true });
    expect(h.einstieg).toMatch(/Körperschaftsteuererklärung \(KSt 1\) › Jahr 2025/);
  });

  it('Körperschaftsteuer im Gewinnjahr: nicht abziehbare Steuern in Zeilen 81, 82, 84 und Verlustabzug in Zeile 25', () => {
    const h = ausfuellhilfeKst(2025, { ergebnisCent: 500_000, kstCent: 30_000, solzCent: 1_650, gewstCent: 35_000, steuerlichesErgebnisCent: 566_650, vortragVorCent: 100_000, verlustabzugCent: 100_000, zvECent: 466_600, vortragNeuCent: 0 });
    const feld = (s: string) => h.felder.find((f) => f.schluessel === s);
    expect(feld('kst.kst')).toMatchObject({ formular: 'Anlage GK', seite: '3 - Außerbilanzielle Korrekturen', zeile: '81', copy: '300,00' });
    expect(feld('kst.solz')).toMatchObject({ zeile: '82', copy: '16,50' });
    expect(feld('kst.gewst')).toMatchObject({ zeile: '84', copy: '350,00' });
    expect(feld('kst.verlustabzug')).toMatchObject({ formular: 'Anlage Verluste', zeile: '25', copy: '1000,00' });
    expect(feld('kst.verlustNegativ')).toBeUndefined();
  });

  it('Gewerbesteuer: Zeile 39 und 148 eintragen, Gewerbeertrag und Messbetrag nur zur Kontrolle', () => {
    const h = ausfuellhilfeGewst(2025, { steuerlichesErgebnisCent: 150_000, vortragVorCent: 100_000, verlustabzugCent: 100_000, gewerbeertragCent: 50_000, messbetragCent: 1_750, vortragNeuCent: 0 });
    expect(h.felder[0]).toMatchObject({ schluessel: 'gewst.gewinn', seite: '6 - Gewinn aus Gewerbebetrieb', zeile: '39', copy: '1500,00', aktion: 'eintragen' });
    expect(h.felder.find((f) => f.schluessel === 'gewst.verlustvortragAnfang')).toMatchObject({ zeile: '148', copy: '1000,00', aktion: 'eintragen' });
    expect(h.felder.find((f) => f.schluessel === 'gewst.gewerbeertrag')).toMatchObject({ copy: '500', aktion: 'info', zeile: null });
  });

  it('Umsatzsteuer: Zeilen aus Mein ELSTER je Jahr', () => {
    const zeilen = (jahr: number) => Object.fromEntries(ausfuellhilfeUst(jahr, ust).felder.map((f) => [f.schluessel, [f.zeile, f.geprueft]]));
    expect(zeilen(2025)).toMatchObject({ 'ust.umsatz19': ['22', true], 'ust.igErwerb19': ['51', true], 'ust.vorsteuer': ['79', true], 'ust.vorsteuerIgErwerb': ['80', true], 'ust.vorauszahlungen': ['119', true], 'ust.verbleibend': ['120', true], 'ust.rc13b': [null, false] });
    expect(zeilen(2024)).toMatchObject({ 'ust.umsatz19': ['22', true], 'ust.igErwerb19': [null, false], 'ust.vorsteuer': ['79', true], 'ust.vorauszahlungen': ['118', true], 'ust.verbleibend': ['119', true] });
    expect(ausfuellhilfeUst(2024, ust).felder[0]?.seite).toMatch(/^C\. Steuerpflichtige/);
  });

  it('Umsatzsteuer: übernimmt Herleitung und Warnung des Vorauszahlungssolls', () => {
    const h = ausfuellhilfeUst(2025, ust, { herleitung: 'Summe Kz 83 der übermittelten Voranmeldungen', warnung: 'Voranmeldungen fehlen' });
    expect(h.felder.find((f) => f.schluessel === 'ust.vorauszahlungen')?.herleitung).toBe('Summe Kz 83 der übermittelten Voranmeldungen');
    expect(h.warnungen).toContain('Voranmeldungen fehlen');
    expect(ausfuellhilfeUst(2025, ust).felder.find((f) => f.schluessel === 'ust.vorauszahlungen')?.herleitung).toMatch(/1780 und 1781/);
  });

  it('elsterSeiten gruppiert je Seite in Reihenfolge, info zuletzt; KSt in der Reihenfolge der ELSTER-Navigation', () => {
    const k = ausfuellhilfeKst(2025, { ergebnisCent: 500_000, kstCent: 30_000, solzCent: 1_650, gewstCent: 35_000, steuerlichesErgebnisCent: 566_650, vortragVorCent: 100_000, verlustabzugCent: 100_000, zvECent: 466_600, vortragNeuCent: 0 });
    expect(elsterSeiten(k.felder).map((s) => `${s.formular} ${s.seite.split(' ')[0]}`)).toEqual(['Anlage GK 2', 'Anlage GK 3', 'Anlage GK 13', 'Anlage Verluste 1', 'Anlage Verluste 3', 'Anlage Verluste 4', 'Anlage ZVE 28', 'Anlage ZVE 34']);
    const h = ausfuellhilfeGewst(2025, { steuerlichesErgebnisCent: 150_000, vortragVorCent: 100_000, verlustabzugCent: 100_000, gewerbeertragCent: 50_000, messbetragCent: 1_750, vortragNeuCent: 0 });
    expect(elsterSeiten(h.felder).map((s) => [s.seite.slice(0, 2), s.felder.length])).toEqual([['6 ', 1], ['21', 1], ['', 4]]);
    const u = elsterSeiten(ausfuellhilfeUst(2025, ust).felder).map((s) => s.seite.slice(0, 2));
    expect(u).toEqual(['B.', 'St', 'D.', 'Le', 'I.', 'K.']);
  });

  it('Herleitungen und Texte enthalten nur Zeichen aus WinAnsi (PDF-Standardschriften)', () => {
    const winAnsi = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);
    const hilfen = [
      ausfuellhilfeUst(2025, ust),
      ausfuellhilfeKst(2025, { ergebnisCent: -35_420, kstCent: 0, solzCent: 0, gewstCent: 0, steuerlichesErgebnisCent: -35_420, vortragVorCent: 600_000, verlustabzugCent: 0, zvECent: 0, vortragNeuCent: 635_420 }),
      ausfuellhilfeGewst(2025, { steuerlichesErgebnisCent: 150_000, vortragVorCent: 100_000, verlustabzugCent: 100_000, gewerbeertragCent: 50_000, messbetragCent: 1_750, vortragNeuCent: 0 }),
    ];
    for (const h of hilfen) {
      const texte = [h.hinweis, ...h.warnungen, ...h.felder.flatMap((f) => [f.bezeichnung, f.herleitung, f.formular, f.seite, f.copy, f.zeile ?? '', f.kennzahl ?? '']), h.einstieg];
      for (const text of texte) {
        for (const c of text) expect(c.codePointAt(0)! <= 0xff || winAnsi.has(c), `${h.art}: „${c}“ (U+${c.codePointAt(0)!.toString(16)}) in „${text}“`).toBe(true);
      }
    }
  });
});
