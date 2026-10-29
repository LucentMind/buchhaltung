import {
  ABSCHLUSS_SCHRITTE,
  GEWINNVORTRAG_KONTO,
  GEWST_ERSTATTUNG_KONTO,
  KST_ERSTATTUNG_KONTO,
  SAMMELKONTO_ERGEBNIS,
  UST_VERRECHNUNG_KONTEN,
  UST_VERRECHNUNG_ZIEL,
  VERLUSTVORTRAG_KONTO,
  berechneSteuern,
  formatEuro,
  type AbschlussSchritt,
  type Bilanz,
  type Buchung,
  type Cent,
  type Einstellungen,
  type Geschaeftsjahr,
  type Guv,
  type RueckstellungEingabe,
  type SteuerErgebnis,
  type ZeileEingabe,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { ValidierungsFehler } from '../fehler';
import type { Anlagen } from './anlagen';
import { bilanz, guv } from './auswertungen';
import type { Buchungen, ErstellOptionen } from './buchungen';
import { leseEinstellungen } from './einstellungen';
import type { Geschaeftsjahre } from './geschaeftsjahre';
import { ARCHIV_UST_HINWEIS, istArchivjahr, pruefungen, type Pruefung } from './pruefungen';
import { guvSalden, jahresbewegungOhne, jahresergebnis, saldoBis } from './salden';

export type SchrittStatus = 'offen' | 'aktuell' | 'veraltet' | 'entfaellt';

export interface SollBuchung {
  datum: string;
  text: string;
  zeilen: ZeileEingabe[];
  notiz?: string;
}

export interface SchrittInfo {
  schritt: AbschlussSchritt;
  status: SchrittStatus;
  buchungen: Buchung[];
  soll: SollBuchung[];
  hinweis: string | null;
}

export interface SteuerKette {
  jahr: number;
  ergebnisCent: Cent;
  nichtAbziehbarCent: Cent;
  steuerlichesErgebnisCent: Cent;
  zvECent: Cent;
  kstCent: Cent;
  solzCent: Cent;
  gewstCent: Cent;
  verlustvortragKstNeuCent: Cent;
  verlustvortragGewstNeuCent: Cent;
}

export interface Steuerbetraege {
  kstCent: Cent;
  solzCent: Cent;
  gewstCent: Cent;
}

export interface SteuerHerleitung {
  jahr: number;
  einstellungen: Einstellungen;
  /** false, wenn das Jahr nicht nach dem Standjahr des Verlustvortrags liegt; dann sind steuern 0 und kette, rueckstellung, erstattung leer. */
  gueltig: boolean;
  vortragKstVorCent: Cent;
  vortragGewstVorCent: Cent;
  ergebnisCent: Cent;
  nichtAbziehbarCent: Cent;
  steuern: SteuerErgebnis;
  /** Im Jahr als Aufwand gebuchte Vorauszahlungen (2200, 2208, 4320), ohne Rückstellungs- und Ergebnisbuchung. */
  vorauszahlungen: Steuerbetraege;
  /** Je Steuerart max(0, Steuer − Vorauszahlung); wird an 0955 gebucht. */
  rueckstellung: Steuerbetraege;
  /** Je Steuerart max(0, Vorauszahlung − Steuer); wird auf 1549 (KSt, SolZ) bzw. 1540 (GewSt) gebucht. */
  erstattung: Steuerbetraege;
  kette: SteuerKette[];
  hinweise: string[];
}

export interface AbschlussStatus {
  jahr: number;
  status: Geschaeftsjahr['status'];
  schritte: SchrittInfo[];
  pruefungen: Pruefung[];
  steuern: SteuerHerleitung;
  bilanz: Bilanz;
  guv: Guv;
  abschliessbar: boolean;
  gruende: string[];
}

const NICHT_ABZIEHBAR = ['2200', '2208', '4320'];
const RUECKSTELLUNG_KONTO = '0955';
export const RUECKSTELLUNG_UEBERSCHRIEBEN = 'rueckstellung:ueberschrieben';
export const STANDJAHR_HINWEIS = 'Das Jahr liegt nicht nach dem Standjahr des Verlustvortrags; Steuerparameter prüfen. Keine Rückstellung berechnet';
const STEUERARTEN: { feld: keyof Steuerbetraege; aufwand: string; erstattung: string }[] = [
  { feld: 'kstCent', aufwand: '2200', erstattung: KST_ERSTATTUNG_KONTO },
  { feld: 'solzCent', aufwand: '2208', erstattung: KST_ERSTATTUNG_KONTO },
  { feld: 'gewstCent', aufwand: '4320', erstattung: GEWST_ERSTATTUNG_KONTO },
];
const KEINE: Steuerbetraege = { kstCent: 0, solzCent: 0, gewstCent: 0 };

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: Cent): ZeileEingabe => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });
/** Zeile, die einen Saldo (Soll positiv) auf null bringt. */
const gegenZeile = (konto: string, saldoCent: Cent): ZeileEingabe => zeile(konto, saldoCent > 0 ? 'haben' : 'soll', Math.abs(saldoCent));

export class Abschluss {
  constructor(
    private readonly db: Db,
    private readonly jahre: Geschaeftsjahre,
    private readonly buchungen: Buchungen,
    private readonly anlagen: Anlagen,
  ) {}

  /** Jahr, in dem die Buchungen eines Schritts liegen: Verwendung zum 01.01. des Folgejahres. */
  private buchungsJahr(jahr: number, schritt: AbschlussSchritt): number {
    return schritt === 'verwendung' ? jahr + 1 : jahr;
  }

  vorhandene(jahr: number, schritt: AbschlussSchritt): Buchung[] {
    return this.buchungen.liste({ jahr: this.buchungsJahr(jahr, schritt), abschlussSchritt: schritt });
  }

  /** Die Buchungen, die der Schritt jetzt erzeugen würde (ohne seine eigenen vorhandenen Buchungen). */
  soll(jahr: number, schritt: AbschlussSchritt): SollBuchung[] {
    const stichtag = `${jahr}-12-31`;
    switch (schritt) {
      case 'afa':
        return this.anlagen.afaSoll(jahr).map((p) => ({ datum: stichtag, text: `AfA ${jahr}: ${p.bezeichnung}`.slice(0, 200), zeilen: p.zeilen }));
      case 'ust': {
        const zeilen: ZeileEingabe[] = [];
        let netto = 0;
        for (const k of UST_VERRECHNUNG_KONTEN) {
          const s = saldoBis(this.db, k, stichtag, { ohneSchrittImJahr: { schritt: 'ust', jahr } });
          if (s === 0) continue;
          zeilen.push(gegenZeile(k, s));
          netto += s;
        }
        if (zeilen.length === 0) return [];
        if (netto !== 0) zeilen.push(zeile(UST_VERRECHNUNG_ZIEL, netto > 0 ? 'soll' : 'haben', Math.abs(netto)));
        return [{ datum: stichtag, text: `Umsatzsteuer-Verrechnung ${jahr}`, zeilen }];
      }
      case 'rueckstellung': {
        const h = this.steuerHerleitung(jahr);
        if (!h.gueltig) return [];
        return this.rueckstellungSoll(jahr, { kstCent: h.steuern.kst.steuerCent, solzCent: h.steuern.kst.solzCent, gewstCent: h.steuern.gewst.steuerCent });
      }
      case 'ergebnis': {
        const salden = guvSalden(this.db, jahr);
        if (salden.length === 0) return [];
        const zeilen = salden.map((s) => gegenZeile(s.konto, s.saldoCent));
        const ergebnis = jahresergebnis(this.db, jahr);
        if (ergebnis !== 0) zeilen.push(zeile(SAMMELKONTO_ERGEBNIS, ergebnis > 0 ? 'haben' : 'soll', Math.abs(ergebnis)));
        return [{ datum: stichtag, text: `Abschluss ${jahr}: GuV-Konten auf ${ergebnis >= 0 ? 'Jahresüberschuss' : 'Jahresfehlbetrag'} ${formatEuro(Math.abs(ergebnis))}`, zeilen }];
      }
      case 'verwendung': {
        const ergebnis = jahresergebnis(this.db, jahr);
        if (ergebnis === 0) return [];
        const gewinnvortrag = saldoBis(this.db, GEWINNVORTRAG_KONTO, stichtag); // Haben = negativ
        const verlustvortrag = saldoBis(this.db, VERLUSTVORTRAG_KONTO, stichtag); // Soll = positiv
        const zeilen: ZeileEingabe[] = [];
        if (ergebnis < 0) {
          const verlust = -ergebnis;
          const tilgung = Math.min(verlust, Math.max(0, -gewinnvortrag));
          if (tilgung > 0) zeilen.push(zeile(GEWINNVORTRAG_KONTO, 'soll', tilgung));
          if (verlust - tilgung > 0) zeilen.push(zeile(VERLUSTVORTRAG_KONTO, 'soll', verlust - tilgung));
          zeilen.push(zeile(SAMMELKONTO_ERGEBNIS, 'haben', verlust));
        } else {
          const tilgung = Math.min(ergebnis, Math.max(0, verlustvortrag));
          if (tilgung > 0) zeilen.push(zeile(VERLUSTVORTRAG_KONTO, 'haben', tilgung));
          if (ergebnis - tilgung > 0) zeilen.push(zeile(GEWINNVORTRAG_KONTO, 'haben', ergebnis - tilgung));
          zeilen.push(zeile(SAMMELKONTO_ERGEBNIS, 'soll', ergebnis));
        }
        // Soll-Zeilen zuerst, wie die Datenbank sie zurückliefert; so ist der Vergleich mit vorhandenen Buchungen stabil.
        zeilen.sort((a, b) => (a.seite === b.seite ? 0 : a.seite === 'soll' ? -1 : 1));
        return [{ datum: `${jahr + 1}-01-01`, text: `Ergebnisverwendung ${jahr}: ${ergebnis < 0 ? 'Jahresfehlbetrag' : 'Jahresüberschuss'} ${formatEuro(Math.abs(ergebnis))}`, zeilen }];
      }
    }
  }

  /** Vorauszahlungen je Steuerart: Jahresbewegung des Aufwandskontos (Soll positiv) ohne die Schritte rueckstellung und ergebnis. */
  vorauszahlungen(jahr: number): Steuerbetraege {
    const v: Steuerbetraege = { ...KEINE };
    for (const s of STEUERARTEN) v[s.feld] = Math.max(0, jahresbewegungOhne(this.db, s.aufwand, jahr, ['rueckstellung', 'ergebnis']));
    return v;
  }

  private aufteilung(steuern: RueckstellungEingabe, vz: Steuerbetraege): { rueckstellung: Steuerbetraege; erstattung: Steuerbetraege } {
    const rueckstellung: Steuerbetraege = { ...KEINE };
    const erstattung: Steuerbetraege = { ...KEINE };
    for (const s of STEUERARTEN) {
      const diff = steuern[s.feld] - vz[s.feld];
      if (diff > 0) rueckstellung[s.feld] = diff;
      else if (diff < 0) erstattung[s.feld] = -diff;
    }
    return { rueckstellung, erstattung };
  }

  private rueckstellungHinweis(jahr: number): string {
    const h = this.steuerHerleitung(jahr);
    if (!h.gueltig) return STANDJAHR_HINWEIS;
    return h.steuern.summeCent > 0 ? 'Die Vorauszahlungen decken die berechnete Steuer; keine Rückstellung nötig' : 'Kein positives zu versteuerndes Einkommen; keine Rückstellung nötig';
  }

  private rueckstellungSoll(jahr: number, steuern: RueckstellungEingabe): SollBuchung[] {
    const { rueckstellung, erstattung } = this.aufteilung(steuern, this.vorauszahlungen(jahr));
    const zeilen: ZeileEingabe[] = [];
    let summe = 0;
    for (const s of STEUERARTEN) {
      if (rueckstellung[s.feld] === 0) continue;
      zeilen.push(zeile(s.aufwand, 'soll', rueckstellung[s.feld]));
      summe += rueckstellung[s.feld];
    }
    for (const s of STEUERARTEN) {
      if (erstattung[s.feld] === 0) continue;
      zeilen.push(zeile(s.erstattung, 'soll', erstattung[s.feld]));
      zeilen.push(zeile(s.aufwand, 'haben', erstattung[s.feld]));
    }
    if (zeilen.length === 0) return [];
    if (summe > 0) zeilen.push(zeile(RUECKSTELLUNG_KONTO, 'haben', summe));
    return [{ datum: `${jahr}-12-31`, text: `Steuerrückstellungen ${jahr}`, zeilen }];
  }

  /** Kanonische Form aller Zeilen einer Buchungsmenge für den Vergleich Soll gegen vorhanden. */
  private kanon(buchungen: { zeilen: { konto: string; seite: string; betragCent: number }[] }[]): string {
    return buchungen
      .map((b) => b.zeilen.map((z) => `${z.konto}:${z.seite}:${z.betragCent}`).sort().join(','))
      .sort()
      .join(';');
  }

  schrittStatus(jahr: number, schritt: AbschlussSchritt): SchrittInfo {
    const buchungen = this.vorhandene(jahr, schritt);
    const soll = this.soll(jahr, schritt);
    let status: SchrittStatus;
    let hinweis: string | null = null;
    const ueberschrieben = schritt === 'rueckstellung' && buchungen.some((b) => b.notiz === RUECKSTELLUNG_UEBERSCHRIEBEN);
    if (buchungen.length === 0) {
      status = soll.length === 0 ? 'entfaellt' : 'offen';
      if (schritt === 'rueckstellung' && soll.length === 0) hinweis = this.rueckstellungHinweis(jahr);
      if (schritt === 'ust' && status === 'offen' && istArchivjahr(this.db, jahr)) hinweis = ARCHIV_UST_HINWEIS;
    } else if (ueberschrieben) {
      status = soll.length === 0 ? 'veraltet' : 'aktuell';
      hinweis = 'Beträge manuell überschrieben';
    } else {
      status = this.kanon(buchungen) === this.kanon(soll) ? 'aktuell' : 'veraltet';
    }
    return { schritt, status, buchungen, soll, hinweis };
  }

  pruefungen(jahr: number): Pruefung[] {
    const schritte = ABSCHLUSS_SCHRITTE.map((s) => this.schrittStatus(jahr, s));
    return pruefungen(this.db, jahr, schritte.map((s) => ({ schritt: s.schritt, status: s.status })));
  }

  /** Liest den Stand des Jahres, ohne ein Geschäftsjahr anzulegen; fehlt es, gilt es als offen. */
  status(jahr: number): AbschlussStatus {
    const gjStatus = this.jahre.hole(jahr)?.status ?? 'offen';
    const schritte = ABSCHLUSS_SCHRITTE.map((s) => this.schrittStatus(jahr, s));
    const pruef = pruefungen(this.db, jahr, schritte.map((s) => ({ schritt: s.schritt, status: s.status })));
    const b = bilanz(this.db, jahr);
    const gruende: string[] = [];
    const fehler = pruef.filter((p) => p.grad === 'fehler');
    // Je Fehler der lesbare Prüftext statt des Codes („SCHRITT_OFFEN“ sagt nicht, welcher Schritt fehlt).
    for (const f of fehler) gruende.push(f.text);
    if (b.differenzCent !== 0) gruende.push(`Bilanz geht nicht auf (Differenz ${formatEuro(b.differenzCent)})`);
    return {
      jahr,
      status: gjStatus,
      schritte,
      pruefungen: pruef,
      steuern: this.steuerHerleitung(jahr),
      bilanz: b,
      guv: guv(this.db, jahr),
      abschliessbar: gruende.length === 0,
      gruende,
    };
  }

  /** Erzeugt die Buchungen des Schritts neu; vorhandene werden ersetzt, nicht dupliziert. */
  ausfuehren(jahr: number, schritt: AbschlussSchritt): Buchung[] {
    return this.ersetze(jahr, schritt, this.soll(jahr, schritt), 'abschluss', {});
  }

  rueckstellungUeberschreiben(jahr: number, werte: RueckstellungEingabe): Buchung[] {
    if (!this.steuerHerleitung(jahr).gueltig) throw new ValidierungsFehler(STANDJAHR_HINWEIS);
    const soll = this.rueckstellungSoll(jahr, werte).map((s) => ({ ...s, notiz: RUECKSTELLUNG_UEBERSCHRIEBEN }));
    return this.ersetze(jahr, 'rueckstellung', soll, 'abschluss', {});
  }

  /** Ergebnisübernahme für ein migriertes Jahr: Ergebnis und Verwendung ohne Entsperren, herkunft migration. */
  uebernehmenMigriert(jahr: number): Buchung[] {
    const ergebnis = this.ersetze(jahr, 'ergebnis', this.soll(jahr, 'ergebnis'), 'migration', { sperreUmgehen: true });
    const verwendung = this.ersetze(jahr, 'verwendung', this.soll(jahr, 'verwendung'), 'migration', { sperreUmgehen: true });
    return [...ergebnis, ...verwendung];
  }

  private ersetze(jahr: number, schritt: AbschlussSchritt, soll: SollBuchung[], herkunft: 'abschluss' | 'migration', optionen: ErstellOptionen): Buchung[] {
    const bj = this.buchungsJahr(jahr, schritt);
    if (!optionen.sperreUmgehen) this.jahre.pruefeSchreibzugriff(bj);
    return this.db.transaction(() => {
      for (const b of this.vorhandene(jahr, schritt)) this.buchungen.loeschenAbschlussbuchung(b.id, optionen);
      return soll.map((s) =>
        this.buchungen.erstellen({ art: 'manuell', datum: s.datum, text: s.text, zeilen: s.zeilen, ...(s.notiz ? { notiz: s.notiz } : {}) }, herkunft, schritt, optionen),
      );
    })();
  }

  abschliessen(jahr: number): Geschaeftsjahr {
    const st = this.status(jahr);
    if (!st.abschliessbar) {
      throw new ValidierungsFehler(`Jahr ${jahr} kann nicht abgeschlossen werden`, { gruende: st.gruende, pruefungen: st.pruefungen.filter((p) => p.grad === 'fehler') });
    }
    this.jahre.sicherstellen(jahr);
    return this.jahre.abschliessen(jahr);
  }

  /** Steuerberechnung als Kette ab dem Standjahr der Einstellungen bis zum Jahr; Ergebnisse je Jahr aus guvSalden. */
  steuerHerleitung(jahr: number): SteuerHerleitung {
    const e = leseEinstellungen(this.db);
    const vz = this.vorauszahlungen(jahr);
    if (e.verlustvortragStandJahr !== null && jahr <= e.verlustvortragStandJahr) {
      const steuern = berechneSteuern({ ergebnisCent: 0, nichtAbziehbarCent: 0, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, hebesatzProzent: 0, jahr });
      return {
        jahr, einstellungen: e, gueltig: false, vortragKstVorCent: 0, vortragGewstVorCent: 0, ergebnisCent: jahresergebnis(this.db, jahr), nichtAbziehbarCent: 0,
        steuern, vorauszahlungen: vz, rueckstellung: { ...KEINE }, erstattung: { ...KEINE }, kette: [], hinweise: [STANDJAHR_HINWEIS],
      };
    }
    const hinweise: string[] = [];
    if (e.hebesatzProzent === 0) hinweise.push('Gewerbesteuer-Hebesatz fehlt; Gewerbesteuer wird mit 0 berechnet');
    const erstesJahr = (this.db.prepare('SELECT MIN(jahr) AS j FROM geschaeftsjahr').get() as { j: number | null }).j ?? jahr;
    let start: number;
    if (e.verlustvortragStandJahr === null) {
      start = erstesJahr;
      hinweise.push('Kein steuerlicher Verlustvortrag hinterlegt; die Kette beginnt beim ersten Buchungsjahr mit 0');
    } else {
      start = e.verlustvortragStandJahr + 1;
    }
    let vortragKst = e.verlustvortragKstCent;
    let vortragGewst = e.verlustvortragGewstCent;
    const kette: SteuerKette[] = [];
    let aktuell: { steuern: SteuerErgebnis; ergebnisCent: Cent; nichtAbziehbarCent: Cent; vortragKstVorCent: Cent; vortragGewstVorCent: Cent } | undefined;
    for (let y = Math.min(start, jahr); y <= jahr; y++) {
      const ergebnisCent = jahresergebnis(this.db, y);
      const nichtAbziehbarCent = guvSalden(this.db, y)
        .filter((s) => NICHT_ABZIEHBAR.includes(s.konto))
        .reduce((s, z) => s + z.saldoCent, 0);
      const st = berechneSteuern({ ergebnisCent, nichtAbziehbarCent, verlustvortragKstCent: vortragKst, verlustvortragGewstCent: vortragGewst, hebesatzProzent: e.hebesatzProzent, jahr: y });
      kette.push({
        jahr: y,
        ergebnisCent,
        nichtAbziehbarCent,
        steuerlichesErgebnisCent: st.steuerlichesErgebnisCent,
        zvECent: st.kst.zvECent,
        kstCent: st.kst.steuerCent,
        solzCent: st.kst.solzCent,
        gewstCent: st.gewst.steuerCent,
        verlustvortragKstNeuCent: st.kst.verlustvortragNeuCent,
        verlustvortragGewstNeuCent: st.gewst.verlustvortragNeuCent,
      });
      if (y === jahr) aktuell = { steuern: st, ergebnisCent, nichtAbziehbarCent, vortragKstVorCent: vortragKst, vortragGewstVorCent: vortragGewst };
      vortragKst = st.kst.verlustvortragNeuCent;
      vortragGewst = st.gewst.verlustvortragNeuCent;
    }
    if (!aktuell) throw new Error('Steuerkette ohne Zieljahr');
    const { rueckstellung, erstattung } = this.aufteilung({ kstCent: aktuell.steuern.kst.steuerCent, solzCent: aktuell.steuern.kst.solzCent, gewstCent: aktuell.steuern.gewst.steuerCent }, vz);
    return { jahr, einstellungen: e, gueltig: true, ...aktuell, vorauszahlungen: vz, rueckstellung, erstattung, kette, hinweise };
  }
}
