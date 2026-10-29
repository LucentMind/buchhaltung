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

export const ibanGruppiert = (iban: string): string => iban.replace(/(.{4})(?=.)/g, '$1 ');
