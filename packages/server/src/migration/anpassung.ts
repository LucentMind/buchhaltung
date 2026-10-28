import { SAMMELKONTO_ERGEBNIS, istGuvKonto, type Buchung, type Cent, type KontoTyp, type ZeileEingabe } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import type { Buchungen } from '../dienste/buchungen';
import { saldoBis } from '../dienste/salden';
import { ValidierungsFehler } from '../fehler';

export const ANPASSUNGS_GEGENKONTO = '0868';
/** Vortragskonten und das Sammelkonto 9990: Letzteres trägt zum 31.12. das Jahresergebnis, das erst die Ergebnisverwendung
 *  am 1.1. ausbucht; gegen den EB-Wert 0 wäre das stets eine Scheinabweichung. */
const ERGEBNISKONTEN = new Set(['0860', '0867', '0868', SAMMELKONTO_ERGEBNIS]);

export interface AnpassungsPosition {
  konto: string;
  name: string;
  ebCent: Cent;
  berechnetCent: Cent;
  /** ebCent − berechnetCent: positiv = Soll nachbuchen, negativ = Haben nachbuchen. */
  differenzCent: Cent;
}

export interface AnpassungsVorschlag {
  abschlussJahr: number;
  datum: string;
  text: string;
  gegenkonto: typeof ANPASSUNGS_GEGENKONTO;
  positionen: AnpassungsPosition[];
  zeilen: ZeileEingabe[];
}

/** Anpassungsbuchung, die jedes Bilanzkonto zum 31.12. des letzten Archivjahres auf den EB-Wert bringt. */
export function anpassungsvorschlag(db: Db): AnpassungsVorschlag | null {
  const max = db.prepare('SELECT MAX(abschluss_jahr) AS jahr FROM migration_ebwert').get() as { jahr: number | null };
  if (max.jahr === null) return null;
  const abschlussJahr = max.jahr;
  const datum = `${abschlussJahr}-12-31`;
  const eb = new Map<string, Cent>();
  for (const r of db
    .prepare('SELECT konto_nummer, SUM(saldo_cent) AS saldo FROM migration_ebwert WHERE abschluss_jahr = ? GROUP BY konto_nummer')
    .all(abschlussJahr) as { konto_nummer: string; saldo: number }[]) {
    eb.set(r.konto_nummer, r.saldo);
  }
  const konten = db.prepare('SELECT nummer, name, typ FROM konto ORDER BY nummer').all() as { nummer: string; name: string; typ: KontoTyp }[];
  const positionen: AnpassungsPosition[] = [];
  for (const k of konten) {
    if (istGuvKonto(k.typ) || ERGEBNISKONTEN.has(k.nummer)) continue;
    const berechnetCent = saldoBis(db, k.nummer, datum);
    const ebCent = eb.get(k.nummer) ?? 0;
    const differenzCent = ebCent - berechnetCent;
    if (differenzCent !== 0) positionen.push({ konto: k.nummer, name: k.name, ebCent, berechnetCent, differenzCent });
  }
  if (positionen.length === 0) return null;
  const zeilen: ZeileEingabe[] = positionen.map((p) => ({
    konto: p.konto,
    seite: p.differenzCent > 0 ? 'soll' : 'haben',
    betragCent: Math.abs(p.differenzCent),
    steuerschluessel: null,
    erzeugtDurchSteuer: false,
  }));
  const netto = positionen.reduce((s, p) => s + p.differenzCent, 0);
  if (netto !== 0) {
    zeilen.push({ konto: ANPASSUNGS_GEGENKONTO, seite: netto > 0 ? 'haben' : 'soll', betragCent: Math.abs(netto), steuerschluessel: null, erzeugtDurchSteuer: false });
  }
  return {
    abschlussJahr,
    datum,
    text: `Anpassung an festgestellte Bilanz 31.12.${abschlussJahr} (Migration)`,
    gegenkonto: ANPASSUNGS_GEGENKONTO,
    positionen,
    zeilen,
  };
}

export function bucheAnpassung(db: Db, buchungen: Buchungen): Buchung {
  const v = anpassungsvorschlag(db);
  if (!v) throw new ValidierungsFehler('Es liegt kein Anpassungsvorschlag vor');
  return buchungen.erstellen({ art: 'manuell', datum: v.datum, text: v.text, zeilen: v.zeilen }, 'migration', 'anpassung');
}
