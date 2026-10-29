import { formatEuro, type Geschaeftsjahr, type GeschaeftsjahrStatus, type SicherungStatus } from '@buchhaltung/shared';
import type { FristEintrag, Kontenblatt, Pruefung, SaldenlisteZeile } from '../api/hooks';
import { datumDe, fristStatus, MONATE, MONATE_LANG, tageZwischen, zahl } from './anzeige';
import { tagDe } from './sicherung/sicherungHelfer';
import type { LinienPunkt } from './diagramme/Linienverlauf';
import type { RangEintrag } from './diagramme/Rangbalken';
import type { ZeitPunkt } from './diagramme/Zeitleiste';

/** Saldo am Monatsende von Januar bis `bisMonat` (0–12); erster Punkt ist der Eröffnungssaldo. Zeilen sind chronologisch. */
export function monatsendSalden(blatt: Kontenblatt, bisMonat: number): LinienPunkt[] {
  const punkte: LinienPunkt[] = [{ x: '1.1.', cent: blatt.ebCent, titel: `01.01.: ${formatEuro(blatt.ebCent)}` }];
  let stand = blatt.ebCent;
  for (let m = 1; m <= bisMonat; m++) {
    for (const z of blatt.zeilen) if (Number(z.datum.slice(5, 7)) === m) stand = z.laufendCent;
    punkte.push({ x: MONATE[m - 1] ?? String(m), cent: stand, titel: `${MONATE_LANG[m - 1] ?? m}: ${formatEuro(stand)}` });
  }
  return punkte;
}

/** Größter einzelner Zugang (Soll) als Notiz am Punkt seines Monats. */
export function groessterZugang(blatt: Kontenblatt): { index: number; text: string } | undefined {
  const z = [...blatt.zeilen].sort((a, b) => b.sollCent - a.sollCent)[0];
  if (!z || z.sollCent <= 0) return undefined;
  const kurz = (z.text.split(/[·,]/)[0] ?? z.text).trim();
  return { index: Number(z.datum.slice(5, 7)), text: `+${zahl(z.sollCent)} ${kurz}` };
}

/** Größte Aufwandskonten mit positivem Saldo, der Rest als eine Zeile. */
export function aufwandNachKonto(liste: SaldenlisteZeile[], max = 5): RangEintrag[] {
  const aufwand = liste.filter((z) => z.typ === 'aufwand' && z.saldoCent > 0).sort((a, b) => b.saldoCent - a.saldoCent);
  const oben: RangEintrag[] = aufwand.slice(0, max).map((z) => ({ schluessel: z.konto, konto: z.konto, name: z.name, cent: z.saldoCent }));
  const rest = aufwand.slice(max);
  if (rest.length > 0) oben.push({ schluessel: 'rest', name: rest.length === 1 ? '1 weiteres Konto' : `${rest.length} weitere Konten`, cent: rest.reduce((s, z) => s + z.saldoCent, 0) });
  return oben;
}

export interface Aufgabe { schluessel: string; ton: 'fehler' | 'warnung'; marke: string; text: string; nebentext?: string; ziel: string; zielText: string; knopf?: 'sichern' }

const jeDatum = (fristen: FristEintrag[]) => {
  const karte = new Map<string, FristEintrag[]>();
  for (const f of fristen) karte.set(f.faelligAm, [...(karte.get(f.faelligAm) ?? []), f]);
  return [...karte].sort(([a], [b]) => a.localeCompare(b));
};

/** Überfällige Fristen (je Fälligkeitstag), Prüffehler, fehlende Ergebnisübernahme, Belege im Eingang, überfällige Rechnungen, Buchungen ohne Beleg. */
export function zuErledigen({ fristen, pruefungen, uebernahmeJahre, heute, belegeImEingang = 0, ueberfaellig }: { fristen: FristEintrag[]; pruefungen: Pruefung[]; uebernahmeJahre: number[]; heute: string; belegeImEingang?: number; ueberfaellig?: { anzahl: number; summeCent: number } }): Aufgabe[] {
  const aufgaben: Aufgabe[] = [];
  for (const [datum, liste] of jeDatum(fristen.filter((f) => !f.erledigtAm && f.faelligAm < heute))) {
    aufgaben.push({ schluessel: `frist-${datum}`, ton: 'fehler', marke: 'überfällig', text: `${liste.map((f) => `${f.name} ${f.jahr}`).join(', ')}, fällig ${datumDe(datum)}`, nebentext: `seit ${-tageZwischen(heute, datum)} Tagen`, ziel: '/exporte', zielText: 'Zu den Fristen' });
  }
  // Offene Abschlussschritte zeigt die Schrittleiste; als Aufgabe zählen nur Fehler, die jetzt zu beheben sind.
  const fehler = pruefungen.filter((p) => p.grad === 'fehler' && p.bereich === 'laufend');
  if (fehler.length > 0) {
    const text = fehler.slice(0, 3).map((p) => p.text).join(' · ') + (fehler.length > 3 ? ` · und ${fehler.length - 3} weitere` : '');
    aufgaben.push({ schluessel: 'pruef-fehler', ton: 'fehler', marke: `${fehler.length} Fehler`, text, ziel: '/abschluss', zielText: 'Zum Abschluss' });
  }
  if (uebernahmeJahre.length > 0) {
    aufgaben.push({ schluessel: 'uebernahme', ton: 'warnung', marke: 'Übernahme', text: `Migrierte Jahre ${uebernahmeJahre.join(', ')} ohne Ergebnisbuchung`, ziel: '/abschluss', zielText: 'Ergebnisübernahme' });
  }
  if (belegeImEingang > 0) {
    aufgaben.push({ schluessel: 'eingang', ton: 'warnung', marke: 'Eingang', text: belegeImEingang === 1 ? '1 Beleg im Eingang' : `${belegeImEingang} Belege im Eingang`, ziel: '/belegeingang', zielText: 'Belege zuordnen' });
  }
  if (ueberfaellig && ueberfaellig.anzahl > 0) {
    aufgaben.push({ schluessel: 'rechnungen', ton: 'warnung', marke: 'Rechnungen', text: ueberfaellig.anzahl === 1 ? '1 Rechnung überfällig' : `${ueberfaellig.anzahl} Rechnungen überfällig`, nebentext: formatEuro(ueberfaellig.summeCent), ziel: '/offene-posten?ueberfaellig=1', zielText: 'Zu den offenen Posten' });
  }
  const ohneBeleg = pruefungen.filter((p) => p.code === 'BELEG_FEHLT').length;
  if (ohneBeleg > 0) {
    aufgaben.push({ schluessel: 'belege', ton: 'warnung', marke: ohneBeleg === 1 ? '1 Hinweis' : `${ohneBeleg} Hinweise`, text: ohneBeleg === 1 ? '1 Buchung ohne Beleg' : `${ohneBeleg} Buchungen ohne Beleg`, ziel: '/belegeingang', zielText: 'Zum Belegeingang' });
  }
  return aufgaben;
}

const WOCHE_MS = 7 * 86_400_000;

/** Hinweise zur Datensicherung, nur bei Handlungsbedarf. */
export function sicherungsAufgaben(s: SicherungStatus | undefined, jetztMs: number): Aufgabe[] {
  if (!s) return [];
  const ziel = '/einstellungen?bereich=sicherung';
  const aufgaben: Aufgabe[] = [];
  if (!s.zielordner) {
    aufgaben.push({ schluessel: 'sicherung-ziel', ton: 'warnung', marke: 'Sicherung', text: 'Datensicherung einrichten: noch kein Zielordner', ziel, zielText: 'Einrichten' });
  } else if (s.letzterFehler) {
    aufgaben.push({ schluessel: 'sicherung-fehler', ton: 'fehler', marke: 'Sicherung', text: `Sicherung fehlgeschlagen: ${s.letzterFehler.nachricht}`, ziel, zielText: 'Zur Datensicherung', knopf: 'sichern' });
  } else {
    const letzte = s.letzteSicherung;
    const geaendert = s.letzteAenderung !== null && (letzte === null || s.letzteAenderung > letzte.zeitpunkt);
    const alt = letzte === null || jetztMs - Date.parse(letzte.zeitpunkt) > WOCHE_MS;
    if (geaendert && alt) {
      aufgaben.push({ schluessel: 'sicherung-alt', ton: 'warnung', marke: 'Sicherung', text: letzte ? `Letzte Sicherung vom ${tagDe(letzte.zeitpunkt)}` : 'Noch keine Sicherung', nebentext: 'seitdem geändert', ziel, zielText: 'Zur Datensicherung', knopf: 'sichern' });
    }
  }
  if (s.pruefung?.befunde.some((b) => b.schwere === 'fehler')) {
    aufgaben.push({ schluessel: 'sicherung-pruefung', ton: 'fehler', marke: 'Datenprüfung', text: 'Datenprüfung meldet Fehler', ziel, zielText: 'Befunde ansehen' });
  }
  return aufgaben;
}

/** Offene Fristen je Fälligkeitstag als Punkte der Zeitleiste. */
export function fristPunkte(offene: FristEintrag[], heute: string): ZeitPunkt[] {
  return jeDatum(offene.filter((f) => !f.erledigtAm)).map(([datum, liste]) => ({
    datum,
    text: liste.map((f) => `${f.name} ${f.jahr}`).join(', '),
    ton: fristStatus({ faelligAm: datum, erledigtAm: null }, heute).ton,
    anzahl: liste.length,
  }));
}

/** Die letzten drei Jahre einzeln, davor liegende Jahre als Bereich, wenn alle abgeschlossen sind. */
export function jahresGruppen(jahre: Geschaeftsjahr[]): { text: string; status: GeschaeftsjahrStatus }[] {
  const sortiert = [...jahre].sort((a, b) => a.jahr - b.jahr);
  const frueher = sortiert.slice(0, -3);
  const einzeln = sortiert.slice(-3);
  const gruppen: { text: string; status: GeschaeftsjahrStatus }[] = [];
  const erstes = frueher[0];
  const letztes = frueher[frueher.length - 1];
  if (erstes && letztes && frueher.every((j) => j.status === 'abgeschlossen')) gruppen.push({ text: erstes === letztes ? String(erstes.jahr) : `${erstes.jahr}–${letztes.jahr}`, status: 'abgeschlossen' });
  else einzeln.unshift(...frueher);
  return [...gruppen, ...einzeln.map((j) => ({ text: String(j.jahr), status: j.status }))];
}
