import { formatEuro, type RechnungBerechnung } from '@buchhaltung/shared';
import { Link } from 'react-router-dom';

const ZIEL: Record<string, string> = { stammdaten: '/einstellungen?bereich=firma', rechnungseinstellungen: '/einstellungen?bereich=rechnungen', kunde: '/kunden-artikel', rechnung: '' };

interface Props { berechnung: RechnungBerechnung; onBestaetigen: () => void; onAbbrechen: () => void; laeuft: boolean }

export function FestschreibenDialog({ berechnung, onBestaetigen, onAbbrechen, laeuft }: Props) {
  const ok = berechnung.befunde.length === 0;
  return (
    <div className="dialog-hintergrund" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="festschreiben-titel">
        <h2 id="festschreiben-titel">Rechnung festschreiben</h2>
        <p>Die Rechnung erhält die Nummer <strong>{berechnung.naechsteNummer}</strong> über {formatEuro(berechnung.bruttoCent)} und wird gebucht. Danach lässt sie sich nicht mehr ändern, nur korrigieren oder stornieren.</p>
        {berechnung.rundungsdifferenzCent !== 0 && <p>Rundungsdifferenz zu den eingegebenen Bruttopreisen: {formatEuro(berechnung.rundungsdifferenzCent)}</p>}
        {!ok && (
          <>
            <p>Vor dem Festschreiben fehlen noch Angaben:</p>
            <ul aria-label="Fehlende Angaben">
              {berechnung.befunde.map((b) => <li key={b.feld}><span>{b.text}</span>{ZIEL[b.ziel] ? <> – <Link to={ZIEL[b.ziel]!}>ergänzen</Link></> : null}</li>)}
            </ul>
          </>
        )}
        <div className="aktionen">
          <button type="button" className="sekundaer" autoFocus disabled={laeuft} onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" disabled={!ok || laeuft} onClick={onBestaetigen}>Jetzt festschreiben</button>
        </div>
      </div>
    </div>
  );
}
