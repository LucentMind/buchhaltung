import type { SitzungNachricht } from '@buchhaltung/agent';
import type { Ereignis, FreigabeAnfrage, FreigabeAntwort, Rueckfrage, SitzungStatus } from '@buchhaltung/shared';
import type { AgentLaufzeit, LaufzeitFabrik, LaufzeitOptionen } from '../src/agent/laufzeit';

/** Spielt keine SDK-Nachrichten ab; Tests rufen `melde` selbst, um Ereignisse zu simulieren. */
export class FakeLaufzeit implements AgentLaufzeit {
  gesendet: SitzungNachricht[] = [];
  antworten: { anfrageId: string; antwort: FreigabeAntwort }[] = [];
  modelle: string[] = [];
  unterbrochen = 0;
  beendet = false;
  laeuft = true;
  status: SitzungStatus = 'bereit';
  /** Wie aus einem cost-state im Transkript gelesen; Tests setzen ihn vor dem ersten runde_ende. */
  kostenBasisUsd = 0;
  offene: (FreigabeAnfrage | Rueckfrage)[] = [];
  /** Gesetzt: unterbrechen() bzw. setzeModell() scheitern mit diesem Fehler (wie interrupt()/setModel() des SDK). */
  unterbrechenFehler: Error | null = null;
  modellFehler: Error | null = null;
  constructor(public readonly opt: LaufzeitOptionen) {}
  melde(e: Ereignis): void { this.opt.melde(e); }
  sende(n: SitzungNachricht): void { this.gesendet.push(n); }
  antworteFreigabe(anfrageId: string, antwort: FreigabeAntwort): boolean {
    const bekannt = this.offene.some((o) => o.anfrageId === anfrageId);
    if (bekannt) { this.antworten.push({ anfrageId, antwort }); this.offene = this.offene.filter((o) => o.anfrageId !== anfrageId); }
    return bekannt;
  }
  async unterbrechen(): Promise<void> {
    this.unterbrochen++;
    if (this.unterbrechenFehler) throw this.unterbrechenFehler;
  }
  async setzeModell(modell: string): Promise<void> {
    if (this.modellFehler) throw this.modellFehler;
    this.modelle.push(modell);
  }
  beenden(): void { this.beendet = true; this.laeuft = false; }
  offeneAnfragen() { return this.offene; }
}

export function fakeFabrik() {
  const instanzen: FakeLaufzeit[] = [];
  const fabrik: LaufzeitFabrik = (opt) => { const f = new FakeLaufzeit(opt); instanzen.push(f); return f; };
  return { fabrik, instanzen };
}
