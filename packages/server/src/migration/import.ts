import { formatEuro, kontoTypVorschlag, parseBetrag, parseDatum, steuerSplit, steuerschluesselNachCode, STEUERSCHLUESSEL_CODES, type Cent, type SteuerschluesselCode, type ZeileEingabe } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { Buchungen } from '../dienste/buchungen';
import { Geschaeftsjahre } from '../dienste/geschaeftsjahre';
import { schreibeKlaerung } from '../dienste/klaerung';
import { saldoBis } from '../dienste/salden';
import { ValidierungsFehler } from '../fehler';
import type { RohZeile } from './excel';

export interface EbAbgleich {
  abschlussJahr: number;
  konto: string;
  excelCent: Cent;
  berechnetCent: Cent;
  differenzCent: Cent;
}

export interface ImportBericht {
  buchungenJeJahr: Record<string, number>;
  ebWerte: number;
  klaerungen: number;
  /** Anzahl Buchungen, bei denen der Import über die Spalte „Steuer“ eine Steuerzeile erzeugt hat. */
  steuerSplits: number;
  reparaturen: string[];
  hinweise: string[];
  ebAbgleich: EbAbgleich[];
  /** Summe der EB-Salden je Abschlussjahr (Soll positiv); sollte jeweils 0 sein. */
  ebSummenJeJahr: Record<string, number>;
  abgeschlosseneJahre: number[];
  offeneJahre: number[];
  /** Höchstes „Abschluss JJJJ“ der EB-Zeilen; Bezugsjahr für den Anpassungsvorschlag. */
  letztesArchivJahr: number | null;
}

export interface ImportOptionen {
  ersetzen?: boolean;
  jetzt?: () => number;
  /** Gemeinsamer Dienst der laufenden App; nach dem Import werden dessen Entsperrungen aufgehoben. */
  jahre?: Geschaeftsjahre;
}

const EB_KONTO = '9000';
const FINANZKONTEN = new Set(['1000', '1200', '1360']);

/** Baut die Buchungszeilen einer Archivzeile; mit Steuerschlüssel wie die Buchungsmaske (Finanzkonto brutto, Sachkonto netto, Steuerzeile auf der Seite des Sachkontos). */
export function zeilenMitSteuer(sollkonto: string, habenkonto: string, bruttoCent: Cent, steuer: string): { zeilen: ZeileEingabe[]; hinweis?: string } | { fehler: string } {
  const code = steuer.trim().toUpperCase();
  const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: Cent, steuerschluessel: SteuerschluesselCode | null = null, erzeugtDurchSteuer = false): ZeileEingabe =>
    ({ konto, seite, betragCent, steuerschluessel, erzeugtDurchSteuer });

  if (code === '' || code === 'KEIN' || code === 'FREI') {
    const frei = (konto: string): SteuerschluesselCode | null => (code === 'FREI' && !FINANZKONTEN.has(konto) ? 'FREI' : null);
    return { zeilen: [zeile(sollkonto, 'soll', bruttoCent, frei(sollkonto)), zeile(habenkonto, 'haben', bruttoCent, frei(habenkonto))] };
  }
  if (!(STEUERSCHLUESSEL_CODES as string[]).includes(code)) return { fehler: `Unbekannter Steuerschlüssel ${steuer}` };
  const schluessel = steuerschluesselNachCode(code as SteuerschluesselCode);
  if (schluessel.nurRechnung) return { fehler: `Steuerschlüssel ${code} ist Rechnungen vorbehalten (Ist-Versteuerung)` };

  const sollIstFinanz = FINANZKONTEN.has(sollkonto);
  if (sollIstFinanz === FINANZKONTEN.has(habenkonto)) return { fehler: 'Steuerschlüssel nur mit genau einem Finanzkonto (1000/1200/1360) möglich' };
  const sachSeite = sollIstFinanz ? 'haben' : 'soll';
  const { nettoCent, steuerCent } = steuerSplit(bruttoCent, schluessel.satzProzent);
  const sachzeile = zeile(sollIstFinanz ? habenkonto : sollkonto, sachSeite, nettoCent, schluessel.code);
  const steuerzeilen = steuerCent > 0 && schluessel.steuerkonto ? [zeile(schluessel.steuerkonto, sachSeite, steuerCent, null, true)] : [];
  const finanzzeile = zeile(sollIstFinanz ? sollkonto : habenkonto, sollIstFinanz ? 'soll' : 'haben', bruttoCent);
  return { zeilen: sollIstFinanz ? [finanzzeile, sachzeile, ...steuerzeilen] : [sachzeile, ...steuerzeilen, finanzzeile] };
}

function istEbZeile(z: RohZeile): boolean {
  return z.belegnummer.toUpperCase() === 'EB' || z.sollkonto === EB_KONTO || z.habenkonto === EB_KONTO;
}

/** Jahr des Abschlusses aus dem Text „EB-Wert (Abschluss 2023)“, sonst Jahr des Datums minus eins. */
function abschlussJahrAus(z: RohZeile): number {
  const m = /Abschluss\s+(\d{4})/.exec(z.text);
  if (m) return Number(m[1]);
  return Number(parseDatum(z.datum).iso.slice(0, 4)) - 1;
}

function leereDatenbank(db: Db): void {
  db.exec(`DELETE FROM buchungszeile; DELETE FROM buchung; DELETE FROM klaerung; DELETE FROM migration_ebwert;
           DELETE FROM aenderungsprotokoll; DELETE FROM geschaeftsjahr;
           DELETE FROM einstellung WHERE schluessel LIKE 'rueckstellung_ueberschrieben_%';`);
}

function stelleKontoSicher(db: Db, nummer: string, hinweise: string[]): void {
  if (db.prepare('SELECT 1 FROM konto WHERE nummer = ?').get(nummer)) return;
  db.prepare('INSERT INTO konto (nummer, name, typ, aktiv) VALUES (?, ?, ?, 1)').run(nummer, `Konto ${nummer} (aus Archiv)`, kontoTypVorschlag(nummer));
  hinweise.push(`Konto ${nummer} war nicht vorbelegt und wurde mit Typ „${kontoTypVorschlag(nummer)}“ angelegt; Name und Typ in den Einstellungen prüfen.`);
}

export function importiereArchiv(db: Db, zeilen: RohZeile[], optionen: ImportOptionen = {}): ImportBericht {
  const vorhanden = (db.prepare('SELECT COUNT(*) AS n FROM buchung').get() as { n: number }).n;
  if (vorhanden > 0 && !optionen.ersetzen) throw new ValidierungsFehler('Datenbank ist nicht leer; Import nur mit „ersetzen“');

  const bericht: ImportBericht = { buchungenJeJahr: {}, ebWerte: 0, klaerungen: 0, steuerSplits: 0, reparaturen: [], hinweise: [], ebAbgleich: [], ebSummenJeJahr: {}, abgeschlosseneJahre: [], offeneJahre: [], letztesArchivJahr: null };
  const jahre = optionen.jahre ?? new Geschaeftsjahre(db, optionen.jetzt);
  const buchungen = new Buchungen(db, jahre);
  const ebInsert = db.prepare('INSERT INTO migration_ebwert (abschluss_jahr, konto_nummer, saldo_cent, quelle_zeile, text) VALUES (?, ?, ?, ?, ?)');
  const belegnummernJeJahr = new Map<number, Set<string>>();
  const jahreMitDaten = new Set<number>();
  const negativeEbZeilen = new Map<number, number[]>();

  db.transaction(() => {
    if (optionen.ersetzen) leereDatenbank(db);
    let letztesJahr: number | null = null;

    for (const z of zeilen) {
      const ref = `Zeile ${z.zeile}`;
      let betragCent: Cent;
      try {
        betragCent = parseBetrag(z.betrag);
      } catch (e) {
        schreibeKlaerung(db, { quelle: 'migration', quelleReferenz: ref, text: z.text || '(ohne Text)', hinweis: `Betrag unlesbar: ${String(z.betrag)}` });
        bericht.klaerungen++;
        continue;
      }

      if (istEbZeile(z)) {
        const konto = z.sollkonto === EB_KONTO ? z.habenkonto : z.sollkonto;
        const saldo = konto === z.sollkonto ? betragCent : -betragCent;
        const abschlussJahr = abschlussJahrAus(z);
        ebInsert.run(abschlussJahr, konto, saldo, z.zeile, z.text);
        bericht.ebWerte++;
        if (betragCent < 0) negativeEbZeilen.set(abschlussJahr, [...(negativeEbZeilen.get(abschlussJahr) ?? []), z.zeile]);
        if (betragCent < 0) bericht.reparaturen.push(`${ref}: negativer EB-Wert ${formatEuro(betragCent)} für Konto ${konto}, Vorzeichen als Haben gedeutet`);
        continue;
      }

      // Datum
      let datum: string;
      if (z.datum === '' || z.datum === null || z.datum === undefined) {
        if (letztesJahr === null) {
          schreibeKlaerung(db, { quelle: 'migration', quelleReferenz: ref, betragCent, text: z.text, hinweis: 'Kein Datum und kein Vorgängerjahr' });
          bericht.klaerungen++;
          continue;
        }
        datum = `${letztesJahr}-12-31`;
        bericht.reparaturen.push(`${ref}: kein Datum, auf ${datum} gesetzt`);
      } else {
        try {
          const d = parseDatum(z.datum);
          datum = d.iso;
          if (d.reparatur) bericht.reparaturen.push(`${ref}: ${d.reparatur}`);
        } catch {
          schreibeKlaerung(db, { quelle: 'migration', quelleReferenz: ref, betragCent, text: z.text, hinweis: `Datum unlesbar: ${String(z.datum)}` });
          bericht.klaerungen++;
          continue;
        }
      }
      const jahr = Number(datum.slice(0, 4));
      jahreMitDaten.add(jahr);
      jahre.sicherstellen(jahr);

      // Konten fehlen → Klärung
      if (!z.sollkonto || !z.habenkonto) {
        const istBankgebuehr = /bankgeb/i.test(z.text);
        schreibeKlaerung(db, {
          quelle: 'migration', quelleReferenz: ref, datum, betragCent, text: z.text,
          vorschlagKonto: istBankgebuehr ? '4970' : null,
          vorschlagGegenkonto: istBankgebuehr ? '1200' : null,
          vorschlagSteuerschluessel: istBankgebuehr ? 'KEIN' : null,
          hinweis: 'Soll- oder Habenkonto fehlt im Archiv',
        });
        bericht.klaerungen++;
        letztesJahr = jahr;
        continue;
      }

      let sollkonto = z.sollkonto;
      let habenkonto = z.habenkonto;
      if (betragCent < 0) {
        [sollkonto, habenkonto] = [habenkonto, sollkonto];
        betragCent = -betragCent;
        bericht.reparaturen.push(`${ref}: negativer Betrag, Seiten vertauscht`);
      }
      const aufgeteilt = zeilenMitSteuer(sollkonto, habenkonto, betragCent, z.steuer);
      if ('fehler' in aufgeteilt) {
        schreibeKlaerung(db, { quelle: 'migration', quelleReferenz: ref, datum, betragCent, text: z.text, hinweis: aufgeteilt.fehler });
        bericht.klaerungen++;
        letztesJahr = jahr;
        continue;
      }
      stelleKontoSicher(db, sollkonto, bericht.hinweise);
      stelleKontoSicher(db, habenkonto, bericht.hinweise);

      // Belegnummer
      const vergeben = belegnummernJeJahr.get(jahr) ?? new Set<string>();
      belegnummernJeJahr.set(jahr, vergeben);
      let belegnummer: string | undefined = z.belegnummer || undefined;
      if (belegnummer && vergeben.has(belegnummer)) {
        let n = 2;
        while (vergeben.has(`${belegnummer}-${n}`)) n++;
        bericht.reparaturen.push(`${ref}: Belegnummer ${belegnummer} doppelt, als ${belegnummer}-${n} übernommen`);
        belegnummer = `${belegnummer}-${n}`;
      }

      const steuerzeile = aufgeteilt.zeilen.find((x) => x.erzeugtDurchSteuer);
      const sachzeile = aufgeteilt.zeilen.find((x) => x.steuerschluessel !== null && x.steuerschluessel !== 'FREI');
      if (steuerzeile) bericht.steuerSplits++;
      if (sachzeile && z.nettoNebenspalte !== null) {
        const nebenCent = Math.round(z.nettoNebenspalte * 100);
        if (Math.abs(nebenCent - sachzeile.betragCent) > 1) {
          bericht.hinweise.push(`${ref}: Netto laut Nebenspalte ${formatEuro(nebenCent)} weicht vom berechneten Netto ${formatEuro(sachzeile.betragCent)} ab`);
        }
      }
      if (!z.steuer && (z.nettoNebenspalte !== null || z.ustNebenspalte !== null)) {
        const netto = z.nettoNebenspalte === null ? '?' : formatEuro(Math.round(z.nettoNebenspalte * 100));
        const ust = z.ustNebenspalte === null ? '?' : formatEuro(Math.round(z.ustNebenspalte * 100));
        bericht.hinweise.push(`${ref}: Netto/USt in Nebenspalten (${netto} / ${ust}), brutto importiert; bei Bedarf nachträglich splitten`);
      }

      const b = buchungen.erstellen(
        {
          art: 'manuell', datum, belegnummer, text: z.text || '(ohne Text)',
          zeilen: aufgeteilt.zeilen,
        },
        'migration',
      );
      vergeben.add(b.belegnummer);
      bericht.buchungenJeJahr[String(jahr)] = (bericht.buchungenJeJahr[String(jahr)] ?? 0) + 1;
      letztesJahr = jahr;
    }

    // Jahre schließen: alle vor dem letzten Archivjahr (höchstes „Abschluss JJJJ“ der EB-Zeilen);
    // ohne EB-Zeilen alle außer dem letzten Jahr mit Daten.
    const sortiert = [...jahreMitDaten].sort((a, b) => a - b);
    const maxEb = db.prepare('SELECT MAX(abschluss_jahr) AS jahr FROM migration_ebwert').get() as { jahr: number | null };
    bericht.letztesArchivJahr = maxEb.jahr;
    const ersteOffene = maxEb.jahr ?? sortiert.at(-1) ?? Number.POSITIVE_INFINITY;
    for (const j of sortiert) {
      if (j >= ersteOffene) {
        bericht.offeneJahre.push(j);
        continue;
      }
      jahre.abschliessen(j, 'migriert');
      bericht.abgeschlosseneJahre.push(j);
    }
    if (maxEb.jahr !== null && !jahreMitDaten.has(maxEb.jahr)) {
      jahre.sicherstellen(maxEb.jahr);
      bericht.offeneJahre.unshift(maxEb.jahr);
    }

    // EB-Abgleich
    const ebWerte = db.prepare('SELECT abschluss_jahr, konto_nummer, SUM(saldo_cent) AS saldo FROM migration_ebwert GROUP BY abschluss_jahr, konto_nummer ORDER BY abschluss_jahr, konto_nummer').all() as { abschluss_jahr: number; konto_nummer: string; saldo: number }[];
    for (const e of ebWerte) {
      const existiert = db.prepare('SELECT 1 FROM konto WHERE nummer = ?').get(e.konto_nummer);
      const berechnet = existiert ? saldoBis(db, e.konto_nummer, `${e.abschluss_jahr}-12-31`) : 0;
      bericht.ebAbgleich.push({ abschlussJahr: e.abschluss_jahr, konto: e.konto_nummer, excelCent: e.saldo, berechnetCent: berechnet, differenzCent: berechnet - e.saldo });
    }

    // Die EB-Werte eines Abschlusses müssen sich zu 0 aufheben (Gegenkonto 9000); sonst stimmt ein Vorzeichen nicht.
    const summen = db.prepare('SELECT abschluss_jahr, SUM(saldo_cent) AS summe FROM migration_ebwert GROUP BY abschluss_jahr ORDER BY abschluss_jahr').all() as { abschluss_jahr: number; summe: number }[];
    for (const s of summen) {
      bericht.ebSummenJeJahr[String(s.abschluss_jahr)] = s.summe;
      if (s.summe === 0) continue;
      const zeilenNr = (negativeEbZeilen.get(s.abschluss_jahr) ?? []).join(', ') || 'keine negativen';
      bericht.hinweise.push(`EB-Werte Abschluss ${s.abschluss_jahr} nicht ausgeglichen (Summe ${formatEuro(s.summe)}); Vorzeichen der EB-Zeilen ${zeilenNr} prüfen`);
    }
    jahre.alleEntsperrungenAufheben();
  })();

  return bericht;
}

export { berichtAlsMarkdown } from './bericht';
