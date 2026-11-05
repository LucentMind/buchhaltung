export const normalisiereIban = (s: string): string => s.replace(/\s+/g, '').toUpperCase();

/** Prüfziffer nach ISO 13616 (Modulo 97). */
export function pruefeIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const umgestellt = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const c of umgestellt) {
    const wert = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
    for (const ziffer of wert) rest = (rest * 10 + Number(ziffer)) % 97;
  }
  return rest === 1;
}

/** Sagt, was an einer normalisierten IBAN nicht stimmt; null, wenn sie gültig oder leer ist. */
export function ibanFehler(iban: string): string | null {
  if (iban === '') return null;
  if (!/^[A-Z]{2}\d{2}/.test(iban)) return 'IBAN beginnt mit Ländercode und zwei Prüfziffern, z. B. DE89 3704 …';
  if (!/^[A-Z0-9]+$/.test(iban)) return 'IBAN darf nur Buchstaben und Ziffern enthalten';
  if (iban.startsWith('DE') && iban.length !== 22) return `Deutsche IBAN hat 22 Stellen, hier sind es ${iban.length}`;
  if (iban.length < 15 || iban.length > 34) return `IBAN hat 15 bis 34 Stellen, hier sind es ${iban.length}`;
  return pruefeIban(iban) ? null : 'Prüfziffer der IBAN stimmt nicht, bitte auf Tippfehler prüfen';
}

export const ibanGruppiert =(iban: string): string => iban.replace(/(.{4})(?=.)/g, '$1 ');
