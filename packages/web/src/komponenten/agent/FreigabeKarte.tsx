import { STEUERSCHLUESSEL_CODES, steuerschluesselNachCode, formatEuro, parseBetrag, type FreigabeAntwort, type FreigabeErgebnis } from '@buchhaltung/shared';
import { useState, type MouseEvent } from 'react';
import { datumDe } from '../anzeige';
import { Icon, type IconName } from '../shell/Icon';
import { Feld, useFeldPruefung } from '../ui/Feld';
import { einfachFehler, pruefeZeilen } from './buchungPruefen';
import { FreigabeFelder } from './FreigabeFelder';
import type { VerlaufEintrag } from './verlaufHelfer';
import { SCHREIB_TITEL } from './werkzeugNamen';

type Eintrag = Extract<VerlaufEintrag, { typ: 'freigabe' }>;

const WARNUNG: Record<string, string> = {
  buchung_loeschen: 'Die Buchung wird endgültig gelöscht. Auswertungen und Belegnummernfolge ändern sich.',
  buchung_stornieren: 'Es entsteht eine Stornobuchung mit vertauschten Seiten; das Original bleibt bestehen.',
  beleg_entfernen: 'Der Beleg wird von der Buchung getrennt; die Datei wird gelöscht, wenn keine andere Buchung sie nutzt.',
  vorlage_loeschen: 'Die Vorlage wird gelöscht; Bank-Import-Vorschläge nutzen sie dann nicht mehr.',
  anlage_loeschen: 'Das Anlagegut wird gelöscht; AfA-Buchungen müssen über den Abschlussablauf neu erzeugt werden.',
  jahr_abschliessen: 'Das Geschäftsjahr wird gesperrt. Änderungen sind danach nur nach Entsperren mit Begründung möglich.',
};
const ERGEBNIS: Record<FreigabeErgebnis, string> = { freigegeben: 'freigegeben', bearbeitet: 'bearbeitet und freigegeben', abgelehnt: 'abgelehnt', verfallen: 'verfallen', beantwortet: 'beantwortet' };

function Vorschau({ v }: { v: NonNullable<Eintrag['vorschau']> }) {
  const ausgeglichen = v.sollCent === v.habenCent;
  return (
    <div className="agent-buchung">
      <div className="agent-buchung-kopf"><span>{datumDe(v.datum)}</span><span className="mono">{v.belegnummer}</span></div>
      <div className="agent-buchung-text">{v.text}</div>
      <table className="agent-vorschau">
        <tbody>
          {v.zeilen.map((z, i) => (
            <tr key={i} className={z.erzeugtDurchSteuer ? 'steuerzeile' : ''}>
              <td className="seite" title={z.seite === 'soll' ? 'Soll' : 'Haben'}>{z.seite === 'soll' ? 'S' : 'H'}</td>
              <td className="mono">{z.konto}</td>
              <td>{z.kontoName}{z.steuerschluessel && z.steuerschluessel !== 'KEIN' && <span className="chip">{z.steuerschluessel}</span>}</td>
              <td className="zahl">{formatEuro(z.betragCent)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={ausgeglichen ? '' : 'unausgeglichen'}>
            <td colSpan={3}>{ausgeglichen ? 'Soll = Haben' : `Soll ${formatEuro(v.sollCent)} ≠ Haben ${formatEuro(v.habenCent)}`}</td>
            <td className="zahl">{ausgeglichen ? formatEuro(v.sollCent) : '≠'}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

type Einfach = { art: 'einfach'; datum: string; text: string; richtung: 'ausgabe' | 'einnahme'; bruttoCent: number; finanzkonto: string; gegenkonto: string; steuerschluessel: string; entgeltCent?: number; belegnummer?: string };

/** Betrag für das Eingabefeld ohne Eurozeichen (`49,99`). */
const betragFeld = (cent: number) => formatEuro(cent).replace(/\s?€/, '');

function BuchungBearbeiten({ eingabe, gesperrt, onFertig, onAbbruch }: { eingabe: Record<string, unknown>; gesperrt: boolean; onFertig: (e: Record<string, unknown>) => void; onAbbruch: () => void }) {
  const innen = (eingabe['eingabe'] ?? {}) as Record<string, unknown>;
  const einfach = innen['art'] === 'einfach' ? (innen as Einfach) : null;
  const [f, setF] = useState(() => (einfach ? { ...einfach, brutto: betragFeld(einfach.bruttoCent), entgelt: einfach.entgeltCent ? betragFeld(einfach.entgeltCent) : '' } : null));
  const [zeilenText, setZeilenText] = useState(() => (einfach ? '' : JSON.stringify(innen['zeilen'] ?? [], null, 1)));
  const [fehler, setFehler] = useState<string | null>(null);
  const p = useFeldPruefung(f ? einfachFehler(f) : {});
  const fertig = (ev: MouseEvent<HTMLButtonElement>) => {
    try {
      if (f) {
        // Prüfung vor dem Senden (Spec 6.2): ungültige Eingaben erreichen den Server nicht.
        if (!p.freigeben(ev.currentTarget.closest('.agent-bearbeiten')!)) return;
        const { brutto, entgelt, ...rest } = f;
        const neu: Record<string, unknown> = { ...rest, bruttoCent: parseBetrag(brutto) };
        if (entgelt.trim()) neu['entgeltCent'] = parseBetrag(entgelt); else delete neu['entgeltCent'];
        setFehler(null);
        onFertig({ ...eingabe, eingabe: neu });
      } else {
        const zeilen: unknown = JSON.parse(zeilenText);
        const problem = pruefeZeilen(zeilen);
        if (problem) { setFehler(problem); return; }
        setFehler(null);
        onFertig({ ...eingabe, eingabe: { ...innen, zeilen } });
      }
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Ungültige Eingabe');
    }
  };
  return (
    <div className="agent-bearbeiten">
      {f ? (
        <>
          <Feld pruefung={p} name="datum" label="Datum"><input {...p.eingabe('datum')} value={f.datum} onChange={(e) => setF({ ...f, datum: e.target.value })} /></Feld>
          <label>Text<input value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
          <Feld pruefung={p} name="brutto" label="Betrag brutto (€)"><input {...p.eingabe('brutto')} value={f.brutto} onChange={(e) => setF({ ...f, brutto: e.target.value })} /></Feld>
          <label>Richtung<select value={f.richtung} onChange={(e) => setF({ ...f, richtung: e.target.value as Einfach['richtung'] })}><option value="ausgabe">Ausgabe</option><option value="einnahme">Einnahme</option></select></label>
          <Feld pruefung={p} name="finanzkonto" label="Finanzkonto"><input {...p.eingabe('finanzkonto')} value={f.finanzkonto} onChange={(e) => setF({ ...f, finanzkonto: e.target.value })} /></Feld>
          <Feld pruefung={p} name="gegenkonto" label="Gegenkonto"><input {...p.eingabe('gegenkonto')} value={f.gegenkonto} onChange={(e) => setF({ ...f, gegenkonto: e.target.value })} /></Feld>
          <label>Steuerschlüssel<select value={f.steuerschluessel} onChange={(e) => setF({ ...f, steuerschluessel: e.target.value })}>{STEUERSCHLUESSEL_CODES.filter((c) => !steuerschluesselNachCode(c).nurRechnung).map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <Feld pruefung={p} name="entgelt" label="Entgelt (€)"><input {...p.eingabe('entgelt')} value={f.entgelt} onChange={(e) => setF({ ...f, entgelt: e.target.value })} /></Feld>
        </>
      ) : (
        <label className="voll">Zeilen (JSON)<textarea rows={8} value={zeilenText} onChange={(e) => setZeilenText(e.target.value)} /></label>
      )}
      {fehler && <p className="fehler" role="alert">{fehler}</p>}
      <div className="aktionen"><button type="button" disabled={gesperrt} onClick={fertig}>Geändert freigeben</button><button type="button" className="sekundaer" disabled={gesperrt} onClick={onAbbruch}>Abbrechen</button></div>
    </div>
  );
}

const STUFEN_ICON: Record<Eintrag['stufe'], IconName> = { normal: 'einstellungen', buchung: 'buchen', kritisch: 'warnung' };
const ERGEBNIS_TON: Record<FreigabeErgebnis, string> = { freigegeben: 'chip-ok', bearbeitet: 'chip-ok', beantwortet: 'chip-ok', abgelehnt: 'chip-fehler', verfallen: '' };

interface KartenProps {
  eintrag: Eintrag;
  onAntwort: (a: FreigabeAntwort) => void | Promise<void>;
  /** Das Buchungsdatum liegt in einem abgeschlossenen Geschäftsjahr. */
  gesperrt?: boolean;
  anhangName?: (id: number) => string | undefined;
}

export function FreigabeKarte({ eintrag, onAntwort, gesperrt = false, anhangName }: KartenProps) {
  const [modus, setModus] = useState<'ansicht' | 'bearbeiten' | 'ablehnen'>('ansicht');
  const [kommentar, setKommentar] = useState('');
  const [verstanden, setVerstanden] = useState(false);
  const [sendet, setSendet] = useState(false);
  const kritisch = eintrag.stufe === 'kritisch';
  /** Sperrt die Knöpfe, bis die Anfrage beantwortet ist (kein doppeltes Absenden). */
  const antworte = async (a: FreigabeAntwort) => {
    setSendet(true);
    try { await onAntwort(a); } finally { setSendet(false); }
  };
  const offen = !eintrag.ergebnis;
  const titel = SCHREIB_TITEL[eintrag.tool] ?? eintrag.tool;
  return (
    <section className={`agent-karte stufe-${eintrag.stufe} ${offen ? 'offen' : 'erledigt'}`} aria-label={titel}>
      <div className="agent-karte-kopf">
        <Icon name={STUFEN_ICON[eintrag.stufe]} groesse={16} />
        <strong>{titel}</strong>
        {eintrag.ergebnis
          ? <span className={`chip ${ERGEBNIS_TON[eintrag.ergebnis]}`}>{ERGEBNIS[eintrag.ergebnis]}</span>
          : <span className={`chip ${kritisch ? 'chip-fehler' : 'chip-akzent'}`}>Freigabe nötig</span>}
      </div>
      <div className="agent-karte-inhalt">
        {kritisch && offen && <p className="agent-warnung">{WARNUNG[eintrag.tool] ?? 'Diese Aktion ist nicht ohne Weiteres rückgängig zu machen.'}</p>}
        {gesperrt && offen && eintrag.vorschau && (
          <p className="agent-warnung gelb">Das Geschäftsjahr {eintrag.vorschau.datum.slice(0, 4)} ist abgeschlossen. Die Buchung scheitert, bis es über den Warn-Dialog auf der Seite Buchen entsperrt ist.</p>
        )}
        {eintrag.vorschau ? <Vorschau v={eintrag.vorschau} /> : <FreigabeFelder eingabe={eintrag.eingabe} anhangName={anhangName} />}
        {eintrag.ergebnis === 'bearbeitet' && eintrag.vorschau && <p className="agent-karte-notiz">Mit deinen Änderungen ausgeführt; die Vorschau zeigt den ursprünglichen Vorschlag.</p>}
      </div>
      {offen && modus === 'ansicht' && (
        <div className="aktionen">
          {kritisch && <label className="schalter"><input type="checkbox" checked={verstanden} onChange={(e) => setVerstanden(e.target.checked)} /> Ich habe die Folgen verstanden</label>}
          <button type="button" className={kritisch ? 'gefahr' : ''} disabled={sendet || (kritisch && !verstanden)} onClick={() => void antworte({ entscheidung: 'freigeben' })}>Freigeben</button>
          {eintrag.stufe === 'buchung' && <button type="button" className="sekundaer" disabled={sendet} onClick={() => setModus('bearbeiten')}>Bearbeiten</button>}
          <button type="button" className="text" disabled={sendet} onClick={() => setModus('ablehnen')}>Ablehnen</button>
        </div>
      )}
      {offen && modus === 'bearbeiten' && <BuchungBearbeiten eingabe={eintrag.eingabe} gesperrt={sendet} onFertig={(e) => void antworte({ entscheidung: 'freigeben', eingabe: e })} onAbbruch={() => setModus('ansicht')} />}
      {offen && modus === 'ablehnen' && (
        <div className="agent-bearbeiten">
          <label className="voll">Rückmeldung an den Assistenten<textarea rows={2} placeholder="Grund oder Alternative (optional)" value={kommentar} onChange={(e) => setKommentar(e.target.value)} /></label>
          <div className="aktionen"><button type="button" className="gefahr" disabled={sendet} onClick={() => void antworte(kommentar.trim() ? { entscheidung: 'ablehnen', kommentar: kommentar.trim() } : { entscheidung: 'ablehnen' })}>Ablehnung senden</button><button type="button" className="text" disabled={sendet} onClick={() => setModus('ansicht')}>Zurück</button></div>
        </div>
      )}
    </section>
  );
}
