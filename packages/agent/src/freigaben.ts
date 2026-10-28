import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { BuchungEingabe, Ereignis, FreigabeAnfrage, FreigabeAntwort, FreigabeErgebnis, Rueckfrage } from '@buchhaltung/shared';
import { randomUUID } from 'node:crypto';
import { isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import type { BuchhaltungsPort } from './port';
import { buchungVorschau } from './werkzeuge/lesen';
import { BuchungEingabeZ } from './werkzeuge/schemas';
import { STUFEN, istSchreibTool, kurzname, type SchreibTool } from './werkzeuge/stufen';

export interface BrueckeOptionen {
  melde: (e: Ereignis) => void;
  port: BuchhaltungsPort;
  /** Absoluter Pfad; nur Dateien darunter darf das SDK mit Read lesen. */
  arbeitsordner: string;
}

interface Offen {
  anfrage: FreigabeAnfrage | Rueckfrage;
  art: 'freigabe' | 'rueckfrage';
  eingabe: Record<string, unknown>;
  aufloesen: (r: PermissionResult) => void;
  signalAb: () => void;
}

const VORSCHAU_TOOLS = new Set<SchreibTool>(['buchung_erstellen', 'buchung_aendern']);

/** Eingabe von AskUserQuestion laut SDK: `multiSelect` ist optional, Optionen können `preview` tragen (beides wird normalisiert). */
const FragenZ = z.array(z.object({
  question: z.string(),
  header: z.string(),
  options: z.array(z.object({ label: z.string(), description: z.string() })),
  multiSelect: z.boolean().default(false),
})).min(1);

const VERFALLEN: PermissionResult = { behavior: 'deny', message: 'Anfrage verfallen' };

export function pfadImOrdner(ordner: string, pfad: string): boolean {
  const basis = resolve(normalize(ordner));
  const ziel = resolve(basis, normalize(pfad));
  const rel = relative(basis, ziel);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Hält die Promises der canUseTool-Aufrufe, bis die Oberfläche antwortet.
 * Schreib-Tools werden zur Freigabekarte, AskUserQuestion zur Rückfragekarte, Read wird am Pfad geprüft.
 * Alles andere wird abgelehnt (Fail-closed).
 */
export class FreigabeBruecke {
  private readonly offen = new Map<string, Offen>();

  constructor(private readonly opt: BrueckeOptionen) {}

  /** Nie `null` (das SDK erlaubt es nur für Antworten außerhalb des Prozesses); dadurch bleibt die Funktion als `CanUseTool` zuweisbar. */
  readonly canUseTool: (...args: Parameters<CanUseTool>) => Promise<PermissionResult> = async (toolName, input, options) => {
    if (toolName === 'Read') {
      const pfad = typeof input['file_path'] === 'string' ? input['file_path'] : '';
      return pfadImOrdner(this.opt.arbeitsordner, pfad)
        ? { behavior: 'allow', updatedInput: input }
        : { behavior: 'deny', message: 'Read ist nur für hochgeladene Anhänge im Arbeitsordner erlaubt (siehe anhaenge_liste).' };
    }
    if (toolName === 'AskUserQuestion') {
      const fragen = FragenZ.safeParse(input['questions']);
      if (!fragen.success) return { behavior: 'deny', message: 'AskUserQuestion: ungültige Fragen.' };
      if (options.signal.aborted) return VERFALLEN;
      const anfrage: Rueckfrage = { anfrageId: randomUUID(), toolUseId: options.toolUseID, fragen: fragen.data };
      this.opt.melde({ art: 'rueckfrage', ...anfrage });
      return this.warte(anfrage, 'rueckfrage', input, options.signal);
    }
    if (istSchreibTool(toolName)) {
      if (options.signal.aborted) return VERFALLEN;
      const tool = kurzname(toolName) as SchreibTool;
      const anfrage: FreigabeAnfrage = { anfrageId: randomUUID(), toolUseId: options.toolUseID, tool, stufe: STUFEN[tool], eingabe: input, vorschau: this.vorschau(tool, input) };
      this.opt.melde({ art: 'freigabe_anfrage', ...anfrage });
      return this.warte(anfrage, 'freigabe', input, options.signal);
    }
    return { behavior: 'deny', message: `Werkzeug ${toolName} ist in dieser Anwendung nicht erlaubt.` };
  };

  /** Die Eingabe kommt ungeprüft vom Modell: erst validieren, dann rechnen; bei jedem Fehler gibt es keine Vorschau. */
  private vorschau(tool: SchreibTool, input: Record<string, unknown>) {
    if (!VORSCHAU_TOOLS.has(tool)) return null;
    try {
      const eingabe = BuchungEingabeZ.eingabe.safeParse(input['eingabe']);
      if (!eingabe.success) return null;
      return buchungVorschau(this.opt.port, eingabe.data as unknown as BuchungEingabe);
    } catch {
      return null;
    }
  }

  private warte(anfrage: FreigabeAnfrage | Rueckfrage, art: Offen['art'], eingabe: Record<string, unknown>, signal: AbortSignal): Promise<PermissionResult> {
    return new Promise<PermissionResult>((aufloesen) => {
      const beiAbbruch = () => this.erledige(anfrage.anfrageId, 'verfallen', VERFALLEN);
      signal.addEventListener('abort', beiAbbruch, { once: true });
      this.offen.set(anfrage.anfrageId, { anfrage, art, eingabe, aufloesen, signalAb: () => signal.removeEventListener('abort', beiAbbruch) });
    });
  }

  private erledige(anfrageId: string, ergebnis: FreigabeErgebnis, r: PermissionResult, eingabe?: Record<string, unknown>): boolean {
    const o = this.offen.get(anfrageId);
    if (!o) return false;
    this.offen.delete(anfrageId);
    o.signalAb();
    o.aufloesen(r);
    this.opt.melde(eingabe ? { art: 'freigabe_erledigt', anfrageId, ergebnis, eingabe } : { art: 'freigabe_erledigt', anfrageId, ergebnis });
    return true;
  }

  /** Antwort der Oberfläche; false, wenn die Anfrage unbekannt oder schon erledigt ist oder die Antwortart nicht zur Anfrage passt. */
  antworte(anfrageId: string, antwort: FreigabeAntwort): boolean {
    const o = this.offen.get(anfrageId);
    if (!o) return false;
    if (antwort.entscheidung === 'antworten') {
      if (o.art !== 'rueckfrage') return false;
      return this.erledige(anfrageId, 'beantwortet', { behavior: 'allow', updatedInput: { questions: o.eingabe['questions'], answers: antwort.antworten } });
    }
    if (antwort.entscheidung === 'ablehnen') {
      const text = antwort.kommentar?.trim() ? `Vom Benutzer abgelehnt: ${antwort.kommentar.trim()}` : 'Vom Benutzer abgelehnt';
      return this.erledige(anfrageId, 'abgelehnt', { behavior: 'deny', message: text });
    }
    if (o.art !== 'freigabe') return false;
    if (antwort.eingabe) return this.erledige(anfrageId, 'bearbeitet', { behavior: 'allow', updatedInput: antwort.eingabe }, antwort.eingabe);
    return this.erledige(anfrageId, 'freigegeben', { behavior: 'allow', updatedInput: o.eingabe });
  }

  verfallenLassen(): void {
    for (const id of [...this.offen.keys()]) this.erledige(id, 'verfallen', VERFALLEN);
  }

  offene(): (FreigabeAnfrage | Rueckfrage)[] {
    return [...this.offen.values()].map((o) => o.anfrage);
  }
}
