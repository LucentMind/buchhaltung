import type { AgentNachricht, BuchungVorschau, FreigabeErgebnis, NummeriertesEreignis, RueckfrageFrage, Stufe, Tokens } from '@buchhaltung/shared';

export type VerlaufEintrag =
  | { typ: 'nutzer'; text: string; anhangIds: number[] }
  | { typ: 'assistent'; id: string; text: string; fertig: boolean }
  | { typ: 'werkzeug'; toolUseId: string; tool: string; eingabe: Record<string, unknown>; ok: boolean | null; ergebnisKurz: string | null; dauerMs: number | null }
  | { typ: 'freigabe'; anfrageId: string; tool: string; stufe: Stufe; eingabe: Record<string, unknown>; vorschau: BuchungVorschau | null; ergebnis: FreigabeErgebnis | null }
  | { typ: 'rueckfrage'; anfrageId: string; fragen: RueckfrageFrage[]; ergebnis: FreigabeErgebnis | null }
  | { typ: 'runde'; kostenUsd: number; tokens: Tokens; dauerMs: number; subtype: string }
  | { typ: 'fehler'; code: string; text: string };

export function ausNachrichten(nachrichten: AgentNachricht[]): VerlaufEintrag[] {
  const liste: VerlaufEintrag[] = [];
  for (const n of nachrichten) {
    const i = n.inhalt as Record<string, unknown>;
    switch (n.art) {
      case 'nutzer': liste.push({ typ: 'nutzer', text: String(i['text'] ?? ''), anhangIds: (i['anhangIds'] as number[] | undefined) ?? [] }); break;
      case 'assistent': liste.push({ typ: 'assistent', id: String(i['nachrichtId'] ?? n.id), text: String(i['text'] ?? ''), fertig: true }); break;
      case 'werkzeug': liste.push({ typ: 'werkzeug', toolUseId: String(i['toolUseId']), tool: String(i['tool']), eingabe: (i['eingabe'] as Record<string, unknown>) ?? {}, ok: (i['ok'] as boolean | null) ?? null, ergebnisKurz: (i['ergebnisKurz'] as string | null) ?? null, dauerMs: (i['dauerMs'] as number | null) ?? null }); break;
      case 'freigabe': liste.push({ typ: 'freigabe', anfrageId: String(i['anfrageId']), tool: String(i['tool']), stufe: i['stufe'] as Stufe, eingabe: (i['eingabe'] as Record<string, unknown>) ?? {}, vorschau: (i['vorschau'] as BuchungVorschau | null) ?? null, ergebnis: (i['ergebnis'] as FreigabeErgebnis | null) ?? null }); break;
      case 'rueckfrage': liste.push({ typ: 'rueckfrage', anfrageId: String(i['anfrageId']), fragen: (i['fragen'] as RueckfrageFrage[]) ?? [], ergebnis: (i['ergebnis'] as FreigabeErgebnis | null) ?? null }); break;
      case 'runde': liste.push({ typ: 'runde', kostenUsd: Number(i['kostenUsd'] ?? 0), tokens: i['tokens'] as Tokens, dauerMs: Number(i['dauerMs'] ?? 0), subtype: String(i['subtype'] ?? 'success') }); break;
      case 'fehler': liste.push({ typ: 'fehler', code: String(i['code'] ?? ''), text: String(i['text'] ?? '') }); break;
    }
  }
  return liste;
}

/**
 * Wendet ein Live-Ereignis auf den Verlauf an; liefert eine neue Liste (für React-State).
 * Idempotent: Der Server spielt beim Abonnieren bis zu 500 gepufferte Ereignisse ab Nummer 0 erneut ab,
 * obwohl der gespeicherte Verlauf sie schon enthält. Assistententext, Werkzeugschritte und Karten werden
 * deshalb über nachrichtId, toolUseId bzw. anfrageId zusammengeführt; Runden und Fehler (ohne ID) über ihren Inhalt.
 */
export function wendeEreignisAn(eintraege: VerlaufEintrag[], e: NummeriertesEreignis): VerlaufEintrag[] {
  const neu = [...eintraege];
  const finde = <T extends VerlaufEintrag['typ']>(typ: T, passt: (x: Extract<VerlaufEintrag, { typ: T }>) => boolean) =>
    neu.findIndex((x) => x.typ === typ && passt(x as Extract<VerlaufEintrag, { typ: T }>));
  switch (e.art) {
    case 'text_delta': {
      const i = finde('assistent', (x) => x.id === e.nachrichtId);
      if (i >= 0) {
        const alt = neu[i] as Extract<VerlaufEintrag, { typ: 'assistent' }>;
        if (alt.fertig) return eintraege; // Wiedergabe einer schon abgeschlossenen Nachricht
        neu[i] = { ...alt, text: alt.text + e.text };
      } else neu.push({ typ: 'assistent', id: e.nachrichtId, text: e.text, fertig: false });
      return neu;
    }
    case 'nachricht': {
      const i = finde('assistent', (x) => x.id === e.nachrichtId);
      const eintrag: VerlaufEintrag = { typ: 'assistent', id: e.nachrichtId, text: e.text, fertig: true };
      if (i >= 0) neu[i] = eintrag; else neu.push(eintrag);
      return neu;
    }
    case 'werkzeug_start':
      if (finde('werkzeug', (x) => x.toolUseId === e.toolUseId) >= 0) return eintraege;
      neu.push({ typ: 'werkzeug', toolUseId: e.toolUseId, tool: e.tool, eingabe: e.eingabe, ok: null, ergebnisKurz: null, dauerMs: null });
      return neu;
    case 'werkzeug_ende': {
      const i = finde('werkzeug', (x) => x.toolUseId === e.toolUseId);
      if (i >= 0) neu[i] = { ...(neu[i] as Extract<VerlaufEintrag, { typ: 'werkzeug' }>), ok: e.ok, ergebnisKurz: e.ergebnisKurz, dauerMs: e.dauerMs };
      return neu;
    }
    case 'freigabe_anfrage':
      if (finde('freigabe', (x) => x.anfrageId === e.anfrageId) >= 0) return eintraege;
      neu.push({ typ: 'freigabe', anfrageId: e.anfrageId, tool: e.tool, stufe: e.stufe, eingabe: e.eingabe, vorschau: e.vorschau, ergebnis: null });
      return neu;
    case 'rueckfrage':
      if (finde('rueckfrage', (x) => x.anfrageId === e.anfrageId) >= 0) return eintraege;
      neu.push({ typ: 'rueckfrage', anfrageId: e.anfrageId, fragen: e.fragen, ergebnis: null });
      return neu;
    case 'freigabe_erledigt': {
      const f = finde('freigabe', (x) => x.anfrageId === e.anfrageId);
      if (f >= 0) { const alt = neu[f] as Extract<VerlaufEintrag, { typ: 'freigabe' }>; neu[f] = { ...alt, ergebnis: e.ergebnis, eingabe: e.eingabe ?? alt.eingabe }; return neu; }
      const r = finde('rueckfrage', (x) => x.anfrageId === e.anfrageId);
      if (r >= 0) neu[r] = { ...(neu[r] as Extract<VerlaufEintrag, { typ: 'rueckfrage' }>), ergebnis: e.ergebnis };
      return neu;
    }
    case 'runde_ende': {
      const doppelt = finde('runde', (x) => x.kostenUsd === e.kostenUsd && x.dauerMs === e.dauerMs && x.subtype === e.subtype && JSON.stringify(x.tokens) === JSON.stringify(e.tokens)) >= 0;
      if (doppelt) return eintraege;
      neu.push({ typ: 'runde', kostenUsd: e.kostenUsd, tokens: e.tokens, dauerMs: e.dauerMs, subtype: e.subtype });
      return neu;
    }
    case 'fehler':
      if (finde('fehler', (x) => x.code === e.code && x.text === e.text) >= 0) return eintraege;
      neu.push({ typ: 'fehler', code: e.code, text: e.text });
      return neu;
    default:
      return eintraege;
  }
}

export const formatUsd = (usd: number) => `${usd.toFixed(2).replace('.', ',')} $`;

/**
 * Führt einen frisch vom Server geholten (gespeicherten) Verlauf mit dem lokalen Live-Zustand zusammen,
 * statt diesen zu überschreiben. Nötig, weil der Server Assistententext erst bei `nachricht` speichert
 * (laufende `text_delta`-Teile fehlen im Abruf), Werkzeug- und Freigabezeilen beim Start mit leerem Ergebnis
 * stehen und eine gerade gesendete Nutzernachricht beim Abruf noch fehlen kann.
 * Regeln: der gespeicherte Stand ist die Grundlage; Live-Einträge mit ID, die dort fehlen, werden angehängt;
 * bei gleicher ID gewinnt der Stand mit Ergebnis (Live, wenn der Abruf noch den offenen Stand hat);
 * überzählige Nutzernachrichten stehen vor den übrigen Live-Einträgen.
 */
export function mergeVerlauf(gespeichert: VerlaufEintrag[], live: VerlaufEintrag[]): VerlaufEintrag[] {
  const ergebnis = [...gespeichert];
  const nutzerExtra: VerlaufEintrag[] = [];
  const rest: VerlaufEintrag[] = [];
  const nutzerGespeichert = gespeichert.filter((x) => x.typ === 'nutzer').length;
  let nutzerGesehen = 0;
  for (const l of live) {
    switch (l.typ) {
      case 'nutzer':
        nutzerGesehen += 1;
        if (nutzerGesehen > nutzerGespeichert) nutzerExtra.push(l);
        break;
      case 'assistent': {
        const i = ergebnis.findIndex((x) => x.typ === 'assistent' && x.id === l.id);
        if (i < 0) rest.push(l);
        break;
      }
      case 'werkzeug': {
        const i = ergebnis.findIndex((x) => x.typ === 'werkzeug' && x.toolUseId === l.toolUseId);
        if (i < 0) rest.push(l);
        else if ((ergebnis[i] as Extract<VerlaufEintrag, { typ: 'werkzeug' }>).ok === null && l.ok !== null) ergebnis[i] = l;
        break;
      }
      case 'freigabe':
      case 'rueckfrage': {
        const i = ergebnis.findIndex((x) => x.typ === l.typ && x.anfrageId === l.anfrageId);
        if (i < 0) rest.push(l);
        else if ((ergebnis[i] as { ergebnis: FreigabeErgebnis | null }).ergebnis === null && l.ergebnis !== null) ergebnis[i] = l;
        break;
      }
      case 'runde':
        if (!ergebnis.some((x) => x.typ === 'runde' && x.kostenUsd === l.kostenUsd && x.dauerMs === l.dauerMs && x.subtype === l.subtype && JSON.stringify(x.tokens) === JSON.stringify(l.tokens))) rest.push(l);
        break;
      case 'fehler':
        if (!ergebnis.some((x) => x.typ === 'fehler' && x.code === l.code && x.text === l.text)) rest.push(l);
        break;
    }
  }
  return [...ergebnis, ...nutzerExtra, ...rest];
}
