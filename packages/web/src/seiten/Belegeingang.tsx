import type { BelegEingang } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { belegeingangApi, useBelegeingang } from '../api/belegeingang';
import { BUCHUNGS_KEYS } from '../api/hooks';
import { aufnahmeMeldung, centAlsEingabe, FILTER, passt, usd, type BelegFilter } from '../komponenten/belegeingang/belegeingangHelfer';
import { BelegZeile } from '../komponenten/belegeingang/BelegZeile';
import { BuchungWaehlen } from '../komponenten/belegeingang/BuchungWaehlen';
import { OhneBelegKarte } from '../komponenten/belegeingang/OhneBelegKarte';
import { Chip, StatusText } from '../komponenten/ui/Chip';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useErfassung } from '../kontext/ErfassungKontext';

export function Belegeingang() {
  const { data, isLoading, error } = useBelegeingang();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<BelegFilter>('alle');
  const [meldungen, setMeldungen] = useState<string[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [ziehen, setZiehen] = useState(false);
  const [waehlenFuer, setWaehlenFuer] = useState<BelegEingang | null>(null);
  const oeffneErfassung = useErfassung();

  const aktualisieren = () => Promise.all([...BUCHUNGS_KEYS].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  const ausfuehren = async (aktion: () => Promise<unknown>) => {
    setFehler(null);
    try {
      await aktion();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Aktion fehlgeschlagen');
    } finally {
      await aktualisieren();
    }
  };
  /** Öffnet die Buchungs-Schublade vorbelegt; nach dem Buchen wird der Beleg zugeordnet. */
  const anlegen = (e: BelegEingang) => void ausfuehren(async () => {
    const v = await belegeingangApi.buchungsvorschlag(e.id);
    oeffneErfassung({
      titel: `Buchung aus „${e.dateiname}“${v.quelle ? ` (Kontierung ${v.quelle})` : ''}`,
      vorbelegung: {
        ...(v.datum ? { datum: v.datum } : {}),
        text: v.text,
        ...(v.bruttoCent !== null ? { betrag: centAlsEingabe(v.bruttoCent) } : {}),
        richtung: v.richtung,
        finanzkonto: v.finanzkonto,
        ...(v.gegenkonto ? { gegenkonto: v.gegenkonto } : {}),
        steuerschluessel: v.steuerschluessel,
      },
      nachBuchen: async (b) => {
        await belegeingangApi.zuordnen(e.id, b.id);
        await aktualisieren();
      },
    });
  });
  /** Nacheinander hochladen; jede Datei meldet ihr eigenes Ergebnis. */
  const hochladen = async (dateien: File[]) => {
    const neu: string[] = [];
    for (const d of dateien) {
      try {
        neu.push(aufnahmeMeldung(d.name, await belegeingangApi.hochladen(d)));
      } catch (err) {
        neu.push(`${d.name}: ${err instanceof Error ? err.message : 'Fehler'}`);
      }
      setMeldungen([...neu]);
    }
    await aktualisieren();
  };
  const ablegen = (e: DragEvent) => {
    e.preventDefault();
    setZiehen(false);
    void hochladen([...e.dataTransfer.files]);
  };

  if (isLoading) return <p>Lade …</p>;
  if (error || !data) return <p><StatusText ton="fehler">Belegeingang konnte nicht geladen werden.</StatusText></p>;

  const sichere = data.eintraege.filter((e) => e.stufe === 'sicher').length;
  const offene = data.eintraege.filter((e) => e.status === 'nicht_erkannt' || e.status === 'fehler').length;
  const sichtbar = data.eintraege.filter((e) => passt(e, filter));

  return (
    <section className={ziehen ? 'seite-stapel belegeingang ziehen' : 'seite-stapel belegeingang'} onDragOver={(e) => { e.preventDefault(); setZiehen(true); }} onDragLeave={() => setZiehen(false)} onDrop={ablegen}>
      <Seitenkopf bereich="Laufend" titel={<>Belegeingang <Chip>{data.eintraege.length}</Chip></>}>
        <span className="leise">Claude: {usd(data.kostenMonatUsd)} von {usd(data.deckelUsd)} in diesem Monat · Modus {data.modus}</span>
      </Seitenkopf>

      <div className="dateizone">
        <p>PDF, PNG oder JPG hierher ziehen (mehrere auf einmal) oder</p>
        <label className="knopf">Dateien wählen<input className="unsichtbar" type="file" multiple accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => {
          // Dateien zuerst lesen, dann das Feld leeren (sonst ist die Liste im Browser leer).
          const dateien = [...(e.target.files ?? [])];
          e.target.value = '';
          void hochladen(dateien);
        }} /></label>
        <small className="leise">Dateien in data/eingang/ werden alle 5 Minuten übernommen.</small>
      </div>
      {meldungen.length > 0 && <ul className="meldung">{meldungen.map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}</ul>}
      {data.anmeldungFehlt && <p><StatusText ton="warnung">Keine Anmeldung für Claude: im Terminal claude auth login ausführen oder ANTHROPIC_API_KEY setzen und den Server neu starten.</StatusText></p>}
      {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}

      <div className="zeile">
        <section className="karte breit" aria-labelledby="eingang-liste">
          <div className="karte-kopf">
            <h2 id="eingang-liste">Wartende Belege</h2>
            <button type="button" disabled={sichere === 0} onClick={() => void ausfuehren(belegeingangApi.zuordnenSichere)}>Alle sicheren zuordnen ({sichere})</button>
            {offene > 0 && <button type="button" className="sekundaer" disabled={data.anmeldungFehlt} onClick={() => void ausfuehren(belegeingangApi.lesenAlle)}>Nicht erkannte mit Claude lesen ({offene})</button>}
          </div>
          <div className="filterleiste">
            {FILTER.map(([wert, name]) => <button key={wert} type="button" className="filter-chip" aria-pressed={filter === wert} onClick={() => setFilter(wert)}>{name}</button>)}
          </div>
          {sichtbar.length === 0 ? <p className="leise">{data.eintraege.length === 0 ? 'Der Eingang ist leer.' : 'Kein Beleg in diesem Filter.'}</p> : (
            <ul className="beleg-liste">
              {sichtbar.map((e) => (
                <BelegZeile
                  key={e.id}
                  eintrag={e}
                  anmeldungFehlt={data.anmeldungFehlt}
                  onAendern={async (felder) => { await belegeingangApi.aendern(e.id, felder); await aktualisieren(); }}
                  onZuordnen={async (buchungId) => { await belegeingangApi.zuordnen(e.id, buchungId); await aktualisieren(); }}
                  onWaehlen={() => setWaehlenFuer(e)}
                  onLesen={async () => { await belegeingangApi.lesen(e.id); await aktualisieren(); }}
                  onVerwerfen={async () => { await belegeingangApi.verwerfen(e.id); await aktualisieren(); }}
                  onAnlegen={() => anlegen(e)}
                />
              ))}
            </ul>
          )}
        </section>
        <OhneBelegKarte />
      </div>
      <BuchungWaehlen eintrag={waehlenFuer} onWahl={async (buchungId) => { if (waehlenFuer) await belegeingangApi.zuordnen(waehlenFuer.id, buchungId); await aktualisieren(); }} onSchliessen={() => setWaehlenFuer(null)} />
    </section>
  );
}
