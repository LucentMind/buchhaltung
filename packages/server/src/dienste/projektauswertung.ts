import {
  afaPlan, guvPosten, kategorieName, kategorieVon, kumuliere, umlageJahr,
  type AuswertungModus, type Cent, type Kategorie, type KategorieWert, type Projekt, type ProjektAnlageZeile, type ProjektDetail, type ProjektHinweis,
  type ProjektKategorieZeile, type ProjektMonat, type ProjektVergleich, type ProjektZeile, type UmlageJahr, type UmlageZeile,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { AppFehler } from '../fehler';
import type { Anlagen } from './anlagen';
import { guv } from './auswertungen';
import { holeProjekt, kategorieUeberschreibungen, leseProjekte, leseProjektEinstellung } from './projekte';

export class KontrollsummeFehler extends AppFehler {
  constructor(jahr: number, differenzCent: Cent) {
    super('KONTROLLSUMME', `Die Projektrechnung ${jahr} weicht um ${differenzCent} Cent vom Jahresergebnis der GuV ab`, 500, { jahr, differenzCent });
    this.name = 'KontrollsummeFehler';
  }
}

// Gleicher Filter wie guvSalden: GuV-Konten des Geschäftsjahres ohne die Ergebnisbuchung. Wert = −Saldo (Ertrag positiv).
const ZEILEN_SQL = `SELECT CAST(substr(b.datum, 6, 2) AS INTEGER) AS monat, k.nummer AS konto, k.typ, bp.projekt_id,
    -COALESCE(SUM(CASE z.seite WHEN 'soll' THEN z.betrag_cent ELSE -z.betrag_cent END), 0) AS wert
  FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id
  JOIN konto k ON k.id = z.konto_id LEFT JOIN buchung_projekt bp ON bp.buchung_id = b.id
  WHERE g.jahr = ? AND k.typ IN ('aufwand', 'ertrag') AND COALESCE(b.abschluss_schritt, '') <> 'ergebnis'
  GROUP BY monat, k.nummer, k.typ, bp.projekt_id HAVING wert <> 0`;

interface Roh { monat: number; konto: string; typ: 'aufwand' | 'ertrag'; projekt_id: number | null; wert: Cent }
interface Kennwerte { umsatzCent: Cent; direkteKostenCent: Cent; deckungsbeitragCent: Cent; umlageCent: Cent; ergebnisCent: Cent }

const NULL_WERTE: Kennwerte = { umsatzCent: 0, direkteKostenCent: 0, deckungsbeitragCent: 0, umlageCent: 0, ergebnisCent: 0 };
const marge = (umsatz: Cent, ergebnis: Cent): number | null => (umsatz > 0 ? Math.round((ergebnis / umsatz) * 1000) / 10 : null);

function zeile(p: Projekt, w: Kennwerte, schluessel: number | null, umlageAnteil: number, vorjahr: Kennwerte | null): ProjektZeile {
  return {
    projektId: p.id, name: p.name, kuerzel: p.kuerzel, ton: p.ton, status: p.status,
    umsatzCent: w.umsatzCent, direkteKostenCent: w.direkteKostenCent, deckungsbeitragCent: w.deckungsbeitragCent,
    schluessel, umlageAnteil, umlageCent: w.umlageCent, ergebnisCent: w.ergebnisCent, margeProzent: marge(w.umsatzCent, w.ergebnisCent),
    vorjahr: vorjahr ? { umsatzCent: vorjahr.umsatzCent, ergebnisCent: vorjahr.ergebnisCent } : null,
  };
}

/** umlageJahr erwartet die Projekt-ids aufsteigend (Reihenfolge bei gleichen Rundungsresten). */
const projektIds = (projekte: Projekt[]): number[] => projekte.map((p) => p.id).sort((a, b) => a - b);

export class Projektauswertung {
  constructor(private readonly db: Db, private readonly anlagen: Anlagen) {}

  private gibtJahr(jahr: number): boolean {
    return this.db.prepare('SELECT 1 FROM geschaeftsjahr WHERE jahr = ?').get(jahr) !== undefined;
  }

  private offen(jahr: number): boolean {
    return (this.db.prepare('SELECT status FROM geschaeftsjahr WHERE jahr = ?').get(jahr) as { status: string } | undefined)?.status === 'offen';
  }

  private jahreZwischen(von: number, bis: number): number[] {
    return (this.db.prepare('SELECT jahr FROM geschaeftsjahr WHERE jahr BETWEEN ? AND ? ORDER BY jahr').all(von, bis) as { jahr: number }[]).map((r) => r.jahr);
  }

  /** Umlage eines Jahres samt Prüfung gegen das Jahresergebnis der GuV. */
  private jahrDaten(jahr: number, ids: number[], startjahr: number): UmlageJahr {
    const ueber = kategorieUeberschreibungen(this.db);
    const zeilen: UmlageZeile[] = [];
    let ertragsteuer = 0;
    for (const r of this.db.prepare(ZEILEN_SQL).all(jahr) as Roh[]) {
      const posten = guvPosten({ konto: r.konto, name: '', typ: r.typ, saldoCent: 0 });
      if (posten === 'ERTRAGSTEUER') {
        ertragsteuer += r.wert;
        continue;
      }
      zeilen.push({ monat: r.monat, projektId: r.projekt_id, umsatz: posten === 'UMSATZ', kategorie: kategorieVon(r.konto, r.typ, ueber.get(r.konto)) ?? 'sonstiges', wertCent: r.wert });
    }
    const j = umlageJahr({ jahr, projektIds: ids, zeilen, ertragsteuerCent: ertragsteuer, verteilen: jahr >= startjahr });
    const ist = j.projekte.reduce((s, p) => s + p.ergebnisCent, 0) + j.nichtVerteiltCent + j.ertragsteuerCent;
    const soll = guv(this.db, jahr).jahresergebnisCent;
    if (ist !== soll) throw new KontrollsummeFehler(jahr, ist - soll);
    return j;
  }

  private afaHinweise(jahr: number, j: UmlageJahr): ProjektHinweis[] {
    const gebucht = this.db.prepare(`SELECT 1 FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE g.jahr = ? AND b.abschluss_schritt = 'afa' LIMIT 1`).get(jahr);
    if (!gebucht) return [];
    const anlagen = this.anlagen.liste();
    return j.projekte.flatMap((p): ProjektHinweis[] => {
      const sollCent = anlagen.filter((a) => a.projektId === p.projektId).reduce((s, a) => s + (afaPlan(a, jahr).find((x) => x.jahr === jahr)?.afaCent ?? 0), 0);
      const gebuchtCent = -(p.kategorien.afa?.direktCent ?? 0);
      return sollCent === gebuchtCent ? [] : [{ art: 'afa_abweichung', jahr, projektId: p.projektId, gebuchtCent, sollCent }];
    });
  }

  private hinweise(jahre: UmlageJahr[], mitAfa: boolean): ProjektHinweis[] {
    const h: ProjektHinweis[] = [];
    for (const j of jahre) if (j.umsatzOhneProjektCent !== 0) h.push({ art: 'umsatz_ohne_projekt', jahr: j.jahr, cent: j.umsatzOhneProjektCent });
    for (const j of jahre) if (this.offen(j.jahr)) h.push({ art: 'vorlaeufig', jahr: j.jahr });
    if (mitAfa) for (const j of jahre) h.push(...this.afaHinweise(j.jahr, j));
    return h;
  }

  vergleich(jahr: number, modus: AuswertungModus): ProjektVergleich {
    const projekte = leseProjekte(this.db);
    const ids = projektIds(projekte);
    const { umlageStartjahr: startjahr } = leseProjektEinstellung(this.db);
    if (modus === 'jahr') {
      const j = this.jahrDaten(jahr, ids, startjahr);
      const vj = this.gibtJahr(jahr - 1) ? this.jahrDaten(jahr - 1, ids, startjahr) : null;
      const zeilen = projekte.map((p) => {
        const w = j.projekte.find((x) => x.projektId === p.id)!;
        const anteil = j.gemeinkostenCent === 0 || j.nichtVerteiltCent !== 0 ? 0 : w.umlageCent / j.gemeinkostenCent;
        return zeile(p, w, jahr >= startjahr ? w.schluessel : null, anteil, vj ? (vj.projekte.find((x) => x.projektId === p.id) ?? NULL_WERTE) : null);
      });
      return {
        jahr, modus, startjahr, vorlaeufig: this.offen(jahr), projekte: zeilen, nichtVerteiltCent: j.nichtVerteiltCent, ertragsteuerCent: j.ertragsteuerCent,
        jahresergebnisCent: j.jahresergebnisCent, hinweise: this.hinweise([j], true),
      };
    }
    const jahre = this.jahreZwischen(startjahr, jahr).map((y) => this.jahrDaten(y, ids, startjahr));
    const k = kumuliere(jahre);
    const vorher = jahr - 1 >= startjahr ? kumuliere(jahre.filter((j) => j.jahr < jahr)) : null;
    const zeilen = projekte.map((p) => {
      const w = k.projekte.find((x) => x.projektId === p.id);
      return zeile(p, w ?? NULL_WERTE, null, w?.umlageAnteil ?? 0, vorher ? (vorher.projekte.find((x) => x.projektId === p.id) ?? NULL_WERTE) : null);
    });
    return {
      jahr, modus, startjahr, vorlaeufig: jahre.some((j) => this.offen(j.jahr)), projekte: zeilen, nichtVerteiltCent: k.nichtVerteiltCent,
      ertragsteuerCent: k.ertragsteuerCent, jahresergebnisCent: k.jahresergebnisCent, hinweise: this.hinweise(jahre, false),
    };
  }

  detail(projektId: number, jahr: number, modus: AuswertungModus): ProjektDetail {
    const projekt = holeProjekt(this.db, projektId);
    const ids = projektIds(leseProjekte(this.db));
    const { umlageStartjahr: startjahr } = leseProjektEinstellung(this.db);
    const jahrV = this.vergleich(jahr, 'jahr');
    const kumV = this.vergleich(jahr, 'kumuliert');
    const jahrZeile = jahrV.projekte.find((p) => p.projektId === projektId)!;
    const kumuliertZeile = kumV.projekte.find((p) => p.projektId === projektId)!;

    // Ausgewertet wird ab dem Startjahr; das gewählte Jahr gehört immer dazu, damit der Modus „jahr“ zwölf Monate liefert.
    const jahreListe = [...new Set([...this.jahreZwischen(startjahr, jahr), jahr])].sort((a, b) => a - b);
    const jahre = jahreListe.map((y) => this.jahrDaten(y, ids, startjahr));
    const projektJahr = (j: UmlageJahr) => j.projekte.find((p) => p.projektId === projektId)!;

    const reihe: ProjektMonat[] = [];
    let kumuliert = 0;
    for (const j of jahre) {
      projektJahr(j).monate.forEach((m, i) => {
        kumuliert += m.ergebnisCent;
        reihe.push({ monat: `${j.jahr}-${String(i + 1).padStart(2, '0')}`, ...m, kumuliertCent: kumuliert });
      });
    }
    let monate: ProjektMonat[];
    if (modus === 'jahr') monate = reihe.filter((m) => m.monat.startsWith(`${jahr}-`));
    else {
      // Ab Projektstart, frühestens ab Januar des Startjahres; Werte davor (ab Startjahr) stehen im ersten gezeigten Monat, damit Σ Monate = Kumuliert.
      const projektStart = projekt.startDatum.slice(0, 7);
      const beginn = projektStart > `${startjahr}-01` ? projektStart : `${startjahr}-01`;
      const davor = reihe.filter((m) => m.monat >= `${startjahr}-01` && m.monat < beginn);
      monate = reihe.filter((m) => m.monat >= beginn).map((m) => ({ ...m }));
      const erster = monate[0];
      if (erster) {
        for (const m of davor) {
          erster.einnahmenCent += m.einnahmenCent;
          erster.ausgabenCent += m.ausgabenCent;
          erster.umlageCent += m.umlageCent;
          erster.ergebnisCent += m.ergebnisCent;
        }
      }
    }

    const kumSumme = kumuliere(jahre.filter((j) => j.jahr >= startjahr)).projekte.find((p) => p.projektId === projektId);
    const quelle: Partial<Record<Kategorie, KategorieWert>> = (modus === 'jahr' ? projektJahr(jahre.find((j) => j.jahr === jahr)!).kategorien : kumSumme?.kategorien) ?? {};
    // Vorjahr wie im Vergleich: Werte des Vorjahrs, wenn das Geschäftsjahr existiert (auch vor dem Startjahr).
    const vorQuelle = modus === 'jahr' && this.gibtJahr(jahr - 1)
      ? projektJahr(jahre.find((j) => j.jahr === jahr - 1) ?? this.jahrDaten(jahr - 1, ids, startjahr)).kategorien
      : null;
    const umsatz = (modus === 'jahr' ? jahrZeile : kumuliertZeile).umsatzCent;
    const kategorien: ProjektKategorieZeile[] = (Object.entries(quelle) as [Kategorie, KategorieWert][])
      .filter(([, w]) => w.direktCent !== 0 || w.umlageCent !== 0)
      .map(([k, w]) => ({
        kategorie: k, name: kategorieName(k), direktCent: w.direktCent, umlageCent: w.umlageCent,
        vorjahrCent: vorQuelle ? (vorQuelle[k]?.direktCent ?? 0) + (vorQuelle[k]?.umlageCent ?? 0) : null,
        anteilUmsatz: umsatz > 0 ? (w.direktCent + w.umlageCent) / umsatz : null,
      }))
      .sort((a, b) => Math.abs(b.direktCent + b.umlageCent) - Math.abs(a.direktCent + a.umlageCent));

    const spiegel = new Map(this.anlagen.anlagenspiegel(jahr).map((z) => [z.anlageId, z]));
    const anlagen: ProjektAnlageZeile[] = this.anlagen.liste().filter((a) => a.projektId === projektId).map((a) => ({
      anlageId: a.id, bezeichnung: a.bezeichnung, anschaffungDatum: a.anschaffungDatum, anschaffungCent: a.anschaffungCent,
      afaJahrCent: spiegel.get(a.id)?.afaJahrCent ?? 0, buchwertEndeCent: spiegel.get(a.id)?.buchwertEndeCent ?? 0, abgangDatum: a.abgangDatum,
    }));

    const v = modus === 'jahr' ? jahrV : kumV;
    const hinweise = v.hinweise.filter((h) => h.art === 'vorlaeufig' || (h.art === 'afa_abweichung' && h.projektId === projektId));
    return { projekt, jahr, modus, vorlaeufig: v.vorlaeufig, jahrZeile, kumuliertZeile, monate, kategorien, anlagen, hinweise };
  }
}
