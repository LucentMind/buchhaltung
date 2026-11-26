import { describe, expect, it } from 'vitest';
import { ALLGEMEINE_MUSTER, betragsFormen, betragsMuster, finde, leseSperrliste, literalMuster, stammdatenWerte, texte } from '../scripts/sperrliste';

// Testwerte zur Laufzeit zusammensetzen, damit die Prüfung des Repos sie nicht selbst als Treffer meldet.
const FREMDE_IBAN = 'DE' + '44' + '1'.repeat(18);
const KEY = 'sk-' + 'ant-' + 'x'.repeat(24);
const SCHLUESSEL = '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----';

describe('leseSperrliste', () => {
  it('liest Literale ohne Groß-/Kleinschreibung, reguläre Ausdrücke mit re: und überspringt Kommentare', () => {
    const muster = leseSperrliste('# Kommentar\n\nBeispielfirma AG\nre:Kunde\\s+\\d{3}\n');
    expect(muster.map((m) => m.name)).toEqual(['Sperrliste', 'Sperrliste Zeile 4']);
    expect(finde('Rechnung an BEISPIELFIRMA ag', 'a.ts', muster)).toHaveLength(1);
    expect(finde('Kunde  123', 'a.ts', muster)).toHaveLength(1);
    expect(finde('nichts', 'a.ts', muster)).toEqual([]);
  });
  it('ignoriert Literale unter vier Zeichen', () => {
    expect(literalMuster('x', ['abc', ' '])).toBeNull();
  });
});

describe('betragsMuster', () => {
  it('kennt die üblichen Schreibweisen eines Betrags', () => {
    expect(betragsFormen(123_456)).toEqual(['1.234,56', '1234,56', '1234.56', '123_456', '123456']);
  });
  it('findet Beträge mit Cent ab 100 € und keine Teile längerer Zahlen', () => {
    const m = betragsMuster([123_456, 9_999, 50_000, -123_456])!;
    expect(finde('Saldo +1.234,56 €', 'a', [m])).toHaveLength(1);
    expect(finde('betragCent: 123_456,', 'a', [m])).toHaveLength(1);
    expect(finde('11234,56 und 1234,567 und 99,99 und 500,00', 'a', [m])).toEqual([]);
  });
  it('liefert null ohne relevante Beträge', () => {
    expect(betragsMuster([100, 50_000])).toBeNull();
  });
});

describe('allgemeine Muster', () => {
  it('findet IBANs mit und ohne Leerzeichen, auch im Dateinamen, und lässt Beispiel-IBANs aus', () => {
    const mitLeer = FREMDE_IBAN.replace(/(.{4})/g, '$1 ').trim();
    expect(finde(`Konto ${FREMDE_IBAN}`, 'a', ALLGEMEINE_MUSTER)).toHaveLength(1);
    expect(finde(`Konto ${mitLeer}`, 'a', ALLGEMEINE_MUSTER)).toHaveLength(1);
    expect(finde(`${FREMDE_IBAN}_EUR.csv`, 'a', ALLGEMEINE_MUSTER)).toHaveLength(1);
    expect(finde('DE89370400440532013000 und DE02120300000000202051', 'a', ALLGEMEINE_MUSTER)).toEqual([]);
  });
  it('lässt Beispiel-IBANs auch mit falscher Prüfziffer aus (Tests für die Prüfziffer), fremde Konten nicht', () => {
    expect(finde("pruefeIban('DE88370400440532013000') und 'DE88 3704 0044 0532 0130 00'", 'a', ALLGEMEINE_MUSTER)).toEqual([]);
    expect(finde(`DE89${FREMDE_IBAN.slice(4)}`, 'a', ALLGEMEINE_MUSTER)).toHaveLength(1);
  });
  it('findet API-Keys und private Schlüssel', () => {
    expect(finde(`const k = '${KEY}'`, 'a', ALLGEMEINE_MUSTER).map((t) => t.muster)).toEqual(['Anthropic-API-Key']);
    expect(finde(SCHLUESSEL, 'a', ALLGEMEINE_MUSTER)).toHaveLength(1);
  });
  it('nennt Ort, Zeile und einen Auszug', () => {
    expect(finde(`a\nb ${FREMDE_IBAN} c`, 'x.ts', ALLGEMEINE_MUSTER)[0]).toEqual({ ort: 'x.ts', zeile: 2, muster: 'IBAN', auszug: `b ${FREMDE_IBAN} c` });
  });
});

describe('texte', () => {
  it('liefert bei gültigem UTF-8 einen Text', () => {
    expect(texte(Buffer.from('Müller', 'utf8'))).toEqual(['Müller']);
  });
  it('liest ungültiges UTF-8 zusätzlich als Latin-1', () => {
    const t = texte(Buffer.from('Müller', 'latin1'));
    expect(t).toHaveLength(2);
    expect(t[1]).toContain('Müller');
  });
});

describe('stammdatenWerte', () => {
  it('ergänzt die 13-stellige ELSTER-Form und die Steuernummer ohne Trenner', () => {
    const werte = stammdatenWerte({ firma: 'Muster GmbH', steuernummer: '181/815/08155', bundesland: 'BY' });
    expect(werte).toContain('9181081508155');
    expect(werte).toContain('18181508155');
    expect(werte).toContain('181/815/08155');
  });
  it('nimmt ohne Bundesland Bayern an', () => {
    expect(stammdatenWerte({ steuernummer: '181/815/08155' })).toContain('9181081508155');
  });
  it('lässt die ELSTER-Form weg, wenn die Steuernummer nicht zum Land passt', () => {
    const werte = stammdatenWerte({ steuernummer: '181/815/08155', bundesland: 'NW' });
    expect(werte).toContain('18181508155');
    expect(werte).not.toContain('9181081508155');
  });
  it('führt die Ziffern der Handelsregisternummer und das erste Firmenwort einzeln auf', () => {
    const werte = stammdatenWerte({ firma: 'Muster GmbH', handelsregisternummer: 'HRB 123456' });
    expect(werte).toContain('123456');
    expect(werte).toContain('Muster');
    expect(stammdatenWerte({ handelsregisternummer: 'HRB 12' })).not.toContain('12');
  });
});
