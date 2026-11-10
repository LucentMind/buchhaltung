import type { Projekt } from '@buchhaltung/shared';
import { STATUS_NAMEN } from './projektHelfer';

/** Optionen für ein <select>: „Allgemein“, die aktiven Projekte und das bisher gesetzte (auch wenn ruhend oder beendet). */
export function ProjektOptionen({ projekte, aktuell }: { projekte: Projekt[]; aktuell: number | null }) {
  return (
    <>
      <option value="">Allgemein</option>
      {projekte.filter((p) => p.status === 'aktiv' || p.id === aktuell).map((p) => (
        <option key={p.id} value={p.id}>{p.kuerzel} · {p.name}{p.status !== 'aktiv' ? ` (${STATUS_NAMEN[p.status]})` : ''}</option>
      ))}
    </>
  );
}

export const projektWert = (text: string): number | null => (text === '' ? null : Number(text));

/** Kürzel mit Farbpunkt im Ton des Projekts. */
export function ProjektChip({ projekt }: { projekt: Projekt | undefined }) {
  if (!projekt) return null;
  return (
    <span className="projekt-chip" title={projekt.name}>
      <span className={`projekt-punkt ton-${projekt.ton}`} aria-hidden="true" />{projekt.kuerzel}
    </span>
  );
}
