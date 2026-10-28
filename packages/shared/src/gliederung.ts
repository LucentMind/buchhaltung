import type { Cent } from './geld';
import { SAMMELKONTO_ERGEBNIS, istGuvKonto, istVortragskonto, type KontoTyp } from './konten';

export interface KontoSaldo {
  konto: string;
  name: string;
  typ: KontoTyp;
  /** Soll positiv, Haben negativ. */
  saldoCent: Cent;
}

export interface GliederungPosten {
  schluessel: string;
  bezeichnung: string;
  /** Auf jeder Seite positiv dargestellt. */
  betragCent: Cent;
  konten: KontoSaldo[];
}

export interface Bilanz {
  stichtag: string;
  jahresergebnisCent: Cent;
  aktiva: GliederungPosten[];
  passiva: GliederungPosten[];
  summeAktivaCent: Cent;
  summePassivaCent: Cent;
  differenzCent: Cent;
  nichtZugeordnet: KontoSaldo[];
}

export interface Guv {
  jahr: number;
  posten: GliederungPosten[];
  ertraegeCent: Cent;
  aufwendungenCent: Cent;
  jahresergebnisCent: Cent;
  nichtZugeordnet: KontoSaldo[];
}

export const JAHRESERGEBNIS_KONTO = '----';
export const VORTRAG_SAMMELZEILE = '0860/0868';

const AKTIVA_POSTEN: [string, string][] = [
  ['AV', 'A. Anlagevermögen'],
  ['UV', 'B. Umlaufvermögen'],
  ['ARAP', 'C. Rechnungsabgrenzungsposten'],
];
const PASSIVA_POSTEN: [string, string][] = [
  ['EK', 'A. Eigenkapital'],
  ['RST', 'B. Rückstellungen'],
  ['VERB', 'C. Verbindlichkeiten'],
  ['PRAP', 'D. Rechnungsabgrenzungsposten'],
];
const GUV_POSTEN: [string, string, 'ertrag' | 'aufwand'][] = [
  ['UMSATZ', '1. Umsatzerlöse', 'ertrag'],
  ['SONST_ERTRAG', '2. Sonstige Erträge', 'ertrag'],
  ['MATERIAL', '3. Materialaufwand', 'aufwand'],
  ['PERSONAL', '4. Personalaufwand', 'aufwand'],
  ['ABSCHREIBUNG', '5. Abschreibungen', 'aufwand'],
  ['SONST_AUFWAND', '6. Sonstige Aufwendungen', 'aufwand'],
  ['ERTRAGSTEUER', '7. Steuern vom Einkommen und vom Ertrag', 'aufwand'],
  ['SONST_STEUER', '8. Sonstige Steuern', 'aufwand'],
];

const zwischen = (n: number, von: number, bis: number): boolean => n >= von && n <= bis;

/** Bilanzposten nach § 266 HGB (verkürzt) aus Kontotyp und SKR03-Nummernbereich; 'SAMMEL' für 9990, null für GuV- oder unbekannte Konten. */
export function bilanzPosten(k: KontoSaldo): string | null {
  const n = Number(k.konto);
  switch (k.typ) {
    case 'aktiv':
      if (n <= 799) return 'AV';
      if (zwischen(n, 980, 989)) return 'ARAP';
      if (zwischen(n, 1000, 1599)) return 'UV';
      return null;
    case 'passiv':
      if (zwischen(n, 800, 859)) return 'EK';
      if (zwischen(n, 900, 979)) return 'RST';
      if (zwischen(n, 990, 999)) return 'PRAP';
      if (zwischen(n, 1600, 1899)) return 'VERB';
      return null;
    case 'steuer':
      return k.saldoCent > 0 ? 'UV' : 'VERB';
    case 'eigenkapital_ergebnis':
      return k.konto === SAMMELKONTO_ERGEBNIS ? 'SAMMEL' : 'EK';
    default:
      return null;
  }
}

/** GuV-Posten nach § 275 Abs. 5 HGB aus Kontotyp und SKR03-Nummernbereich; null für Bilanz- oder unbekannte Konten. */
export function guvPosten(k: KontoSaldo): string | null {
  const n = Number(k.konto);
  if (k.typ === 'ertrag') {
    if (zwischen(n, 8000, 8999)) return 'UMSATZ';
    if (zwischen(n, 2000, 2799)) return 'SONST_ERTRAG';
    return null;
  }
  if (k.typ !== 'aufwand') return null;
  if (zwischen(n, 3000, 3999)) return 'MATERIAL';
  if (zwischen(n, 4100, 4199)) return 'PERSONAL';
  if (zwischen(n, 4820, 4899)) return 'ABSCHREIBUNG';
  if (zwischen(n, 2200, 2289) || n === 4320) return 'ERTRAGSTEUER';
  if (zwischen(n, 4340, 4359)) return 'SONST_STEUER';
  if (zwischen(n, 2000, 2999) || zwischen(n, 4000, 4999)) return 'SONST_AUFWAND';
  return null;
}

const summe = (konten: KontoSaldo[]): Cent => konten.reduce((s, k) => s + k.saldoCent, 0);

export function bilanzGliederung(salden: KontoSaldo[], jahresergebnisCent: Cent, stichtag: string): Bilanz {
  const gruppen = new Map<string, KontoSaldo[]>();
  const lege = (schluessel: string, k: KontoSaldo) => gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), k]);
  const nichtZugeordnet: KontoSaldo[] = [];
  const vortrag: KontoSaldo[] = [];
  for (const k of salden) {
    if (k.saldoCent === 0 || istGuvKonto(k.typ)) continue;
    const p = bilanzPosten(k);
    if (p === 'SAMMEL') continue;
    if (p === null) {
      nichtZugeordnet.push(k);
      lege(k.saldoCent > 0 ? 'SONST_A' : 'SONST_P', k);
      continue;
    }
    if (p === 'EK' && istVortragskonto(k.konto)) {
      vortrag.push(k);
      continue;
    }
    lege(p, k);
  }
  if (vortrag.length > 0) {
    lege('EK', { konto: VORTRAG_SAMMELZEILE, name: 'Gewinn-/Verlustvortrag', typ: 'eigenkapital_ergebnis', saldoCent: summe(vortrag) });
  }
  lege('EK', {
    konto: JAHRESERGEBNIS_KONTO,
    name: jahresergebnisCent >= 0 ? 'Jahresüberschuss' : 'Jahresfehlbetrag',
    typ: 'eigenkapital_ergebnis',
    saldoCent: -jahresergebnisCent,
  });

  const aktiva: GliederungPosten[] = AKTIVA_POSTEN.map(([schluessel, bezeichnung]) => {
    const konten = gruppen.get(schluessel) ?? [];
    return { schluessel, bezeichnung, betragCent: summe(konten), konten };
  });
  const passiva: GliederungPosten[] = PASSIVA_POSTEN.map(([schluessel, bezeichnung]) => {
    const konten = gruppen.get(schluessel) ?? [];
    return { schluessel, bezeichnung, betragCent: 0 - summe(konten), konten };
  });
  const ek = passiva.find((p) => p.schluessel === 'EK')!;
  if (ek.betragCent < 0) {
    aktiva.push({ schluessel: 'FEHLBETRAG', bezeichnung: 'D. Nicht durch Eigenkapital gedeckter Fehlbetrag', betragCent: -ek.betragCent, konten: [...ek.konten] });
    ek.betragCent = 0;
  }
  const sonstA = gruppen.get('SONST_A');
  if (sonstA) aktiva.push({ schluessel: 'SONST', bezeichnung: 'Sonstige (nicht zugeordnet)', betragCent: summe(sonstA), konten: sonstA });
  const sonstP = gruppen.get('SONST_P');
  if (sonstP) passiva.push({ schluessel: 'SONST', bezeichnung: 'Sonstige (nicht zugeordnet)', betragCent: -summe(sonstP), konten: sonstP });

  const summeAktivaCent = aktiva.reduce((s, p) => s + p.betragCent, 0);
  const summePassivaCent = passiva.reduce((s, p) => s + p.betragCent, 0);
  return { stichtag, jahresergebnisCent, aktiva, passiva, summeAktivaCent, summePassivaCent, differenzCent: summeAktivaCent - summePassivaCent, nichtZugeordnet };
}

export function guvGliederung(salden: KontoSaldo[], jahr: number): Guv {
  const gruppen = new Map<string, KontoSaldo[]>();
  const nichtZugeordnet: KontoSaldo[] = [];
  let gesamt = 0;
  for (const k of salden) {
    if (k.saldoCent === 0 || !istGuvKonto(k.typ)) continue;
    gesamt += k.saldoCent;
    const p = guvPosten(k);
    if (p === null) {
      nichtZugeordnet.push(k);
      continue;
    }
    gruppen.set(p, [...(gruppen.get(p) ?? []), k]);
  }
  const posten: GliederungPosten[] = GUV_POSTEN.map(([schluessel, bezeichnung, art]) => {
    const konten = gruppen.get(schluessel) ?? [];
    return { schluessel, bezeichnung, betragCent: art === 'ertrag' ? -summe(konten) : summe(konten), konten };
  });
  const unzugeordnetErtrag = nichtZugeordnet.filter((k) => k.typ === 'ertrag');
  const unzugeordnetAufwand = nichtZugeordnet.filter((k) => k.typ === 'aufwand');
  if (nichtZugeordnet.length > 0) {
    // Netto als Aufwand (Soll positiv): nicht zugeordnete Erträge (Haben, negativ) mindern den Posten.
    posten.push({ schluessel: 'SONST', bezeichnung: 'Sonstige (nicht zugeordnet)', betragCent: summe(nichtZugeordnet), konten: nichtZugeordnet });
  }
  const ertraegeCent = posten.filter((p) => GUV_POSTEN.some(([s, , art]) => s === p.schluessel && art === 'ertrag')).reduce((s, p) => s + p.betragCent, 0) - summe(unzugeordnetErtrag);
  const aufwendungenCent = posten.filter((p) => GUV_POSTEN.some(([s, , art]) => s === p.schluessel && art === 'aufwand')).reduce((s, p) => s + p.betragCent, 0) + summe(unzugeordnetAufwand);
  return { jahr, posten, ertraegeCent, aufwendungenCent, jahresergebnisCent: -gesamt, nichtZugeordnet };
}
