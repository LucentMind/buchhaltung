import { SAMMELKONTO_ERGEBNIS, SCHRITT_NAMEN, UST_VERRECHNUNG_KONTEN, afaPlan, formatEuro, istAbschlussSchritt, jahrVon, zeitraumKurz } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { Anlagen } from './anlagen';
import { bilanz, guv } from './auswertungen';
import { letzterKontoauszugSaldo } from './bankimport';
import { Geschaeftsjahre } from './geschaeftsjahre';
import { zaehleOffeneKlaerungen } from './klaerung';
import { rechnungsPruefungen } from './rechnung/offenePosten';
import { saldoBis } from './salden';
import { abweichendeZeitraeume } from './ustva';

export type Schweregrad = 'fehler' | 'hinweis';

export type PruefungBereich = 'laufend' | 'abschluss';

export interface Pruefung {
  code: string;
  grad: Schweregrad;
  /** laufend: jetzt beheben (Dashboard, Seitenleiste); abschluss: erst beim Jahresabschluss relevant (Schritte, Steuerkonten). */
  bereich: PruefungBereich;
  text: string;
  buchungId?: number;
  konto?: string;
}

type PruefungOhneBereich = Omit<Pruefung, 'bereich'>;
const ABSCHLUSS_CODES = new Set(['SCHRITT_OFFEN', 'SCHRITT_VERALTET', 'STEUERKONTEN_OFFEN']);
const mitBereich = (p: PruefungOhneBereich): Pruefung => ({ ...p, bereich: ABSCHLUSS_CODES.has(p.code) ? 'abschluss' : 'laufend' });

/** Zähler für Dashboard, Seitenleiste und Assistent: laufende Fehler und Hinweise, Fehler bis zum Abschluss getrennt. */
export function zaehlePruefungen(p: Pruefung[]): { pruefungen: { fehler: number; hinweise: number }; abschlussFehler: number } {
  const laufend = p.filter((x) => x.bereich === 'laufend');
  return {
    pruefungen: { fehler: laufend.filter((x) => x.grad === 'fehler').length, hinweise: laufend.filter((x) => x.grad === 'hinweis').length },
    abschlussFehler: p.filter((x) => x.bereich === 'abschluss' && x.grad === 'fehler').length,
  };
}

export interface SchrittStatusInfo {
  schritt: string;
  status: 'offen' | 'aktuell' | 'veraltet' | 'entfaellt';
}

const KASSE_GRENZE_CENT = 100_000;

export const ARCHIV_UST_HINWEIS = 'Archivjahr: Im Excel-Archiv wurde die Umsatzsteuer ohne Jahresverrechnung gebucht; die Verrechnung ist optional';

/**
 * Abgeschlossenes Jahr, dessen Buchungen alle aus dem Excel-Archiv stammen (herkunft migration, auch die der Ergebnisübernahme).
 * Dort fehlt die USt-Verrechnung zum 31.12. planmäßig; das Archiv hat Erstattungen direkt gegen die Steuerkonten gebucht.
 */
export function istArchivjahr(db: Db, jahr: number): boolean {
  return !!db
    .prepare(
      `SELECT 1 FROM geschaeftsjahr g WHERE g.jahr = ? AND g.status <> 'offen'
         AND EXISTS (SELECT 1 FROM buchung b WHERE b.geschaeftsjahr_id = g.id)
         AND NOT EXISTS (SELECT 1 FROM buchung b WHERE b.geschaeftsjahr_id = g.id AND b.herkunft <> 'migration')`,
    )
    .get(jahr);
}

/** Alle Prüfungen für ein Jahr; `fehler` zuerst, dann `hinweis`. */
export function pruefungen(db: Db, jahr: number, schritte: SchrittStatusInfo[] = []): Pruefung[] {
  const fehler: PruefungOhneBereich[] = [];
  const hinweise: PruefungOhneBereich[] = [];
  const stichtag = `${jahr}-12-31`;

  // Strukturelle Fehler
  for (const r of db
    .prepare(`SELECT b.id, b.belegnummer FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ? AND NOT EXISTS (SELECT 1 FROM buchungszeile z WHERE z.buchung_id = b.id)`)
    .all(jahr) as { id: number; belegnummer: string }[]) {
    fehler.push({ code: 'BUCHUNG_OHNE_ZEILEN', grad: 'fehler', text: `Buchung ${r.belegnummer} hat keine Zeilen`, buchungId: r.id });
  }
  // Archivbuchungen (Import, Anpassung, Ergebnisübernahme) dürfen inaktive Altkonten wie 0867 nutzen.
  for (const r of db
    .prepare(
      `SELECT DISTINCT b.id, b.belegnummer, k.nummer FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id
       JOIN buchungszeile z ON z.buchung_id = b.id JOIN konto k ON k.id = z.konto_id WHERE g.jahr = ? AND k.aktiv = 0 AND b.herkunft <> 'migration'`,
    )
    .all(jahr) as { id: number; belegnummer: string; nummer: string }[]) {
    fehler.push({ code: 'KONTO_INAKTIV', grad: 'fehler', text: `Buchung ${r.belegnummer} nutzt das inaktive Konto ${r.nummer}`, buchungId: r.id, konto: r.nummer });
  }
  for (const r of db
    .prepare(
      `SELECT b.id, b.belegnummer, SUM(CASE z.seite WHEN 'soll' THEN z.betrag_cent ELSE -z.betrag_cent END) AS diff
       FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN buchungszeile z ON z.buchung_id = b.id
       WHERE g.jahr = ? GROUP BY b.id HAVING diff <> 0`,
    )
    .all(jahr) as { id: number; belegnummer: string; diff: number }[]) {
    fehler.push({ code: 'NICHT_AUSGEGLICHEN', grad: 'fehler', text: `Buchung ${r.belegnummer}: Soll und Haben weichen um ${formatEuro(r.diff)} ab`, buchungId: r.id });
  }
  for (const r of db
    .prepare(`SELECT b.id, b.belegnummer, b.datum FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ? AND b.datum NOT LIKE ?`)
    .all(jahr, `${jahr}-%`) as { id: number; belegnummer: string; datum: string }[]) {
    fehler.push({ code: 'DATUM_AUSSERHALB', grad: 'fehler', text: `Buchung ${r.belegnummer} vom ${r.datum} liegt außerhalb des Jahres ${jahr}`, buchungId: r.id });
  }
  for (const r of db
    .prepare(`SELECT b.belegnummer, COUNT(*) AS n FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ? GROUP BY b.belegnummer HAVING n > 1`)
    .all(jahr) as { belegnummer: string; n: number }[]) {
    fehler.push({ code: 'BELEGNUMMER_DOPPELT', grad: 'fehler', text: `Belegnummer ${r.belegnummer} ist ${r.n}-mal vergeben` });
  }

  // Abschlussschritte; die fehlende USt-Verrechnung eines Archivjahres ist nur ein Hinweis
  const archivjahr = schritte.some((s) => s.schritt === 'ust' && s.status === 'offen') && istArchivjahr(db, jahr);
  for (const s of schritte) {
    const name = istAbschlussSchritt(s.schritt) ? SCHRITT_NAMEN[s.schritt] : s.schritt;
    if (s.status === 'offen' && s.schritt === 'ust' && archivjahr) hinweise.push({ code: 'SCHRITT_OFFEN', grad: 'hinweis', text: `Abschlussschritt „${name}“ ist nicht erzeugt. ${ARCHIV_UST_HINWEIS}` });
    else if (s.status === 'offen') fehler.push({ code: 'SCHRITT_OFFEN', grad: 'fehler', text: `Abschlussschritt „${name}“ ist noch nicht erzeugt` });
    if (s.status === 'veraltet') fehler.push({ code: 'SCHRITT_VERALTET', grad: 'fehler', text: `Abschlussschritt „${name}“ passt nicht mehr zu den Buchungen; erneut erzeugen` });
  }

  // Banksaldo gegen Kontoauszug
  for (const k of db.prepare(`SELECT DISTINCT k.nummer FROM kontoauszug_saldo s JOIN konto k ON k.id = s.konto_id WHERE s.datum LIKE ?`).all(`${jahr}-%`) as { nummer: string }[]) {
    const letzter = letzterKontoauszugSaldo(db, k.nummer, jahr);
    if (!letzter) continue;
    const buch = saldoBis(db, k.nummer, letzter.datum);
    if (buch !== letzter.saldoCent) {
      fehler.push({ code: 'BANKSALDO_ABWEICHUNG', grad: 'fehler', text: `Konto ${k.nummer}: Buchsaldo ${formatEuro(buch)} zum ${letzter.datum} weicht vom Kontoauszug ${formatEuro(letzter.saldoCent)} ab`, konto: k.nummer });
    }
  }

  // Geldtransit
  const transit = saldoBis(db, '1360', stichtag);
  if (transit !== 0) fehler.push({ code: 'GELDTRANSIT', grad: 'fehler', text: `Geldtransit 1360 steht zum 31.12. auf ${formatEuro(transit)}`, konto: '1360' });

  // Vorjahre: Ergebnisbuchung und Verwendung
  const vorjahreOhneErgebnis = db
    .prepare(
      `SELECT g.jahr FROM geschaeftsjahr g WHERE g.jahr < ?
       AND EXISTS (SELECT 1 FROM buchung b JOIN buchungszeile z ON z.buchung_id = b.id JOIN konto k ON k.id = z.konto_id
                   WHERE b.geschaeftsjahr_id = g.id AND k.typ IN ('aufwand', 'ertrag') AND COALESCE(b.abschluss_schritt, '') <> 'ergebnis')
       AND NOT EXISTS (SELECT 1 FROM buchung b WHERE b.geschaeftsjahr_id = g.id AND b.abschluss_schritt = 'ergebnis')
       ORDER BY g.jahr`,
    )
    .all(jahr) as { jahr: number }[];
  for (const v of vorjahreOhneErgebnis) {
    fehler.push({ code: 'VORJAHR_OHNE_ERGEBNIS', grad: 'fehler', text: `Jahr ${v.jahr} hat keine Ergebnisbuchung; Abschluss ${v.jahr} durchführen oder Ergebnisübernahme ausführen` });
  }
  // Zum 01.01. des Jahres muss das Sammelkonto null sein: Ergebnisbuchung 31.12. des Vorjahres plus Verwendung 01.01. des Jahres.
  const sammel = saldoBis(db, SAMMELKONTO_ERGEBNIS, `${jahr}-01-01`);
  if (sammel !== 0) {
    fehler.push({ code: 'VORJAHR_OHNE_VERWENDUNG', grad: 'fehler', text: `Sammelkonto ${SAMMELKONTO_ERGEBNIS} steht zum 01.01.${jahr} auf ${formatEuro(sammel)}; Ergebnisverwendung des Vorjahres fehlt`, konto: SAMMELKONTO_ERGEBNIS });
  }

  // Hinweise
  const ustGebucht = db.prepare(`SELECT 1 FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ? AND b.abschluss_schritt = 'ust'`).get(jahr);
  if (!ustGebucht) {
    const offen = UST_VERRECHNUNG_KONTEN.map((k) => [k, saldoBis(db, k, stichtag)] as const).filter(([, s]) => s !== 0);
    if (offen.length > 0) {
      hinweise.push({ code: 'STEUERKONTEN_OFFEN', grad: 'hinweis', text: `Steuerkonten zum 31.12. nicht verrechnet: ${offen.map(([k, s]) => `${k} ${formatEuro(s)}`).join(', ')}` });
    }
  }
  const kasse = saldoBis(db, '1000', stichtag);
  if (kasse > KASSE_GRENZE_CENT) hinweise.push({ code: 'KASSE_HOCH', grad: 'hinweis', text: `Kassenbestand ${formatEuro(kasse)} liegt über ${formatEuro(KASSE_GRENZE_CENT)}`, konto: '1000' });
  const kasseBewegt = db
    .prepare(`SELECT 1 FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id WHERE g.jahr = ? AND k.nummer = '1000'`)
    .get(jahr);
  if (kasse !== 0 && !kasseBewegt) hinweise.push({ code: 'KASSE_UNVERAENDERT', grad: 'hinweis', text: `Kasse 1000 hat im Jahr ${jahr} keine Bewegung bei Bestand ${formatEuro(kasse)}`, konto: '1000' });

  const nummern = (db.prepare(`SELECT b.belegnummer FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ? AND b.belegnummer GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][0-9]'`).all(jahr) as { belegnummer: string }[]).map((r) => r.belegnummer);
  const jeMonat = new Map<string, number[]>();
  for (const n of nummern) jeMonat.set(n.slice(0, 7), [...(jeMonat.get(n.slice(0, 7)) ?? []), Number(n.slice(8))]);
  for (const [monat, liste] of [...jeMonat.entries()].sort()) {
    const sortiert = [...new Set(liste)].sort((a, b) => a - b);
    const fehlend: number[] = [];
    for (let i = 1; i <= (sortiert.at(-1) ?? 0); i++) if (!sortiert.includes(i)) fehlend.push(i);
    if (fehlend.length > 0) hinweise.push({ code: 'BELEGNUMMER_LUECKE', grad: 'hinweis', text: `Belegnummern ${monat}: fehlend ${fehlend.map((n) => String(n).padStart(3, '0')).join(', ')}` });
  }

  const klaerungen = zaehleOffeneKlaerungen(db, jahr);
  if (klaerungen > 0) hinweise.push({ code: 'KLAERUNG_OFFEN', grad: 'hinweis', text: `${klaerungen} offene Einträge in der Klärungsliste` });

  const BELEG_GRENZE_CENT = 15_000;
  for (const r of db
    .prepare(
      `SELECT b.id, b.belegnummer, b.text, SUM(CASE z.seite WHEN 'soll' THEN z.betrag_cent ELSE 0 END) AS summe
       FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN buchungszeile z ON z.buchung_id = b.id
       WHERE g.jahr = ? AND b.herkunft IN ('manuell', 'vorlage', 'bankimport') AND b.storno_fuer_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM beleg x WHERE x.buchung_id = b.id)
         AND NOT EXISTS (SELECT 1 FROM buchung s WHERE s.storno_fuer_id = b.id)
       GROUP BY b.id HAVING summe > ? ORDER BY b.datum, b.belegnummer`,
    )
    .all(jahr, BELEG_GRENZE_CENT) as { id: number; belegnummer: string; text: string; summe: number }[]) {
    hinweise.push({ code: 'BELEG_FEHLT', grad: 'hinweis', text: `Buchung ${r.belegnummer} „${r.text}“ über ${formatEuro(r.summe)} hat keinen Beleg`, buchungId: r.id });
  }

  const unzugeordnet = [...bilanz(db, jahr).nichtZugeordnet, ...guv(db, jahr).nichtZugeordnet];
  for (const k of unzugeordnet) {
    hinweise.push({ code: 'KONTO_NICHT_ZUGEORDNET', grad: 'hinweis', text: `Konto ${k.konto} ${k.name} (${k.typ}) hat keinen Bilanz-/GuV-Posten; Kontotyp oder Nummernbereich prüfen`, konto: k.konto });
  }

  for (const a of new Anlagen(db, new Geschaeftsjahre(db)).liste()) {
    if (a.abgangDatum === null || jahrVon(a.abgangDatum) !== jahr) continue;
    const eintrag = afaPlan(a, jahr).find((j) => j.jahr === jahr);
    if (eintrag && eintrag.buchwertEndeCent > 0) {
      hinweise.push({ code: 'ANLAGE_ABGANG_RESTWERT', grad: 'hinweis', text: `Anlage „${a.bezeichnung}“ ist am ${a.abgangDatum} abgegangen und hat noch ${formatEuro(eintrag.buchwertEndeCent)} Restbuchwert; Abgang manuell buchen` });
    }
  }

  for (const a of abweichendeZeitraeume(db, jahr)) {
    hinweise.push({ code: 'USTVA_ABWEICHUNG', grad: 'hinweis', text: `Voranmeldung ${zeitraumKurz(jahr, a.zeitraum)} weicht von den Büchern ab (Kz ${a.abweichungen.map((x) => x.kennzahl).join(', ')}); berichtigte Voranmeldung prüfen` });
  }

  for (const b of rechnungsPruefungen(db, jahr)) (b.grad === 'fehler' ? fehler : hinweise).push(b);
  return [...fehler, ...hinweise].map(mitBereich);
}
