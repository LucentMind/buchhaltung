export interface DatumErgebnis {
  iso: string;
  reparatur?: string;
}

/** Excel zählt Tage ab dem 30.12.1899 (mit dem historischen 1900-Schaltjahrfehler). */
const EXCEL_EPOCHE_UTC = Date.UTC(1899, 11, 30);
const TAG_MS = 86_400_000;
const MAX_EXCEL_SERIAL = 2958465;
const MIN_JAHR = 1900;
const MAX_JAHR = 2999;

export function letzterTagImMonat(jahr: number, monat: number): number {
  return new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
}

export function toIso(jahr: number, monat: number, tag: number): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${jahr}-${p(monat)}-${p(tag)}`;
}

export function jahrVon(iso: string): number {
  return Number(iso.slice(0, 4));
}

export function parseDatum(eingabe: string | number): DatumErgebnis {
  if (typeof eingabe === 'number') {
    if (!Number.isFinite(eingabe) || eingabe < 1 || eingabe > MAX_EXCEL_SERIAL) {
      throw new Error(`Ungültiges Datum: ${eingabe}`);
    }
    const d = new Date(EXCEL_EPOCHE_UTC + Math.floor(eingabe) * TAG_MS);
    if (d.getUTCFullYear() < MIN_JAHR) throw new Error(`Ungültiges Datum: ${eingabe}`);
    return { iso: d.toISOString().slice(0, 10) };
  }
  const s = eingabe.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  let jahr: number;
  let monat: number;
  let tag: number;
  if (iso) {
    [jahr, monat, tag] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (de) {
    [tag, monat, jahr] = [Number(de[1]), Number(de[2]), Number(de[3])];
  } else if (/^\d+(\.0+)?$/.test(s)) {
    if ((s.split('.')[0] ?? '').length > 7) throw new Error(`Ungültiges Datum: ${eingabe}`);
    return parseDatum(Number(s));
  } else {
    throw new Error(`Ungültiges Datum: ${eingabe}`);
  }
  if (monat < 1 || monat > 12 || tag < 1) throw new Error(`Ungültiges Datum: ${eingabe}`);
  if (jahr < MIN_JAHR || jahr > MAX_JAHR) throw new Error(`Ungültiges Datum: ${eingabe}`);
  const max = letzterTagImMonat(jahr, monat);
  if (tag > max) {
    const repariert = toIso(jahr, monat, max);
    return { iso: repariert, reparatur: `Datum ${s} ungültig, auf ${repariert} gesetzt` };
  }
  return { iso: toIso(jahr, monat, tag) };
}

export function istGueltigesIsoDatum(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  try {
    const e = parseDatum(s);
    return e.iso === s && e.reparatur === undefined;
  } catch {
    return false;
  }
}
