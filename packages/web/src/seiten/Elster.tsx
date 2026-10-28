import { elsterSeiten, type AusfuellFeld, type ElsterArt } from '@buchhaltung/shared';
import { useState } from 'react';
import { useAusfuellhilfe } from '../api/hooks';
import { KopierWert } from '../komponenten/KopierWert';
import { StatusText } from '../komponenten/ui/Chip';
import { Reiter } from '../komponenten/ui/Reiter';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

const REITER: { wert: ElsterArt; name: string }[] = [{ wert: 'ust', name: 'Umsatzsteuer' }, { wert: 'kst', name: 'Körperschaftsteuer' }, { wert: 'gewst', name: 'Gewerbesteuer' }];

const AKTION: Record<AusfuellFeld['aktion'], { text: string; titel: string }> = {
  eintragen: { text: 'eintragen', titel: 'In Mein ELSTER eintippen' },
  pruefen: { text: 'vergleichen', titel: 'ELSTER rechnet oder überträgt den Wert selbst; er muss so erscheinen' },
  info: { text: 'nicht in ELSTER', titel: 'Setzt das Finanzamt fest; zur Kontrolle des Bescheids' },
};

export function Elster() {
  const { jahr } = useJahr();
  const [art, setArt] = useState<ElsterArt>('ust');
  const { data: h, isLoading, error } = useAusfuellhilfe(art, jahr);
  return (
    <section>
      <Seitenkopf bereich="Jahresabschluss" titel={`ELSTER-Anleitung ${jahr}`}>
        <a className="knopf sekundaer" href={`/api/exporte/elster/${art}/${jahr}`} download>PDF</a>
      </Seitenkopf>
      <Reiter label="Erklärung" reiter={REITER} aktiv={art} onWahl={setArt} />
      {isLoading ? <p>Lade …</p> : error || !h ? <p><StatusText ton="fehler">Ausfüllhilfe konnte nicht geladen werden.</StatusText></p> : (
        <>
          {h.einstieg && <p className="elster-einstieg">{h.einstieg}</p>}
          {h.warnungen.map((w, i) => <p key={`${i}-${w}`}><StatusText ton="warnung">{w}</StatusText></p>)}
          {elsterSeiten(h.felder).map((s) => (
            <div key={`${s.formular}-${s.seite}`} className="elster-seite">
              <h3>{s.seite ? <>{s.formular} › {s.seite}</> : 'Nicht in ELSTER (setzt das Finanzamt fest)'}</h3>
              <div className="karte ohne-rand-innen tabelle-rahmen">
                {/* Feste Spaltenbreiten, damit Wert, Aktion und Herleitung in allen Abschnitten untereinander stehen. */}
                <table className="elster-tabelle">
                  <colgroup><col className="sp-zeile" /><col /><col className="sp-wert" /><col className="sp-aktion" /><col className="sp-herleitung" /></colgroup>
                  <thead><tr><th>Zeile</th><th>Bezeichnung</th><th>Wert</th><th>Aktion</th><th>Herleitung</th></tr></thead>
                  <tbody>
                    {s.felder.map((f) => (
                      <tr key={f.schluessel}>
                        <td>{f.zeile ?? '–'} {!f.geprueft && <span className="ungeprueft" title="Zeile nicht in Mein ELSTER gesehen; über die Bezeichnung suchen">ungeprüft</span>}</td>
                        <td>{f.bezeichnung}</td>
                        <td><KopierWert wert={f.copy} /></td>
                        <td><span className={`badge aktion-${f.aktion}`} title={AKTION[f.aktion].titel}>{AKTION[f.aktion].text}</span></td>
                        <td className="leise klein">{f.herleitung}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          <p><small>{h.hinweis}</small></p>
        </>
      )}
    </section>
  );
}
