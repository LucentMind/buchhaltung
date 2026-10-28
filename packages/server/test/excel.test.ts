import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { ValidierungsFehler } from '../src/fehler';
import { leseArchiv } from '../src/migration/excel';

const FIXTURE = fileURLToPath(new URL('./fixtures/archiv-beispiel.xls', import.meta.url));

describe('leseArchiv', () => {
  it('liest alle 36 Zeilen mit Betrag und überspringt Leerzeilen', () => {
    expect(leseArchiv(FIXTURE)).toHaveLength(36);
  });

  it('ordnet Spalten richtig zu: Konto = Soll, G.Konto = Haben', () => {
    const [erste] = leseArchiv(FIXTURE);
    expect(erste).toEqual({
      zeile: 5, betrag: '25.000,00', sollkonto: '1200', habenkonto: '0800', belegnummer: '', datum: '15.03.2021',
      text: 'Einzahlung Stammkapital', nettoNebenspalte: null, ustNebenspalte: null, steuer: '',
    });
  });

  it('liefert Zahlenbeträge und Seriennummern unverändert', () => {
    const zeilen = leseArchiv(FIXTURE);
    expect(zeilen.find((z) => z.zeile === 11)).toMatchObject({ betrag: 1190, sollkonto: '0490', habenkonto: '9000', belegnummer: 'EB', text: 'EB-Wert (Abschluss 2021)' });
    const serien = zeilen.find((z) => z.zeile === 31)!;
    expect(serien.datum).toBe(45107);
    expect(serien.betrag).toBe(12);
    expect(serien.text).toBe('Kontoführung');
  });

  it('liest Nebenspalten mit Netto und USt und die Spalte Steuer', () => {
    const zeilen = leseArchiv(FIXTURE);
    expect(zeilen.find((z) => z.zeile === 9)).toMatchObject({ betrag: 119, nettoNebenspalte: 100, ustNebenspalte: 19, steuer: '' });
    expect(zeilen.find((z) => z.zeile === 17)?.steuer).toBe('VST19');
  });

  it('liefert Zeilen ohne Konten mit leeren Strings', () => {
    const ohne = leseArchiv(FIXTURE).filter((z) => !z.sollkonto || !z.habenkonto);
    expect(ohne.map((z) => z.zeile)).toEqual([39, 40, 41]);
  });

  it('akzeptiert auch einen Buffer', () => {
    expect(leseArchiv(readFileSync(FIXTURE))).toHaveLength(36);
  });

  it('wirft, wenn die Kopfzeile fehlt', () => {
    expect(() => leseArchiv(Buffer.from('kein excel'))).toThrow(ValidierungsFehler);
  });

  it('wirft einen Validierungsfehler bei beschädigter Arbeitsmappe', () => {
    expect(() => leseArchiv(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]))).toThrow(ValidierungsFehler);
  });

  it('liest die Spalte M „Steuer“ in Großbuchstaben, fehlend oder leer als leeren Text', () => {
    const leer: unknown[] = ['', '', '', '', '', '', '', '', '', '', '', ''];
    const kopf = [...leer]; kopf[2] = 'Soll'; kopf[9] = 'Text'; kopf[12] = 'Steuer';
    const mit = [...leer, 'vst19']; mit[2] = 100; mit[9] = 'Mit Steuer';
    const ohne = [...leer]; ohne[2] = 50; ohne[9] = 'Ohne Steuer';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([kopf, mit, ohne]), 'Archiv');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }) as Buffer;
    expect(leseArchiv(buffer).map((z) => [z.text, z.steuer])).toEqual([['Mit Steuer', 'VST19'], ['Ohne Steuer', '']]);
  });
});
