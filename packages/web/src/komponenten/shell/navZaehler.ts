import { useDashboard, useFristen, type Dashboard, type FristEintrag } from '../../api/hooks';
import { useJahr } from '../../kontext/JahrKontext';

export interface NavZaehler { fehler: number; fristen: number; klaerungen: number; belege: number; ueberfaellig: number }

/** Zähler der Seitenleiste: laufende Prüffehler des gewählten Jahres (ohne offene Abschlussschritte), überfällige offene Fristen aller Jahre, offene Klärungen, Belege im Eingang, überfällige Rechnungen. */
export function navZaehler(dashboard: Dashboard | undefined, fristen: FristEintrag[]): NavZaehler {
  return {
    fehler: dashboard?.pruefungen.fehler ?? 0,
    fristen: fristen.filter((f) => !f.erledigtAm && f.ueberfaellig).length,
    klaerungen: dashboard?.offeneKlaerungen ?? 0,
    belege: dashboard?.belegeImEingang ?? 0,
    ueberfaellig: dashboard?.ueberfaelligeRechnungen.anzahl ?? 0,
  };
}

export function useNavZaehler(): NavZaehler {
  const { jahr } = useJahr();
  const { data } = useDashboard(jahr);
  const { data: fristen = [] } = useFristen();
  return navZaehler(data, fristen);
}
