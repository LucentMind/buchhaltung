import type { Einstellungen as EinstellungenTyp, Stammdaten, VorlageEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, apiUpload } from '../api/client';
import { BUCHUNGS_KEYS, useAnpassungsvorschlag, useEinstellungen, useGeschaeftsjahre, useKonten, useStammdaten, useVorlagen } from '../api/hooks';
import { useProjekte } from '../api/projekte';
import { AssistentEinstellungen } from '../komponenten/agent/AssistentEinstellungen';
import { BelegeingangEinstellungen } from '../komponenten/belegeingang/BelegeingangEinstellungen';
import { RechnungEinstellungKarte } from '../komponenten/rechnung/RechnungEinstellungKarte';
import { Datensicherung } from '../komponenten/sicherung/Datensicherung';
import { datumDe } from '../komponenten/anzeige';
import { Betrag } from '../komponenten/Betrag';
import { StammdatenFormular } from '../komponenten/StammdatenFormular';
import { TaxonomieZuordnung } from '../komponenten/TaxonomieZuordnung';
import { StatusText } from '../komponenten/ui/Chip';
import { Dateizone } from '../komponenten/ui/Dateizone';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { VorlagenVerwaltung } from '../komponenten/VorlagenVerwaltung';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';

const BEREICHE = [['firma', 'Firma und Steuern'], ['rechnungen', 'Rechnungen'], ['ebilanz', 'E-Bilanz-Zuordnung'], ['vorlagen', 'Vorlagen'], ['assistent', 'Assistent'], ['belegeingang', 'Belegeingang'], ['sicherung', 'Datensicherung'], ['import', 'Import und Migration']] as const;
type Bereich = (typeof BEREICHE)[number][0];
const istBereich = (w: string | null): w is Bereich => BEREICHE.some(([b]) => b === w);

interface ImportBericht {
  buchungenJeJahr: Record<string, number>;
  ebWerte: number;
  klaerungen: number;
  reparaturen: string[];
  hinweise: string[];
  ebAbgleich: { abschlussJahr: number; konto: string; excelCent: number; berechnetCent: number; differenzCent: number }[];
  abgeschlosseneJahre: number[];
  offeneJahre: number[];
  letztesArchivJahr: number | null;
}

export function Einstellungen() {
  const [params] = useSearchParams();
  const bereichParam = params.get('bereich');
  const bereich: Bereich = istBereich(bereichParam) ? bereichParam : 'firma';
  const [datei, setDatei] = useState<File | null>(null);
  const [ersetzen, setErsetzen] = useState(false);
  const [bericht, setBericht] = useState<ImportBericht | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [aktionsFehler, setAktionsFehler] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const { data: vorschlag } = useAnpassungsvorschlag();
  const { data: jahre = [] } = useGeschaeftsjahre();
  const { data: konten = [] } = useKonten(true);
  const { data: vorlagen = [] } = useVorlagen();
  const { data: projekte = [] } = useProjekte();
  const { jahr } = useJahr();
  const { data: stammdaten } = useStammdaten();
  const { data: steuerParameter } = useEinstellungen();
  const stammdatenSpeichern = async (s: Stammdaten, e: EinstellungenTyp) => {
    await api('/stammdaten', { method: 'PUT', json: s });
    await api('/einstellungen', { method: 'PUT', json: e });
    await Promise.all(['stammdaten', 'einstellungen', 'fristen', 'ebilanz', 'abschluss', 'elster'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  };
  const vorlageSpeichern = async (id: number | null, e: VorlageEingabe) => {
    await (id === null ? api('/vorlagen', { method: 'POST', json: e }) : api(`/vorlagen/${id}`, { method: 'PUT', json: e }));
    await queryClient.invalidateQueries({ queryKey: ['vorlagen'] });
  };
  const vorlageLoeschen = async (id: number) => {
    if (!window.confirm('Vorlage löschen? Bestehende Buchungen bleiben unberührt.')) return;
    try {
      await api(`/vorlagen/${id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['vorlagen'] });
    } catch (err) {
      setAktionsFehler(err instanceof Error ? err.message : 'Löschen fehlgeschlagen');
    }
  };
  const alleAktualisieren = () => Promise.all([...BUCHUNGS_KEYS, 'klaerung'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const anpassungBuchen = async () => {
    if (!vorschlag) return;
    setAktionsFehler(null);
    try {
      await mitSperrpruefung(() => api(`/migration/anpassung`, { method: 'POST', json: {} }));
      await alleAktualisieren();
    } catch (err) {
      setAktionsFehler(err instanceof Error ? err.message : 'Buchen fehlgeschlagen');
    }
  };

  const importieren = async (e: FormEvent) => {
    e.preventDefault();
    if (!datei) return;
    if (ersetzen && !window.confirm('Alle vorhandenen Buchungen, Jahre und Protokolle werden gelöscht. Fortfahren?')) return;
    setFehler(null);
    setLaeuft(true);
    try {
      const formular = new FormData();
      formular.append('datei', datei);
      setBericht(await apiUpload<ImportBericht>(`/migration/excel?ersetzen=${ersetzen ? 1 : 0}`, formular));
      await alleAktualisieren();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Import fehlgeschlagen');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <section>
      <Seitenkopf bereich="System" titel="Einstellungen" />
      {aktionsFehler && <p><StatusText ton="fehler">{aktionsFehler}</StatusText></p>}
      <div className="einstellungen">
        <nav aria-label="Bereiche der Einstellungen" className="unternavigation">
          {BEREICHE.map(([b, name]) => <Link key={b} to={`?bereich=${b}`} aria-current={b === bereich ? 'page' : undefined}>{name}</Link>)}
        </nav>
        <div className="einstellungen-inhalt seite-stapel">
          {bereich === 'firma' && (
            <section className="karte">
              <div className="karte-kopf"><h2>Firma, Register und Steuerparameter</h2></div>
              {stammdaten && steuerParameter ? <StammdatenFormular stammdaten={stammdaten} einstellungen={steuerParameter} onSpeichern={stammdatenSpeichern} /> : <p>Lade …</p>}
            </section>
          )}
          {bereich === 'rechnungen' && (
            <section className="karte">
              <div className="karte-kopf"><h2>Rechnungen</h2></div>
              <RechnungEinstellungKarte />
            </section>
          )}
          {bereich === 'ebilanz' && <TaxonomieZuordnung jahr={jahr} />}
          {bereich === 'assistent' && (
            <section className="karte">
              <div className="karte-kopf"><h2>Assistent</h2></div>
              <AssistentEinstellungen />
            </section>
          )}
          {bereich === 'belegeingang' && (
            <section className="karte">
              <div className="karte-kopf"><h2>Belegeingang</h2></div>
              <BelegeingangEinstellungen />
            </section>
          )}
          {bereich === 'vorlagen' && <VorlagenVerwaltung konten={konten} vorlagen={vorlagen} projekte={projekte} onSpeichern={vorlageSpeichern} onLoeschen={vorlageLoeschen} />}
          {bereich === 'sicherung' && <Datensicherung />}
          {bereich === 'import' && (
            <>
              <section className="karte gefahr-karte">
                <div className="karte-kopf"><h2>Excel-Archiv importieren</h2></div>
                <form className="maske einspaltig" onSubmit={importieren}>
                  <Dateizone label="Excel-Archiv" accept=".xls,.xlsx" beschreibung="Buchungsarchiv als .xls" datei={datei} onDatei={setDatei} />
                  <label className="schalter"><input type="checkbox" checked={ersetzen} onChange={(e) => setErsetzen(e.target.checked)} /> vorhandene Daten ersetzen (löscht alle Buchungen, Jahre und Protokolle vor dem Import)</label>
                  {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
                  <div className="aktionen">
                    <button type="submit" className={ersetzen ? 'gefahr' : undefined} disabled={!datei || laeuft}>{laeuft ? 'Importiere …' : ersetzen ? 'Ersetzen und importieren …' : 'Importieren'}</button>
                  </div>
                </form>
              </section>
              {bericht && (
                <section className="karte">
                  <div className="karte-kopf"><h2>Importbericht</h2></div>
                  <p>Buchungen je Jahr: {Object.entries(bericht.buchungenJeJahr).map(([j, n]) => `${j}: ${n}`).join(', ')}</p>
                  <p>EB-Werte: {bericht.ebWerte} · Klärungsfälle: {bericht.klaerungen} · Abgeschlossen: {bericht.abgeschlosseneJahre.join(', ')} · Offen: {bericht.offeneJahre.join(', ') || '–'}</p>
                  <h3>EB-Abgleich (nur Abweichungen)</h3>
                  <table>
                    <thead><tr><th>Abschluss</th><th>Konto</th><th className="zahl">Archiv</th><th className="zahl">Berechnet</th><th className="zahl">Differenz</th></tr></thead>
                    <tbody>
                      {bericht.ebAbgleich.filter((a) => a.differenzCent !== 0).map((a, i) => (
                        <tr key={i}><td>{a.abschlussJahr}</td><td className="mono">{a.konto}</td><td className="zahl"><Betrag cent={a.excelCent} /></td><td className="zahl"><Betrag cent={a.berechnetCent} /></td><td className="zahl"><Betrag cent={a.differenzCent} /></td></tr>
                      ))}
                    </tbody>
                  </table>
                  <h3>Reparaturen</h3>
                  <ul>{bericht.reparaturen.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  <h3>Hinweise</h3>
                  <ul>{bericht.hinweise.map((h, i) => <li key={i}>{h}</li>)}</ul>
                  <p className="leise">Der vollständige Bericht liegt unter <code>&lt;Datenordner&gt;/exports/import-bericht.md</code>.</p>
                </section>
              )}
              {/* Nur nach einem Excel-Import mit Abweichungen: Die EB-Zeilen des Archivs („Abschluss JJJJ“) sind die festgestellten
                  Werte; weichen die aus den importierten Buchungen berechneten Salden ab, schlägt der Server eine Korrekturbuchung vor. */}
              {vorschlag && (
                <section className="karte">
                  <div className="karte-kopf"><h2>Anpassung an festgestellte Bilanz</h2></div>
                  <p>Das importierte Excel-Archiv enthält Eröffnungswerte zum 31.12.{vorschlag.abschlussJahr}. Folgende Bilanzkonten ergeben aus den importierten Buchungen einen anderen Saldo. Die Buchung setzt sie auf die festgestellten Werte; die Summe geht auf {vorschlag.gegenkonto} (Verlustvortrag wie im Archiv).</p>
                  <table>
                    <thead><tr><th>Konto</th><th>Bezeichnung</th><th className="zahl">EB-Wert</th><th className="zahl">Berechnet</th><th className="zahl">Buchung</th></tr></thead>
                    <tbody>
                      {vorschlag.positionen.map((p) => (
                        <tr key={p.konto}><td className="mono">{p.konto}</td><td>{p.name}</td><td className="zahl"><Betrag cent={p.ebCent} /></td><td className="zahl"><Betrag cent={p.berechnetCent} /></td><td className="zahl">{p.differenzCent > 0 ? 'S ' : 'H '}<Betrag cent={Math.abs(p.differenzCent)} /></td></tr>
                      ))}
                      {vorschlag.zeilen.filter((z) => z.konto === vorschlag.gegenkonto).map((z) => (
                        <tr key="gegen"><td className="mono">{z.konto}</td><td>Gegenzeile Verlustvortrag</td><td></td><td></td><td className="zahl">{z.seite === 'soll' ? 'S ' : 'H '}<Betrag cent={z.betragCent} /></td></tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="leise">Enthält die Liste die Bank (1200), fehlen im Excel vermutlich noch die zwei IHK-Zeilen von 2019; dann zuerst das Excel korrigieren und mit „ersetzen“ neu importieren.</p>
                  <div className="aktionen"><button type="button" onClick={anpassungBuchen}>Anpassung zum {datumDe(vorschlag.datum)} buchen</button></div>
                </section>
              )}
              {jahre.filter((j) => j.status === 'offen' && j.jahr < new Date().getFullYear()).map((j) => (
                <p key={j.jahr}><StatusText ton="warnung">Jahr {j.jahr} ist noch offen.</StatusText> Abschließen über den <Link to="/abschluss">Abschlussablauf</Link>.</p>
              ))}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
