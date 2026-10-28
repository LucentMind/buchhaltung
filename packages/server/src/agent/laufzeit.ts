import { AgentSitzung, gespeicherteSdkKosten, type BuchhaltungsPort, type SitzungNachricht } from '@buchhaltung/agent';
import type { Ereignis, FreigabeAnfrage, FreigabeAntwort, Rueckfrage, SitzungStatus } from '@buchhaltung/shared';

/** Was die Verwaltung von einer laufenden Sitzung braucht; in Tests durch FakeLaufzeit ersetzt. */
export interface AgentLaufzeit {
  readonly laeuft: boolean;
  readonly status: SitzungStatus;
  /** total_cost_usd, mit dem das SDK bei gelungenem resume beginnt: Stand aus dem Transkript, sonst 0. */
  readonly kostenBasisUsd: number;
  sende(n: SitzungNachricht): void;
  antworteFreigabe(anfrageId: string, antwort: FreigabeAntwort): boolean;
  /** Kann scheitern (interrupt() des SDK); die Verwaltung fängt das ab. */
  unterbrechen(): Promise<void>;
  setzeModell(modell: string): Promise<void>;
  beenden(): void;
  offeneAnfragen(): (FreigabeAnfrage | Rueckfrage)[];
}

export interface LaufzeitOptionen {
  unterhaltungId: number;
  modell: string;
  /** Restbudget dieser Unterhaltung; maxBudgetUsd des SDK zählt nur die Ausgaben seit dem Start dieses query()-Aufrufs (ohne kostenBasisUsd). */
  budgetUsd: number;
  arbeitsordner: string;
  sdkSessionId: string | null;
  port: BuchhaltungsPort;
  melde: (e: Ereignis) => void;
}

export type LaufzeitFabrik = (opt: LaufzeitOptionen) => AgentLaufzeit;

export const echteLaufzeit: LaufzeitFabrik = (opt) => {
  // Vor dem Start lesen: der neue SDK-Prozess hängt an dasselbe Transkript an.
  const kostenBasisUsd = opt.sdkSessionId ? gespeicherteSdkKosten(opt.sdkSessionId) : 0;
  const s = new AgentSitzung(
    { unterhaltungId: opt.unterhaltungId, modell: opt.modell, budgetUsd: opt.budgetUsd, arbeitsordner: opt.arbeitsordner, sdkSessionId: opt.sdkSessionId, port: opt.port },
    opt.melde,
  );
  s.start();
  return Object.assign(s, { kostenBasisUsd });
};
