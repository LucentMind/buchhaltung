// Erzeugt test/fixtures/archiv-beispiel.xls: ein erfundenes Excel-Buchungsarchiv der Muster GmbH (2021–2024) im
// Format, das der Archiv-Import liest (Kopfzeile in Zeile 4, Konto = Soll, G.Konto = Haben, Netto/USt/Steuer in K–M).
// Aufruf: pnpm --filter @buchhaltung/server exec tsx scripts/beispielarchiv.ts
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

interface Zeile {
  betrag: string | number;
  soll: string;
  haben: string;
  beleg: string;
  datum: string | number;
  text: string;
  netto?: number;
  ust?: number;
  steuer?: string;
}

const b = (betrag: string | number, soll: string, haben: string, beleg: string, datum: string | number, text: string, extra: Partial<Zeile> = {}): Zeile =>
  ({ betrag, soll, haben, beleg, datum, text, ...extra });
/** EB-Zeile: aktiv bucht Konto an 9000, passiv 9000 an Konto (wie im Archiv). */
const eb = (jahr: number, konto: string, betrag: number, passiv = false): Zeile =>
  passiv
    ? b(betrag, '9000', konto, 'EB', `01.01.${jahr + 1}`, `EB-Wert (Abschluss ${jahr})`)
    : b(betrag, konto, '9000', 'EB', `01.01.${jahr + 1}`, `EB-Wert (Abschluss ${jahr})`);

// Kommentar = Excel-Zeile. null = Leerzeile.
const ZEILEN: (Zeile | null)[] = [
  b('25.000,00', '1200', '0800', '', '15.03.2021', 'Einzahlung Stammkapital'), // 5
  b('8,50', '4970', '1200', '', '31.03.2021', 'Kontoführung'), // 6
  b('1.190,00', '0490', '1200', '20210401', '12.04.2021', 'Kauf Notebook'), // 7
  b(500, '1000', '1200', '20210501', '03.05.2021', 'Bargeldabhebung'), // 8
  b(119, '4957', '1200', '20210901', '01.09.2021', 'Offenlegung Bundesanzeiger', { netto: 100, ust: 19 }), // 9
  b('-12,00', '4970', '1200', '20211101', '30.11.2021', 'Erstattung Kontoführung'), // 10
  eb(2021, '0490', 1190), // 11
  eb(2021, '0800', 25000, true), // 12
  eb(2021, '1200', 23194.5), // 13
  eb(2021, '1000', 500), // 14
  eb(2021, '0868', 115.5), // 15
  b('8,50', '4970', '1200', '', '31.01.2022', 'Kontoführung'), // 16
  b('357,00', '4950', '1200', '20220301', '10.03.2022', 'Steuerberatung Jahresabschluss 2021', { steuer: 'VST19' }), // 17
  b('238,00', '1200', '8400', '20220601', '20.06.2022', 'Rechnung 2022-001 Beratung', { steuer: 'UST19' }), // 18
  b(150, '4380', '1200', '20220301', '15.07.2022', 'IHK-Beitrag 2022'), // 19
  b('45,00', '4970', '1200', '', '30.02.2022', 'Bankgebühren Auslandsüberweisung'), // 20
  b('50,00', '4970', '1200', '20221101', '15.11.2022', 'Kontoführung Sonderentgelt', { steuer: 'VST99' }), // 21
  b('60,00', '4970', '1200', '', '', 'Kontoführung Q4'), // 22
  eb(2022, '0490', 1190), // 23
  eb(2022, '0800', 25000, true), // 24
  eb(2022, '1200', 22812), // 25
  eb(2022, '1000', 500), // 26
  eb(2022, '0868', 479), // 27
  eb(2022, '1790', 19), // 28
  b('8,50', '4970', '1200', '', '31.01.2023', 'Kontoführung'), // 29
  b('19,00', '1200', '1790', '20230401', '15.04.2023', 'Umsatzsteuer-Erstattung 2022'), // 30
  b(12, '4970', '1200', '20230601', 45107, 'Kontoführung'), // 31 (Seriennummer = 30.06.2023)
  eb(2023, '0490', 1190), // 32
  eb(2023, '0800', 25000, true), // 33
  eb(2023, '1200', 22760.5), // 34
  eb(2023, '1000', 500), // 35
  eb(2023, '0868', -549.5, true), // 36 (negativ notiert)
  eb(2023, '1790', 19), // 37 (im Archiv stehen geblieben: EB 2023 gleicht sich nicht aus)
  null, // 38
  b('8,50', '', '', '', '31.01.2024', 'Bankgebühren'), // 39
  b('8,50', '', '', '', '29.02.2024', 'Bankgebühren'), // 40
  b('300,00', '', '', '', '15.03.2024', 'Abschreibung Software'), // 41
];

const leer = (s: string) => (s === '' ? null : s);
const KOPF = ['Zeile', 'Währ.', 'Soll', 'Haben', 'G.Konto', 'Belegnummer', 'Datum', 'Konto', 'Skonto', 'Text'];
const zeilen = ZEILEN.map((z) =>
  z === null
    ? []
    : ['1', '€', z.betrag, null, leer(z.haben), leer(z.beleg), z.datum === '' ? null : z.datum, leer(z.soll), null, z.text, z.netto ?? null, z.ust ?? null, z.steuer ?? null],
);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[null, null, 'Identifikationskennzeichen '], [], [], KOPF, ...zeilen]), 'Tabelle S. 1');
const ziel = fileURLToPath(new URL('../test/fixtures/archiv-beispiel.xls', import.meta.url));
writeFileSync(ziel, XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }) as Buffer);
console.log(`Beispielarchiv geschrieben: ${ziel}`);
