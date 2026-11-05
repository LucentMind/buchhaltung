import { formatEuro, parseBetrag, type BelegEingang, type BelegFelder } from '@buchhaltung/shared';
import { useId, useState } from 'react';
import { datumDe } from '../anzeige';
import { Chip, StatusText } from '../ui/Chip';
import { betragFehler } from '../ui/pruefHelfer';
import { centAlsEingabe, erkanntText, statusText, STUFE_TEXT, STUFE_TON } from './belegeingangHelfer';

interface Props {
  eintrag: BelegEingang;
  anmeldungFehlt: boolean;
  onAendern: (felder: BelegFelder) => Promise<void>;
  onZuordnen: (buchungId: number) => Promise<void>;
  onWaehlen: () => void;
  onLesen: () => Promise<void>;
  onVerwerfen: () => Promise<void>;
  /** Fehlt, solange die Buchungs-Schublade nicht angebunden ist. */
  onAnlegen?: () => void;
}

/** Ein Beleg im Eingang: Felder direkt änderbar (Speichern beim Verlassen), Vorschlag mit Gründen, Aktionen. */
export function BelegZeile({ eintrag: e, anmeldungFehlt, onAendern, onZuordnen, onWaehlen, onLesen, onVerwerfen, onAnlegen }: Props) {
  const [fehler, setFehler] = useState<string | null>(null);
  // Die Wahl hängt an der Buchung, nicht an der Position: nach einem Neuladen kann die Reihenfolge anders sein.
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [betragHinweis, setBetragHinweis] = useState<string | undefined>();
  const betragHinweisId = useId();
  const k = e.kandidaten.find((c) => c.buchungId === gewaehlt) ?? e.kandidaten[0];
  const ausfuehren = async (aktion: () => Promise<void>) => {
    setFehler(null);
    try {
      await aktion();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Aktion fehlgeschlagen');
    }
  };
  const speichereText = (feld: 'aussteller' | 'rechnungsnummer', wert: string) => {
    if (wert.trim() === (e[feld] ?? '')) return;
    void ausfuehren(() => onAendern({ [feld]: wert.trim() === '' ? null : wert.trim() }));
  };
  const speichereBetrag = (wert: string) => {
    const problem = betragFehler(wert, { pflicht: false });
    setBetragHinweis(problem);
    if (problem) return;
    const alt = e.betragCent === null ? '' : centAlsEingabe(e.betragCent);
    if (wert.trim() === alt) return;
    void ausfuehren(() => onAendern({ betragCent: wert.trim() === '' ? null : parseBetrag(wert) }));
  };
  const status = statusText(e);
  const lesend = e.status === 'wird_gelesen';

  return (
    <li className="beleg-zeile" aria-label={e.dateiname}>
      <div className="beleg-datei">
        <a href={`/api/belege/${e.sha256}`} target="_blank" rel="noreferrer">{e.dateiname}</a>
        <small className="leise">{e.quelle === 'ordner' ? 'aus data/eingang · ' : ''}erkannt: {erkanntText(e)}</small>
        {status && <small><StatusText ton={e.status === 'fehler' ? 'fehler' : 'warnung'}>{status}</StatusText></small>}
        {e.moeglichDoppeltMit !== null && <small><StatusText ton="warnung">möglicherweise doppelt</StatusText></small>}
      </div>
      <div className="beleg-felder">
        <label>Datum<input type="date" defaultValue={e.datum ?? ''} key={`d-${e.datum}`} onBlur={(x) => x.target.value !== (e.datum ?? '') && void ausfuehren(() => onAendern({ datum: x.target.value || null }))} /></label>
        <div className="feld">
          <label>Betrag<input inputMode="decimal" aria-invalid={betragHinweis ? true : undefined} aria-describedby={betragHinweis ? betragHinweisId : undefined} defaultValue={e.betragCent === null ? '' : centAlsEingabe(e.betragCent)} key={`b-${e.betragCent}`} onChange={(x) => { if (betragHinweis) setBetragHinweis(betragFehler(x.target.value, { pflicht: false })); }} onBlur={(x) => speichereBetrag(x.target.value)} /></label>
          {betragHinweis && <p className="feld-hinweis" id={betragHinweisId}>{betragHinweis}</p>}
        </div>
        <label>Aussteller<input defaultValue={e.aussteller ?? ''} key={`a-${e.aussteller}`} onBlur={(x) => speichereText('aussteller', x.target.value)} /></label>
        <label>Rechnungsnummer<input defaultValue={e.rechnungsnummer ?? ''} key={`r-${e.rechnungsnummer}`} onBlur={(x) => speichereText('rechnungsnummer', x.target.value)} /></label>
      </div>
      <div className="beleg-vorschlag">
        {e.stufe && <Chip ton={STUFE_TON[e.stufe]}>{STUFE_TEXT[e.stufe]}</Chip>}
        {k ? (
          <>
            <span><span className="mono">{k.belegnummer}</span> · {datumDe(k.datum)} · {k.text} · {formatEuro(k.betragCent)}{k.jahrGesperrt && <> · <span title={`Jahr ${k.jahr} abgeschlossen, Zuordnung wird protokolliert`}>🔒 {k.jahr}</span></>}</span>
            <small className="leise">{k.gruende.join(' · ')}</small>
            {e.kandidaten.length > 1 && (
              <label>Kandidat<select value={k.buchungId} onChange={(x) => setGewaehlt(Number(x.target.value))}>{e.kandidaten.map((c) => <option key={c.buchungId} value={c.buchungId}>{c.belegnummer} · {c.text}</option>)}</select></label>
            )}
          </>
        ) : e.stufe === 'kein_treffer' ? <span className="leise">Keine passende Buchung; der Beleg wartet auf den nächsten Bank-Import.</span> : null}
      </div>
      <div className="beleg-aktionen">
        {k && <button type="button" onClick={() => void ausfuehren(() => onZuordnen(k.buchungId))}>Zuordnen</button>}
        <button type="button" className="sekundaer" onClick={onWaehlen}>Buchung wählen</button>
        {onAnlegen && <button type="button" className="sekundaer" onClick={onAnlegen}>Buchung anlegen</button>}
        {e.status !== 'erkannt' && <button type="button" className="sekundaer" disabled={anmeldungFehlt || lesend} onClick={() => void ausfuehren(onLesen)}>Mit Claude lesen</button>}
        <button type="button" className="sekundaer" onClick={() => window.confirm(`Beleg „${e.dateiname}“ verwerfen?`) && void ausfuehren(onVerwerfen)}>Verwerfen</button>
      </div>
      {fehler && <p className="voll"><StatusText ton="fehler">{fehler}</StatusText></p>}
    </li>
  );
}
