import type { Bilanz, GliederungPosten, Guv } from '@buchhaltung/shared';
import type { Anteil } from './diagramme/Anteilsbalken';
import type { WasserfallSchritt } from './diagramme/skala';

export const postenKurz = (bezeichnung: string): string => bezeichnung.replace(/^([A-Z]|\d+)\.\s*/, '');

/** Aktiva nach Konten (Kasse, Bank …), Passiva nach Posten (Eigenkapital, Verbindlichkeiten …); nur positive Anteile. */
export function bilanzAnteile(b: Bilanz): { name: string; teile: Anteil[] }[] {
  const aktiva = b.aktiva.flatMap((p) => p.konten.filter((k) => k.saldoCent > 0).map((k) => ({ name: k.name, cent: k.saldoCent })));
  const passiva = b.passiva.filter((p) => p.betragCent > 0).map((p) => ({ name: postenKurz(p.bezeichnung), cent: p.betragCent }));
  const toene: Anteil['ton'][] = [3, 4, 2, 1];
  return [
    { name: 'Aktiva', teile: aktiva.map((t, i) => ({ ...t, ton: i % 2 === 0 ? 1 : 2 })) },
    { name: 'Passiva', teile: passiva.map((t, i) => ({ ...t, ton: toene[i % toene.length] ?? 3 })) },
  ];
}

export const GUV_AUFWAND = new Set(['MATERIAL', 'PERSONAL', 'ABSCHREIBUNG', 'SONST_AUFWAND', 'ERTRAGSTEUER', 'SONST_STEUER', 'SONST']);
const GUV_KURZ: Record<string, string> = {
  UMSATZ: 'Umsatzerlöse', SONST_ERTRAG: 'sonst. Erträge', MATERIAL: 'Material', PERSONAL: 'Personal', ABSCHREIBUNG: 'Abschreibungen',
  SONST_AUFWAND: 'sonst. Aufwand', ERTRAGSTEUER: 'Ertragsteuern', SONST_STEUER: 'sonst. Steuern', SONST: 'nicht zugeordnet',
};

/** Aufwandsposten mit negativem Betrag, damit die GuV von oben nach unten aufgeht. */
export function guvMitVorzeichen(posten: GliederungPosten[]): GliederungPosten[] {
  return posten.map((p) => (GUV_AUFWAND.has(p.schluessel) ? { ...p, betragCent: -p.betragCent } : p));
}

/** Jeder Posten mit Betrag als Schritt (Erträge positiv, Aufwand negativ), am Ende das Ergebnis. */
export function guvSchritte(g: Guv): WasserfallSchritt[] {
  const schritte: WasserfallSchritt[] = guvMitVorzeichen(g.posten)
    .filter((p) => p.betragCent !== 0)
    .map((p) => ({ name: GUV_KURZ[p.schluessel] ?? postenKurz(p.bezeichnung), cent: p.betragCent, art: 'delta' }));
  schritte.push({ name: g.jahresergebnisCent >= 0 ? 'Jahresüberschuss' : 'Jahresfehlbetrag', cent: 0, art: 'summe' });
  return schritte;
}
