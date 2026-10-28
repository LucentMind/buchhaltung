import { formatEuro } from '@buchhaltung/shared';
import type { ImportBericht } from './import';

export function berichtAlsMarkdown(b: ImportBericht): string {
  const zeilen: string[] = ['# Importbericht Excel-Archiv', ''];
  zeilen.push(`Erstellt: ${new Date().toISOString()}`, '');
  zeilen.push('## Buchungen je Jahr', '', '| Jahr | Buchungen |', '|---|---|');
  for (const [jahr, n] of Object.entries(b.buchungenJeJahr).sort()) zeilen.push(`| ${jahr} | ${n} |`);
  zeilen.push('', `EB-Werte gelesen: ${b.ebWerte}`, `Klärungsfälle: ${b.klaerungen}`, `Buchungen mit Steuer-Split: ${b.steuerSplits}`, `Abgeschlossene Jahre: ${b.abgeschlosseneJahre.join(', ') || 'keine'}`, `Offene Jahre: ${b.offeneJahre.join(', ') || 'keine'}`, '');
  zeilen.push('Das letzte Archivjahr bleibt offen, bis der Anpassungsvorschlag unter „Einstellungen“ gebucht oder verworfen wurde; danach dort abschließen.', '');
  zeilen.push('Danach unter „Abschluss“ die Ergebnisübernahme für die migrierten Jahre ausführen (bucht Jahresergebnis und Verlustvortrag 0868 je Archivjahr) und das letzte Archivjahr über den Abschlussablauf abschließen.', '');
  zeilen.push('## EB-Abgleich (Archiv gegen berechnete Salden, Soll positiv)', '', '| Abschluss | Konto | Archiv | Berechnet | Differenz |', '|---|---|---|---|---|');
  for (const a of b.ebAbgleich) {
    zeilen.push(`| ${a.abschlussJahr} | ${a.konto} | ${formatEuro(a.excelCent)} | ${formatEuro(a.berechnetCent)} | ${formatEuro(a.differenzCent)} |`);
  }
  zeilen.push('', '## EB-Summen je Abschlussjahr (soll 0 sein)', '');
  for (const [jahr, summe] of Object.entries(b.ebSummenJeJahr).sort()) zeilen.push(`- Abschluss ${jahr}: ${formatEuro(summe)}`);
  zeilen.push('', '## Reparaturen', '');
  zeilen.push(...(b.reparaturen.length ? b.reparaturen.map((r) => `- ${r}`) : ['- keine']));
  zeilen.push('', '## Hinweise', '');
  zeilen.push(...(b.hinweise.length ? b.hinweise.map((h) => `- ${h}`) : ['- keine']));
  zeilen.push('');
  return zeilen.join('\n');
}
