import { JAHRESERGEBNIS_KONTO, VORTRAG_SAMMELZEILE, elsterSeiten, type AusfuellFeld, type Ausfuellhilfe, type Cent, type GliederungPosten, type UstvaHilfe, formatEuro, zeitraumKurz } from '@buchhaltung/shared';
import type { Dienste } from '../app';
import { bilanz, guv } from '../dienste/auswertungen';
import { leseProtokoll } from '../dienste/protokoll';
import { kontenblatt, saldenliste } from '../dienste/salden';
import { leseStammdaten } from '../dienste/stammdaten';
import { ValidierungsFehler } from '../fehler';
import { datumDe } from './csv';

export type SpaltenArt = 'text' | 'betrag' | 'datum';
export interface Spalte { titel: string; art: SpaltenArt }
/** Betrag in Cent, Datum als ISO-String, sonst Text; null = leer. */
export type Zelle = string | number | null;
export interface TabellenZeile { zellen: Zelle[]; stil?: 'posten' | 'konto' | 'summe' }
/** vortext steht im PDF vor der Tabelle, hinweis danach. */
export interface Tabelle { titel: string; spalten: Spalte[]; zeilen: TabellenZeile[]; vortext?: string; hinweis?: string }
export interface Auswertung { titel: string; jahr: number; dateiname: string; querformat: boolean; tabellen: Tabelle[] }

export const AUSWERTUNGS_ARTEN = ['journal', 'kontenblatt', 'saldenliste', 'bilanz', 'guv', 'anlagenspiegel', 'protokoll'] as const;
export type AuswertungsArt = (typeof AUSWERTUNGS_ARTEN)[number];

const t = (titel: string): Spalte => ({ titel, art: 'text' });
const b = (titel: string): Spalte => ({ titel, art: 'betrag' });
const d = (titel: string): Spalte => ({ titel, art: 'datum' });

/** Faktor vom Kontosaldo zum Postenbetrag, wie in der Oberfläche (GliederungTabelle). */
function postenFaktor(p: GliederungPosten): 1 | -1 {
  const summe = p.konten.reduce((s, k) => s + k.saldoCent, 0);
  return summe !== 0 && p.betragCent !== 0 && Math.sign(summe) !== Math.sign(p.betragCent) ? -1 : 1;
}

/** Pseudokonten der Gliederung (Jahresergebnis, Vortrag) haben keine Kontonummer; dort steht nur der Name. */
const kontoText = (konto: string, name: string): string => (konto === JAHRESERGEBNIS_KONTO || konto === VORTRAG_SAMMELZEILE ? name : `${konto} ${name}`);

function gliederungZeilen(posten: GliederungPosten[], vorzeichen?: 1 | -1): TabellenZeile[] {
  return posten.flatMap((p) => {
    const faktor = vorzeichen ?? postenFaktor(p);
    return [
      { zellen: [p.bezeichnung, p.betragCent], stil: 'posten' as const },
      ...p.konten.map((k) => ({ zellen: [kontoText(k.konto, k.name), faktor * k.saldoCent || 0], stil: 'konto' as const })),
    ];
  });
}

const summeZeile = (zellen: Zelle[]): TabellenZeile => ({ zellen, stil: 'summe' });

const ELSTER_TITEL: Record<Ausfuellhilfe['art'], string> = { ust: 'Umsatzsteuererklärung', kst: 'Körperschaftsteuererklärung', gewst: 'Gewerbesteuererklärung' };

const ELSTER_AKTION: Record<AusfuellFeld['aktion'], string> = { eintragen: 'eintragen', pruefen: 'vergleichen', info: 'nicht in ELSTER' };

const zeileText = (f: AusfuellFeld) => (f.zeile === null ? '–' : f.geprueft ? f.zeile : `${f.zeile} (ungeprüft)`);
const kennzahlText = (f: AusfuellFeld) => `${f.kennzahl ?? '–'}${f.geprueft ? '' : ' (ungeprüft)'}`;

/** Je Seite in Mein ELSTER eine Tabelle; erste Spalte Zeile (Erklärungen) oder Kennzahl (Voranmeldung). */
function anleitung(h: Pick<Ausfuellhilfe, 'felder' | 'einstieg' | 'warnungen' | 'hinweis'>, erste: { titel: string; wert: (f: AusfuellFeld) => string }): Tabelle[] {
  const seiten = elsterSeiten(h.felder);
  return seiten.map((g, i) => ({
    titel: g.seite ? `${g.formular} › ${g.seite}` : 'Nicht in ELSTER (setzt das Finanzamt fest)',
    spalten: [t(erste.titel), t('Bezeichnung'), t('Wert'), t('Aktion'), t('Herleitung')],
    zeilen: g.felder.map((f) => ({ zellen: [erste.wert(f), f.bezeichnung, f.copy, ELSTER_AKTION[f.aktion], f.herleitung] })),
    ...(i === 0 ? { vortext: [h.einstieg, ...h.warnungen].join('\n') } : {}),
    ...(i === seiten.length - 1 ? { hinweis: h.hinweis } : {}),
  }));
}

/** Ausfüllhilfe als Anleitung für Mein ELSTER: je Seite eine Tabelle in der Reihenfolge der Navigation; ungeprüfte Zeilen sind markiert. */
export function elsterAuswertung(h: Ausfuellhilfe): Auswertung {
  return { titel: `Ausfüllhilfe ${ELSTER_TITEL[h.art]} ${h.jahr}`, jahr: h.jahr, dateiname: `elster-${h.art}-${h.jahr}`, querformat: true, tabellen: anleitung(h, { titel: 'Zeile', wert: zeileText }) };
}

/** Ausfüllhilfe der Umsatzsteuer-Voranmeldung eines Zeitraums; erste Spalte ist die Kennzahl. */
export function ustvaAuswertung(h: UstvaHilfe): Auswertung {
  return {
    titel: `Ausfüllhilfe Umsatzsteuer-Voranmeldung ${zeitraumKurz(h.jahr, h.zeitraum)}`, jahr: h.jahr, dateiname: `ustva-${h.jahr}-${h.zeitraum}`, querformat: true,
    tabellen: anleitung(h, { titel: 'Kz', wert: kennzahlText }),
  };
}

export function auswertung(dienste: Dienste, art: AuswertungsArt, jahr: number, konto?: string): Auswertung {
  const { db } = dienste;
  switch (art) {
    case 'journal': {
      const zeilen = dienste.buchungen.liste({ jahr }).flatMap((bu) =>
        bu.zeilen.map((z) => ({ zellen: [bu.datum, bu.belegnummer, bu.text, z.konto, z.kontoName, z.seite === 'soll' ? z.betragCent : null, z.seite === 'haben' ? z.betragCent : null] })),
      );
      return { titel: `Journal ${jahr}`, jahr, dateiname: `journal-${jahr}`, querformat: true, tabellen: [{ titel: `Journal ${jahr}`, spalten: [d('Datum'), t('Beleg'), t('Text'), t('Konto'), t('Bezeichnung'), b('Soll'), b('Haben')], zeilen }] };
    }
    case 'kontenblatt': {
      if (!konto) throw new ValidierungsFehler('Für das Kontenblatt ist ein Konto nötig');
      const k = kontenblatt(db, konto, jahr);
      const zeilen: TabellenZeile[] = [
        { zellen: [null, null, 'Eröffnungssaldo', null, null, k.ebCent] },
        ...k.zeilen.map((z) => ({ zellen: [z.datum, z.belegnummer, z.text, z.sollCent || null, z.habenCent || null, z.laufendCent] })),
        summeZeile([null, null, 'Schlusssaldo', null, null, k.schlussCent]),
      ];
      const titel = `Kontenblatt ${k.konto} ${k.name} ${jahr}`;
      return { titel, jahr, dateiname: `kontenblatt-${jahr}-${k.konto}`, querformat: false, tabellen: [{ titel, spalten: [d('Datum'), t('Beleg'), t('Text'), b('Soll'), b('Haben'), b('Saldo')], zeilen }] };
    }
    case 'saldenliste': {
      const liste = saldenliste(db, jahr);
      const summe = (f: 'ebCent' | 'sollCent' | 'habenCent' | 'saldoCent'): Cent => liste.reduce((s, z) => s + z[f], 0);
      const zeilen: TabellenZeile[] = [
        ...liste.map((z) => ({ zellen: [z.konto, z.name, z.typ, z.ebCent, z.sollCent, z.habenCent, z.saldoCent] })),
        summeZeile(['Summe', null, null, summe('ebCent'), summe('sollCent'), summe('habenCent'), summe('saldoCent')]),
      ];
      const titel = `Summen- und Saldenliste ${jahr}`;
      return { titel, jahr, dateiname: `saldenliste-${jahr}`, querformat: false, tabellen: [{ titel, spalten: [t('Konto'), t('Bezeichnung'), t('Typ'), b('EB'), b('Soll'), b('Haben'), b('Saldo')], zeilen }] };
    }
    case 'bilanz': {
      const bi = bilanz(db, jahr);
      const s = leseStammdaten(db);
      const spalten = [t('Posten/Konto'), b('Betrag')];
      const hinweise = [s.angabenUnterBilanz ? `Angaben unter der Bilanz: ${s.angabenUnterBilanz}` : '', bi.differenzCent !== 0 ? `Achtung: Die Bilanz geht nicht auf (Differenz ${formatEuro(bi.differenzCent)}).` : ''].filter(Boolean).join('\n');
      return {
        titel: `Bilanz zum ${datumDe(bi.stichtag)}`, jahr, dateiname: `bilanz-${jahr}`, querformat: false,
        tabellen: [
          { titel: 'Aktiva', spalten, zeilen: [...gliederungZeilen(bi.aktiva, 1), summeZeile(['Summe Aktiva', bi.summeAktivaCent])] },
          { titel: 'Passiva', spalten, zeilen: [...gliederungZeilen(bi.passiva, -1), summeZeile(['Summe Passiva', bi.summePassivaCent])], ...(hinweise ? { hinweis: hinweise } : {}) },
        ],
      };
    }
    case 'guv': {
      const g = guv(db, jahr);
      const titel = `Gewinn- und Verlustrechnung ${jahr}`;
      return {
        titel, jahr, dateiname: `guv-${jahr}`, querformat: false,
        tabellen: [{ titel, spalten: [t('Posten/Konto'), b('Betrag')], zeilen: [...gliederungZeilen(g.posten), summeZeile([g.jahresergebnisCent >= 0 ? 'Jahresüberschuss' : 'Jahresfehlbetrag', g.jahresergebnisCent])] }],
      };
    }
    case 'anlagenspiegel': {
      const zeilen = dienste.anlagen.anlagenspiegel(jahr).map((z) => ({
        zellen: [z.bezeichnung, z.konto, z.anschaffungDatum, z.anschaffungCent, z.zugangCent, z.abgangCent, z.buchwertBeginnCent, z.afaJahrCent, z.afaKumuliertEndeCent, z.buchwertEndeCent],
      }));
      const titel = `Anlagenspiegel ${jahr}`;
      return {
        titel, jahr, dateiname: `anlagenspiegel-${jahr}`, querformat: true,
        tabellen: [{ titel, spalten: [t('Anlage'), t('Konto'), d('Anschaffung'), b('AK'), b('Zugang'), b('Abgang'), b('Buchwert 01.01.'), b(`AfA ${jahr}`), b('AfA kumuliert 31.12.'), b('Buchwert 31.12.')], zeilen }],
      };
    }
    case 'protokoll': {
      const zeilen = leseProtokoll(db, jahr).map((p) => ({ zellen: [p.zeitpunkt.slice(0, 10), p.zeitpunkt.slice(11, 19), p.aktion, p.buchungId === null ? null : String(p.buchungId), p.begruendung] }));
      const titel = `Änderungsprotokoll ${jahr}`;
      return { titel, jahr, dateiname: `protokoll-${jahr}`, querformat: false, tabellen: [{ titel, spalten: [d('Datum'), t('Uhrzeit (UTC)'), t('Aktion'), t('Buchung'), t('Begründung')], zeilen }] };
    }
  }
}
