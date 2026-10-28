import type { Buchung } from '@buchhaltung/shared';

const FINANZKONTEN = ['1000', '1200', '1360'];
const ABSCHLUSS_SCHRITTE = ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'];

/** Einfach = kein Storno, genau eine Finanzkonto-Zeile und genau eine Nicht-Steuer-Zeile daneben. */
export function istEinfach(b: Buchung): boolean {
  if (b.stornoFuerId !== null) return false;
  const finanz = b.zeilen.filter((z) => FINANZKONTEN.includes(z.konto));
  if (finanz.length !== 1) return false;
  const sach = b.zeilen.filter((z) => !z.erzeugtDurchSteuer && z !== finanz[0]);
  return sach.length === 1;
}

/** Abschlussbuchungen und die Übernahme-Buchungen migrierter Jahre werden nur über den Abschlussablauf ersetzt. */
export function istAbschlussbuchung(b: Buchung): boolean {
  return b.herkunft === 'abschluss' || ABSCHLUSS_SCHRITTE.includes(b.abschlussSchritt ?? '');
}

/** Betrag einer Buchung für Listen: Summe der Soll-Zeilen ohne die automatisch erzeugten Steuerzeilen. */
export function buchungsBetrag(b: Buchung): number {
  return b.zeilen.filter((z) => z.seite === 'soll' && !z.erzeugtDurchSteuer).reduce((s, z) => s + z.betragCent, 0);
}
