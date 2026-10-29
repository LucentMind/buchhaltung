import {
  ausfuellhilfeUstva, formatEuro, svzWirksam, ustvaAbweichungen, ustvaFristen, ustvaZeitraeume, zeitraumGrenzen, zeitraumKurz, zeitraumName,
  type Cent, type UstvaAbgabe, type UstvaAbgabeEingabe, type UstvaAbweichung, type UstvaDetail, type UstvaEinstellung, type UstvaHilfe, type UstvaStatus,
  type UstvaZeitraum, type UstvaZeitraumArt, type UstvaZeitraumZeile,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { habenBewegung, ustWerte } from './auswertungen';

const datumDe = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

export function leseUstvaEinstellung(db: Db, jahr: number): UstvaEinstellung | null {
  const r = db.prepare('SELECT zeitraum, dauerfrist, svz_cent FROM ustva_jahr WHERE jahr = ?').get(jahr) as
    | { zeitraum: UstvaZeitraumArt; dauerfrist: 0 | 1; svz_cent: number | null }
    | undefined;
  return r ? { zeitraum: r.zeitraum, dauerfrist: r.dauerfrist === 1, svzCent: r.svz_cent } : null;
}

/** Nach einer Übermittlung bleiben Zeitraum und Dauerfrist fest, damit Schnappschüsse und Zeiträume zusammenpassen. */
export function schreibeUstvaEinstellung(db: Db, jahr: number, e: UstvaEinstellung, jetztIso: string): void {
  const alt = leseUstvaEinstellung(db, jahr);
  const hatAbgaben = db.prepare('SELECT 1 FROM ustva_abgabe WHERE jahr = ? LIMIT 1').get(jahr) !== undefined;
  if (hatAbgaben && alt && (alt.zeitraum !== e.zeitraum || alt.dauerfrist !== e.dauerfrist)) {
    throw new ValidierungsFehler(`Für ${jahr} sind Voranmeldungen als übermittelt markiert; Zeitraum und Dauerfristverlängerung erst nach dem Zurücknehmen ändern`);
  }
  db.prepare(
    `INSERT INTO ustva_jahr (jahr, zeitraum, dauerfrist, svz_cent, geaendert_am) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(jahr) DO UPDATE SET zeitraum = excluded.zeitraum, dauerfrist = excluded.dauerfrist, svz_cent = excluded.svz_cent, geaendert_am = excluded.geaendert_am`,
  ).run(jahr, e.zeitraum, e.dauerfrist ? 1 : 0, e.svzCent, jetztIso);
}

interface AbgabeZeile { jahr: number; zeitraum: UstvaZeitraum; version: number; uebermittelt_am: string; kennzahlen_json: string; kz83_cent: number; notiz: string; erstellt_am: string }

const ausZeile = (r: AbgabeZeile): UstvaAbgabe => ({
  jahr: r.jahr, zeitraum: r.zeitraum, version: r.version, uebermitteltAm: r.uebermittelt_am, kennzahlen: JSON.parse(r.kennzahlen_json) as Record<string, Cent>,
  kz83Cent: r.kz83_cent, notiz: r.notiz, erstelltAm: r.erstellt_am,
});

/** Übermittlungen nach Zeitraum und Version aufsteigend. */
export function leseAbgaben(db: Db, jahr: number, zeitraum?: UstvaZeitraum): UstvaAbgabe[] {
  const spalten = 'jahr, zeitraum, version, uebermittelt_am, kennzahlen_json, kz83_cent, notiz, erstellt_am';
  const zeilen = zeitraum
    ? db.prepare(`SELECT ${spalten} FROM ustva_abgabe WHERE jahr = ? AND zeitraum = ? ORDER BY version`).all(jahr, zeitraum)
    : db.prepare(`SELECT ${spalten} FROM ustva_abgabe WHERE jahr = ? ORDER BY zeitraum, version`).all(jahr);
  return (zeilen as AbgabeZeile[]).map(ausZeile);
}

/** Höchste Version je Zeitraum. */
export function letzteAbgaben(db: Db, jahr: number): Map<UstvaZeitraum, UstvaAbgabe> {
  const m = new Map<UstvaZeitraum, UstvaAbgabe>();
  for (const a of leseAbgaben(db, jahr)) m.set(a.zeitraum, a);
  return m;
}

function einstellungFuer(db: Db, jahr: number, zeitraum: UstvaZeitraum): UstvaEinstellung & { zeitraum: 'monat' | 'quartal' } {
  const e = leseUstvaEinstellung(db, jahr);
  if (!e || e.zeitraum === 'keine') throw new ValidierungsFehler(`Für ${jahr} sind keine Voranmeldungen eingerichtet`);
  if (!ustvaZeitraeume(e.zeitraum).includes(zeitraum)) throw new ValidierungsFehler(`Zeitraum ${zeitraum} passt nicht zur Einstellung ${e.zeitraum === 'monat' ? 'monatlich' : 'vierteljährlich'}`);
  return { ...e, zeitraum: e.zeitraum };
}

const faelligkeit = (jahr: number, e: UstvaEinstellung & { zeitraum: 'monat' | 'quartal' }, zeitraum: UstvaZeitraum): string =>
  ustvaFristen(jahr, e.zeitraum, e.dauerfrist).find((f) => f.zeitraum === zeitraum)!.datum;

export function ustvaHilfe(db: Db, jahr: number, zeitraum: UstvaZeitraum): UstvaHilfe {
  const e = einstellungFuer(db, jahr, zeitraum);
  const { von, bis } = zeitraumGrenzen(jahr, zeitraum);
  // Kz 39 nur in der Dezember-Voranmeldung (bei vierteljährlicher Abgabe gibt es keine Sondervorauszahlung).
  const abzug = zeitraum === '12' ? svzWirksam(e) : 0;
  const h = ausfuellhilfeUstva(jahr, zeitraum, ustWerte(db, von, bis), abzug);
  // Auch ohne eingetragene Sondervorauszahlung warnen, wenn auf 1781 gebucht wurde (Kz 39 bliebe sonst leer).
  if (zeitraum === '12' && e.zeitraum === 'monat' && e.dauerfrist) {
    const gebucht = -habenBewegung(db, '1781', jahr);
    if (gebucht !== abzug) h.warnungen.push(`Sondervorauszahlung gebucht ${formatEuro(gebucht)} (Konto 1781), festgesetzt ${abzug > 0 ? formatEuro(abzug) : 'nicht eingetragen'}`);
  }
  return h;
}

export function ustvaStatus(bis: string, faelligAm: string, heute: string, abgabe: UstvaAbgabe | undefined, abweichend: boolean): UstvaStatus {
  if (abgabe) return abweichend ? 'abweichend' : 'uebermittelt';
  if (bis >= heute) return 'laufend';
  return faelligAm < heute ? 'ueberfaellig' : 'offen';
}

export function ustvaDetail(db: Db, jahr: number, zeitraum: UstvaZeitraum, heute: string): UstvaDetail {
  const e = einstellungFuer(db, jahr, zeitraum);
  const hilfe = ustvaHilfe(db, jahr, zeitraum);
  const abgaben = leseAbgaben(db, jahr, zeitraum);
  const letzte = abgaben.at(-1);
  const abweichungen = letzte ? ustvaAbweichungen(jahr, letzte.kennzahlen, hilfe.kennzahlen) : [];
  const faelligAm = faelligkeit(jahr, e, zeitraum);
  return { hilfe, faelligAm, status: ustvaStatus(zeitraumGrenzen(jahr, zeitraum).bis, faelligAm, heute, letzte, abweichungen.length > 0), abgaben, abweichungen };
}

/** Alle Zeiträume des Jahres mit Status und Kz 83; leer, wenn das Jahr nicht eingerichtet oder befreit ist. */
export function zeitraumZeilen(db: Db, jahr: number, heute: string): UstvaZeitraumZeile[] {
  const e = leseUstvaEinstellung(db, jahr);
  if (!e || e.zeitraum === 'keine') return [];
  const letzte = letzteAbgaben(db, jahr);
  return ustvaFristen(jahr, e.zeitraum, e.dauerfrist).map(({ zeitraum, datum }) => {
    const { von, bis } = zeitraumGrenzen(jahr, zeitraum);
    const hilfe = ustvaHilfe(db, jahr, zeitraum);
    const a = letzte.get(zeitraum);
    const abweichend = a ? ustvaAbweichungen(jahr, a.kennzahlen, hilfe.kennzahlen).length > 0 : false;
    return { zeitraum, name: zeitraumName(zeitraum), von, bis, faelligAm: datum, status: ustvaStatus(bis, datum, heute, a, abweichend), kz83Cent: hilfe.kz83Cent, uebermitteltAm: a?.uebermitteltAm ?? null, version: a?.version ?? null };
  });
}

/** Hält die Übermittlung mit dem Schnappschuss der aktuellen Kennzahlen fest; eine weitere Markierung ist eine Berichtigung. */
export function markiereUebermittelt(db: Db, jahr: number, zeitraum: UstvaZeitraum, eingabe: UstvaAbgabeEingabe, heute: string, jetztIso: string): UstvaAbgabe {
  const hilfe = ustvaHilfe(db, jahr, zeitraum);
  const { bis } = zeitraumGrenzen(jahr, zeitraum);
  if (bis >= heute) throw new ValidierungsFehler(`Zeitraum ${zeitraumKurz(jahr, zeitraum)} endet am ${datumDe(bis)}; erst danach als übermittelt markieren`);
  if (eingabe.uebermitteltAm > heute) throw new ValidierungsFehler('Das Übermittlungsdatum liegt in der Zukunft');
  const version = (leseAbgaben(db, jahr, zeitraum).at(-1)?.version ?? 0) + 1;
  db.prepare(
    `INSERT INTO ustva_abgabe (jahr, zeitraum, version, uebermittelt_am, kennzahlen_json, kz83_cent, notiz, erstellt_am) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(jahr, zeitraum, version, eingabe.uebermitteltAm, JSON.stringify(hilfe.kennzahlen), hilfe.kz83Cent, eingabe.notiz, jetztIso);
  return leseAbgaben(db, jahr, zeitraum).at(-1)!;
}

export function nimmLetzteAbgabeZurueck(db: Db, jahr: number, zeitraum: UstvaZeitraum): void {
  const r = db
    .prepare('DELETE FROM ustva_abgabe WHERE id = (SELECT id FROM ustva_abgabe WHERE jahr = ? AND zeitraum = ? ORDER BY version DESC LIMIT 1)')
    .run(jahr, zeitraum);
  if (r.changes === 0) throw new NichtGefundenFehler(`Übermittlung ${zeitraumKurz(jahr, zeitraum)}`);
}

/** Übermittelte Zeiträume, deren Schnappschuss nicht mehr zu den Büchern passt (für die Prüfung USTVA_ABWEICHUNG). */
export function abweichendeZeitraeume(db: Db, jahr: number): { zeitraum: UstvaZeitraum; abweichungen: UstvaAbweichung[] }[] {
  const e = leseUstvaEinstellung(db, jahr);
  if (!e || e.zeitraum === 'keine') return [];
  return [...letzteAbgaben(db, jahr)]
    .map(([zeitraum, a]) => ({ zeitraum, abweichungen: ustvaAbweichungen(jahr, a.kennzahlen, ustvaHilfe(db, jahr, zeitraum).kennzahlen) }))
    .filter((x) => x.abweichungen.length > 0);
}
