import { useDashboard, useFristen, type Dashboard, type FristEintrag } from '../../api/hooks';
import { useJahr } from '../../kontext/JahrKontext';

export interface NavZaehler { fehler: number; fristen: number; klaerungen: number }

/** Zähler der Seitenleiste: Prüffehler des gewählten Jahres, überfällige offene Fristen aller Jahre, offene Klärungen. */
export function navZaehler(dashboard: Dashboard | undefined, fristen: FristEintrag[]): NavZaehler {
  return {
    fehler: dashboard?.pruefungen.fehler ?? 0,
    fristen: fristen.filter((f) => !f.erledigtAm && f.ueberfaellig).length,
    klaerungen: dashboard?.offeneKlaerungen ?? 0,
  };
}

export function useNavZaehler(): NavZaehler {
  const { jahr } = useJahr();
  const { data } = useDashboard(jahr);
  const { data: fristen = [] } = useFristen();
  return navZaehler(data, fristen);
}
