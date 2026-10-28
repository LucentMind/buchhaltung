import type { AbschlussStatus, Pruefung, SchrittInfo, SchrittName } from '../api/hooks';
import { zahl } from './anzeige';
import type { Anteil } from './diagramme/Anteilsbalken';
import type { SegmentZustand } from './diagramme/Segmentleiste';
import { SCHRITT_NAMEN } from './SchrittListe';

export type LeistenSchluessel = 'pruefungen' | SchrittName | 'bilanz' | 'abschliessen';
export type LeistenZustand = 'erledigt' | 'entfaellt' | 'offen' | 'veraltet' | 'fehler' | 'gesperrt';
export interface LeistenSchritt { nr: number; schluessel: LeistenSchluessel; name: string; zustand: LeistenZustand; text: string; naechster: boolean }

const KURZ: Record<LeistenSchluessel, string> = {
  pruefungen: 'Prüfungen', afa: 'AfA', ust: 'USt-Verrechnung', rueckstellung: 'Rückstellungen', ergebnis: 'Ergebnisbuchung', verwendung: 'Ergebnisverwendung', bilanz: 'Bilanz prüfen', abschliessen: 'Abschließen',
};
const SCHRITT_ZUSTAND: Record<SchrittInfo['status'], { zustand: LeistenZustand; text: string }> = {
  aktuell: { zustand: 'erledigt', text: 'erledigt' }, entfaellt: { zustand: 'entfaellt', text: 'entfällt' }, offen: { zustand: 'offen', text: 'offen' }, veraltet: { zustand: 'veraltet', text: 'veraltet' },
};
const BUCHUNGSSCHRITTE: SchrittName[] = ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'];

/** Die acht Schritte des Abschlusses mit Zustand; „naechster“ ist der erste offene oder veraltete Schritt ab Schritt 2. */
export function schrittleiste(st: AbschlussStatus): LeistenSchritt[] {
  const fehler = st.pruefungen.filter((p) => p.grad === 'fehler').length;
  const roh: { schluessel: LeistenSchluessel; zustand: LeistenZustand; text: string }[] = [
    { schluessel: 'pruefungen', zustand: fehler > 0 ? 'fehler' : 'erledigt', text: fehler > 0 ? `${fehler} Fehler` : 'ohne Fehler' },
    ...BUCHUNGSSCHRITTE.map((name) => ({ schluessel: name, ...SCHRITT_ZUSTAND[st.schritte.find((s) => s.schritt === name)?.status ?? 'offen'] })),
    st.bilanz.differenzCent === 0 ? { schluessel: 'bilanz', zustand: 'erledigt', text: 'geht auf' } : { schluessel: 'bilanz', zustand: 'fehler', text: `Differenz ${zahl(st.bilanz.differenzCent)}` },
    st.status === 'abgeschlossen'
      ? { schluessel: 'abschliessen', zustand: 'erledigt', text: 'abgeschlossen' }
      : st.abschliessbar ? { schluessel: 'abschliessen', zustand: 'offen', text: 'bereit' } : { schluessel: 'abschliessen', zustand: 'gesperrt', text: 'gesperrt' },
  ];
  const naechster = roh.findIndex((s, i) => i > 0 && (s.zustand === 'offen' || s.zustand === 'veraltet'));
  return roh.map((s, i) => ({ ...s, nr: i + 1, name: KURZ[s.schluessel], naechster: i === naechster }));
}

export function segmentZustand(s: LeistenSchritt): SegmentZustand {
  if (s.naechster) return 'jetzt';
  if (s.zustand === 'veraltet' || s.zustand === 'gesperrt') return 'offen';
  return s.zustand;
}

export const erledigteSchritte = (leiste: LeistenSchritt[]): number => leiste.filter((s) => s.zustand === 'erledigt' || s.zustand === 'entfaellt').length;

export const SCHRITT_NR: Record<SchrittName, number> = { afa: 2, ust: 3, rueckstellung: 4, ergebnis: 5, verwendung: 6 };

export function naechsterBuchungsschritt(leiste: LeistenSchritt[]): SchrittName | null {
  const s = leiste.find((x) => x.naechster);
  return s && (BUCHUNGSSCHRITTE as string[]).includes(s.schluessel) ? (s.schluessel as SchrittName) : null;
}

export function pruefungsGruppen(pruefungen: Pruefung[]): { fehler: Pruefung[]; hinweise: Pruefung[]; belegFehlt: Pruefung[] } {
  return {
    fehler: pruefungen.filter((p) => p.grad === 'fehler'),
    hinweise: pruefungen.filter((p) => p.grad === 'hinweis' && p.code !== 'BELEG_FEHLT'),
    belegFehlt: pruefungen.filter((p) => p.code === 'BELEG_FEHLT'),
  };
}

/** Schritt aus Code oder Text („Abschlussschritt „Ergebnisbuchung“ …“). */
function schrittAusPruefung(p: Pruefung): SchrittName | null {
  if (p.code === 'STEUERKONTEN_OFFEN') return 'ust';
  if (!p.code.startsWith('SCHRITT_')) return null;
  const treffer = (Object.entries(SCHRITT_NAMEN) as [SchrittName, string][]).find(([, name]) => p.text.includes(`„${name}“`));
  return treffer ? treffer[0] : null;
}

export function pruefungsZiel(p: Pruefung): { href: string; text: string; anker: boolean } | null {
  const schritt = schrittAusPruefung(p);
  if (schritt) return { href: `#schritt-${schritt}`, text: `Schritt ${SCHRITT_NR[schritt]}`, anker: true };
  if (p.buchungId !== undefined) return { href: `/buchen?beleg=${p.buchungId}`, text: 'Buchung öffnen', anker: false };
  if (p.konto !== undefined) return { href: `/konten?konto=${p.konto}`, text: 'Konto öffnen', anker: false };
  return null;
}

/** Verlustvortrag vorher/nachher als Anteile: genutzt (Gewinnjahr) oder neu hinzugekommen (Verlustjahr). */
export function verlustvortragTeile(vorCent: number, neuCent: number): Anteil[] {
  if (neuCent <= vorCent) return [{ name: 'verbleibt', cent: neuCent, ton: 3 }, { name: 'genutzt', cent: vorCent - neuCent, ton: 4 }];
  return [{ name: 'bisher', cent: vorCent, ton: 3 }, { name: 'neu hinzu', cent: neuCent - vorCent, ton: 2 }];
}
