import type { FreigabeAntwort } from '@buchhaltung/shared';
import { Children, isValidElement, useEffect, useRef, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { Icon } from '../shell/Icon';
import { FreigabeKarte } from './FreigabeKarte';
import { RueckfrageKarte } from './RueckfrageKarte';
import { formatUsd, type VerlaufEintrag } from './verlaufHelfer';
import { verweiseZuLinks } from './verweise';
import { werkzeugName } from './werkzeugNamen';

interface Props {
  eintraege: VerlaufEintrag[];
  onAntwort: (anfrageId: string, antwort: FreigabeAntwort) => void | Promise<void>;
  /** Wird angeboten, wenn das Budget der Unterhaltung aufgebraucht ist (Fehlercode `ERROR_MAX_BUDGET_USD`). */
  onBudgetErhoehen?: () => void | Promise<void>;
  /** Der Assistent arbeitet, ohne dass gerade Text einläuft: Punkte-Animation am Ende. */
  denkt?: boolean;
  /** Inhalt bei leerer Unterhaltung. */
  leer?: ReactNode;
  /** Abgeschlossene Geschäftsjahre; Buchungskarten in diesen Jahren tragen einen Warnhinweis. */
  gesperrteJahre?: number[];
  /** Dateiname zu einer Anhang-ID, für Karten wie „Beleg anhängen“. */
  anhangName?: (id: number) => string | undefined;
}

type Werkzeug = Extract<VerlaufEintrag, { typ: 'werkzeug' }>;

/** Reiner Text eines Markdown-Knotens, um Beträge in Tabellenzellen zu erkennen. */
function textVon(kinder: ReactNode): string {
  return Children.toArray(kinder).map((k) => (typeof k === 'string' || typeof k === 'number' ? String(k) : isValidElement<{ children?: ReactNode }>(k) ? textVon(k.props.children) : '')).join('');
}
/** Beträge wie „1.234,56 €“, „−59,99“ oder „19 %“; Datumsangaben und Jahreszahlen bleiben linksbündig. */
const BETRAG = /^[−-]?\s?\d[\d.]*(,\d+\s?(€|%|\$)?|\s?(€|%|\$))$/;

/** Nur App-interne Pfade (`/konten?konto=1200`) werden zu Links; alles andere erscheint als reiner Text, Bilder entfallen. */
const MARKDOWN_KOMPONENTEN: Components = {
  a: ({ href, children }) => (href && /^\/(?![/\\])/.test(href) ? <Link to={href}>{children}</Link> : <span>{children}</span>),
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => <div className="agent-tabelle"><table>{children}</table></div>,
  td: ({ children, style }) => <td style={style} className={BETRAG.test(textVon(children).trim()) ? 'zahl' : undefined}>{children}</td>,
};

const ABSCHLUSS: Record<string, string> = { error_during_execution: 'abgebrochen', error_max_turns: 'Schrittlimit erreicht', error_max_budget_usd: 'Budget erreicht' };
const sekunden = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

function Schritt({ e }: { e: Werkzeug }) {
  const icon = e.ok === null ? <span className="agent-kreisel" aria-hidden="true" /> : <Icon name={e.ok ? 'ok' : 'fehler'} groesse={14} />;
  return (
    <details className={`agent-schritt ${e.ok === false ? 'fehlgeschlagen' : ''}`}>
      <summary>{icon}<span>{werkzeugName(e.tool)}</span><code>{e.tool}</code>{e.dauerMs !== null && <small>{sekunden(e.dauerMs)}</small>}</summary>
      <pre>{JSON.stringify(e.eingabe, null, 1)}</pre>
      {e.ergebnisKurz !== null && <pre className="ergebnis">{e.ergebnisKurz}</pre>}
    </details>
  );
}

/** Aufeinanderfolgende Tool-Aufrufe als eine zugeklappte Zeile; laufende Aufrufe stehen in der Zusammenfassung. */
function Schritte({ liste }: { liste: Werkzeug[] }) {
  const laufend = liste.find((w) => w.ok === null);
  const fehler = liste.filter((w) => w.ok === false).length;
  const namen = [...new Set(liste.map((w) => werkzeugName(w.tool)))].join(', ');
  return (
    <details className={`agent-schritte ${laufend ? 'laeuft' : ''}`}>
      <summary>
        {laufend ? <span className="agent-kreisel" aria-hidden="true" /> : <Icon name="pfeilRechts" groesse={14} />}
        <span className="agent-schritte-text">{laufend ? `${werkzeugName(laufend.tool)} …` : `${liste.length === 1 ? '1 Schritt' : `${liste.length} Schritte`} · ${namen}`}</span>
        {fehler > 0 && <span className="chip chip-fehler">{fehler === 1 ? '1 Fehler' : `${fehler} Fehler`}</span>}
      </summary>
      <div className="agent-schritte-liste">{liste.map((w) => <Schritt key={w.toolUseId} e={w} />)}</div>
    </details>
  );
}

type Block = { art: 'einzeln'; e: VerlaufEintrag; i: number } | { art: 'schritte'; liste: Werkzeug[]; i: number };

function bloecke(eintraege: VerlaufEintrag[]): Block[] {
  const aus: Block[] = [];
  eintraege.forEach((e, i) => {
    const letzter = aus[aus.length - 1];
    if (e.typ === 'werkzeug' && letzter?.art === 'schritte') letzter.liste.push(e);
    else if (e.typ === 'werkzeug') aus.push({ art: 'schritte', liste: [e], i });
    else aus.push({ art: 'einzeln', e, i });
  });
  return aus;
}

const jahrVon = (datum: string | undefined) => (datum ? Number(datum.slice(0, 4)) : NaN);

export function Verlauf({ eintraege, onAntwort, onBudgetErhoehen, denkt = false, leer, gesperrteJahre = [], anhangName }: Props) {
  const ende = useRef<HTMLDivElement>(null);
  useEffect(() => { ende.current?.scrollIntoView?.({ block: 'end' }); }, [eintraege, denkt]);
  // Die Erhöhung gilt nur für die jüngste Budget-Meldung; nach einer neuen Nutzernachricht ist sie erledigt.
  const letzteNutzer = eintraege.reduce((m, e, i) => (e.typ === 'nutzer' ? i : m), -1);
  const letzter = eintraege[eintraege.length - 1];
  const textLaeuft = letzter?.typ === 'assistent' && !letzter.fertig;
  return (
    <div className="agent-verlauf" aria-live="polite">
      {eintraege.length === 0 && leer}
      {bloecke(eintraege).map((b) => {
        if (b.art === 'schritte') return <Schritte key={b.liste[0]!.toolUseId} liste={b.liste} />;
        const { e, i } = b;
        switch (e.typ) {
          case 'nutzer': return (
            <div key={i} className="agent-nachricht nutzer">
              {e.text}
              {e.anhangIds.length > 0 && <span className="agent-anhang-zeile"><Icon name="bueroklammer" groesse={13} />{e.anhangIds.length} {e.anhangIds.length === 1 ? 'Anhang' : 'Anhänge'}</span>}
            </div>
          );
          case 'assistent': return <div key={e.id} className={`agent-nachricht assistent ${e.fertig ? '' : 'laeuft'}`}><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={MARKDOWN_KOMPONENTEN}>{verweiseZuLinks(e.text)}</ReactMarkdown></div>;
          case 'werkzeug': return null; // steht in einem Schritte-Block
          case 'freigabe': return <FreigabeKarte key={e.anfrageId} eintrag={e} gesperrt={gesperrteJahre.includes(jahrVon(e.vorschau?.datum))} anhangName={anhangName} onAntwort={(a) => onAntwort(e.anfrageId, a)} />;
          case 'rueckfrage': return <RueckfrageKarte key={e.anfrageId} eintrag={e} onAntwort={(a) => onAntwort(e.anfrageId, a)} />;
          case 'runde': return (
            <div key={i} className="agent-runde" title={`${e.tokens.eingabe + e.tokens.cacheLesen} Eingabe-Tokens · ${e.tokens.ausgabe} Ausgabe-Tokens`}>
              {formatUsd(e.kostenUsd)} · {sekunden(e.dauerMs)}{e.subtype !== 'success' && ` · ${ABSCHLUSS[e.subtype] ?? e.subtype}`}
            </div>
          );
          case 'fehler': return (
            <div key={i} className="agent-fehler" role="alert">
              <Icon name="fehler" groesse={16} />
              <span><strong>{e.code}</strong> {e.text}</span>
              {e.code === 'ERROR_MAX_BUDGET_USD' && onBudgetErhoehen && i > letzteNutzer && <button type="button" className="sekundaer klein" onClick={() => void onBudgetErhoehen()}>Budget um 5 $ erhöhen</button>}
            </div>
          );
        }
      })}
      {denkt && !textLaeuft && <div className="agent-denkt" role="status" aria-label="Assistent arbeitet"><span /><span /><span /></div>}
      <div ref={ende} />
    </div>
  );
}
