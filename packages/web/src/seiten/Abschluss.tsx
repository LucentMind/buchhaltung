import { formatEuro, type RueckstellungEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiFehler, api } from '../api/client';
import { BUCHUNGS_KEYS, useAbschlussStatus, useEinstellungen, useErgebnisuebernahme, useKonten, type Pruefung, type SchrittName, type SteuerHerleitung } from '../api/hooks';
import { naechsterBuchungsschritt, pruefungsGruppen, pruefungsZiel, schrittleiste, verlustvortragTeile } from '../komponenten/abschlussHelfer';
import { zahl } from '../komponenten/anzeige';
import { Anteilsbalken } from '../komponenten/diagramme/Anteilsbalken';
import { SchrittListe } from '../komponenten/SchrittListe';
import { Icon } from '../komponenten/shell/Icon';
import { JahrStatusChip } from '../komponenten/shell/JahrWechsler';
import { Chip, StatusText } from '../komponenten/ui/Chip';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';

function Verweis({ p }: { p: Pruefung }) {
  const ziel = pruefungsZiel(p);
  if (!ziel) return null;
  return ziel.anker ? <a href={ziel.href}>{ziel.text}</a> : <Link to={ziel.href}>{ziel.text}</Link>;
}

function PruefungenKarte({ pruefungen }: { pruefungen: Pruefung[] }) {
  const [alleBelege, setAlleBelege] = useState(false);
  const g = pruefungsGruppen(pruefungen);
  const hinweisAnzahl = g.hinweise.length + g.belegFehlt.length;
  if (pruefungen.length === 0) {
    return <section className="karte"><div className="karte-kopf"><h2>1 · Prüfungen</h2></div><StatusText ton="ok">Keine Auffälligkeiten</StatusText></section>;
  }
  return (
    <section className="karte ohne-rand-innen">
      <div className="karte-kopf innen">
        <h2>1 · Prüfungen</h2>
        {g.fehler.length > 0 && <Chip ton="fehler">{g.fehler.length} Fehler</Chip>}
        {hinweisAnzahl > 0 && <Chip ton="warnung">{hinweisAnzahl} Hinweise</Chip>}
      </div>
      {g.fehler.length > 0 && (
        <div className="pruef-gruppe">
          <h3 className="pruef-titel">Fehler</h3>
          <ul>{g.fehler.map((p, i) => <li key={i}><StatusText ton="fehler">{p.text}</StatusText><Verweis p={p} /></li>)}</ul>
        </div>
      )}
      {g.hinweise.length > 0 && (
        <div className="pruef-gruppe">
          <h3 className="pruef-titel">Hinweise</h3>
          <ul>{g.hinweise.map((p, i) => <li key={i}><StatusText ton="warnung">{p.text}</StatusText><Verweis p={p} /></li>)}</ul>
        </div>
      )}
      {g.belegFehlt.length > 0 && (
        <div className="pruef-gruppe">
          <h3 className="pruef-titel">{g.belegFehlt.length === 1 ? '1 Buchung ohne Beleg' : `${g.belegFehlt.length} Buchungen ohne Beleg`}</h3>
          <ul>{(alleBelege ? g.belegFehlt : g.belegFehlt.slice(0, 4)).map((p, i) => <li key={i}><span>{p.text}</span><Verweis p={p} /></li>)}</ul>
          {g.belegFehlt.length > 4 && <button type="button" className="text" onClick={() => setAlleBelege(!alleBelege)}>{alleBelege ? 'weniger anzeigen' : `${g.belegFehlt.length - 4} weitere`}</button>}
        </div>
      )}
    </section>
  );
}

const STEUERARTEN_ANZEIGE = [['Körperschaftsteuer', 'kstCent'], ['Solidaritätszuschlag', 'solzCent'], ['Gewerbesteuer', 'gewstCent']] as const;

function SteuernKarte({ jahr, h }: { jahr: number; h: SteuerHerleitung }) {
  if (!h.gueltig) {
    return (
      <section className="karte">
        <div className="karte-kopf"><h2>Steuern {jahr}</h2></div>
        {h.hinweise.map((t, i) => <p key={i} className="hinweis">{t}</p>)}
        <p className="leise">Keine Steuerberechnung für {jahr}.</p>
      </section>
    );
  }
  const s = h.steuern;
  const zeilen = [{ name: 'KSt', teile: verlustvortragTeile(h.vortragKstVorCent, s.kst.verlustvortragNeuCent) }];
  if (h.vortragGewstVorCent !== h.vortragKstVorCent || s.gewst.verlustvortragNeuCent !== s.kst.verlustvortragNeuCent) {
    zeilen.push({ name: 'GewSt', teile: verlustvortragTeile(h.vortragGewstVorCent, s.gewst.verlustvortragNeuCent) });
  }
  const label = `Verlustvortrag ${zeilen.map((z) => `${z.name}: ${z.teile.filter((t) => t.cent > 0).map((t) => `${t.name} ${zahl(t.cent)}`).join(', ')}`).join('; ')}`;
  return (
    <section className="karte">
      <div className="karte-kopf"><h2>Steuern {jahr}</h2><span className="leise">KSt {zahl(s.kst.steuerCent)} · SolZ {zahl(s.kst.solzCent)} · GewSt {zahl(s.gewst.steuerCent)}</span></div>
      {h.hinweise.map((t, i) => <p key={i} className="hinweis">{t}</p>)}
      <div className="rechenweg-kacheln">
        <div><span>Jahresergebnis</span><strong>{zahl(h.ergebnisCent)}</strong></div>
        <div><span>− Verlustabzug</span><strong>{zahl(s.kst.verlustabzugCent)}</strong></div>
        <div><span>= zu versteuern</span><strong>{zahl(s.kst.zvECent)}</strong></div>
        <div className="summe"><span>Steuern gesamt</span><strong>{zahl(s.summeCent)}</strong></div>
      </div>
      <h3>Verlustvortrag zum 31.12.{jahr}</h3>
      <Anteilsbalken zeilen={zeilen} label={label} />
      <details className="rechenweg">
        <summary>Rechenweg im Detail</summary>
        <table>
          <tbody>
            <tr><td>Jahresergebnis laut GuV</td><td className="zahl">{zahl(h.ergebnisCent)}</td></tr>
            <tr><td>+ nicht abziehbare Steuern (2200, 2208, 4320)</td><td className="zahl">{zahl(h.nichtAbziehbarCent)}</td></tr>
            <tr><td>= steuerliches Ergebnis</td><td className="zahl">{zahl(s.steuerlichesErgebnisCent)}</td></tr>
            <tr><td>− Verlustabzug KSt (Vortrag vorher {zahl(h.vortragKstVorCent)})</td><td className="zahl">{zahl(s.kst.verlustabzugCent)}</td></tr>
            <tr><td>= zu versteuerndes Einkommen</td><td className="zahl">{zahl(s.kst.zvECent)}</td></tr>
            <tr><td>Körperschaftsteuer 15 %</td><td className="zahl">{zahl(s.kst.steuerCent)}</td></tr>
            <tr><td>Solidaritätszuschlag 5,5 %</td><td className="zahl">{zahl(s.kst.solzCent)}</td></tr>
            <tr><td>Gewerbeertrag (nach Gewerbeverlust {zahl(s.gewst.verlustabzugCent)}, auf 100 € abgerundet)</td><td className="zahl">{zahl(s.gewst.gewerbeertragCent)}</td></tr>
            <tr><td>Steuermessbetrag 3,5 %</td><td className="zahl">{zahl(s.gewst.messbetragCent)}</td></tr>
            <tr><td>Gewerbesteuer (Messbetrag × Hebesatz {h.einstellungen.hebesatzProzent} %)</td><td className="zahl">{zahl(s.gewst.steuerCent)}</td></tr>
            {h.ueberschrieben && (
              <tr>
                <td>Überschriebene Jahressteuern (z. B. Bescheid)</td>
                <td className="zahl">{`KSt ${zahl(h.ueberschrieben.kstCent)} · SolZ ${zahl(h.ueberschrieben.solzCent)} · GewSt ${zahl(h.ueberschrieben.gewstCent)}`}</td>
              </tr>
            )}
            {STEUERARTEN_ANZEIGE.map(([name, feld]) => (
              <tr key={feld}>
                <td>{name}: Vorauszahlungen {zahl(h.vorauszahlungen[feld])}</td>
                <td className="zahl">{h.erstattung[feld] > 0 ? `Erstattung ${zahl(h.erstattung[feld])}` : `Rückstellung ${zahl(h.rueckstellung[feld])}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

export function Abschluss() {
  const { jahr } = useJahr();
  const { data: st, isLoading, error } = useAbschlussStatus(jahr);
  const { data: einstellungen } = useEinstellungen();
  const { data: uebernahme = [] } = useErgebnisuebernahme();
  const { data: konten = [] } = useKonten(false);
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);

  const aktualisieren = () => Promise.all([...BUCHUNGS_KEYS, 'einstellungen'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  const melde = (e: unknown) => {
    if (e instanceof ApiFehler && (e.code === 'JAHR_GESPERRT' || e.code === 'DIALOG_OFFEN')) return;
    setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
  };
  const aktion = async (f: () => Promise<unknown>, erfolg?: string) => {
    setFehler(null);
    setMeldung(null);
    setLaeuft(true);
    try {
      await f();
      await aktualisieren();
      if (erfolg) setMeldung(erfolg);
    } catch (e) {
      melde(e);
    } finally {
      setLaeuft(false);
    }
  };

  const ausfuehren = (schritt: SchrittName) => aktion(() => mitSperrpruefung(() => api(`/geschaeftsjahre/${jahr}/abschluss/${schritt}`, { method: 'POST', json: {} })));
  const rueckstellung = (werte: RueckstellungEingabe) => aktion(() => mitSperrpruefung(() => api(`/geschaeftsjahre/${jahr}/abschluss/rueckstellung`, { method: 'PUT', json: werte })));
  const rueckstellungZuruecksetzen = () => aktion(() => mitSperrpruefung(() => api(`/geschaeftsjahre/${jahr}/abschluss/rueckstellung`, { method: 'DELETE' })));
  const abschliessen = () => {
    if (!window.confirm(`Jahr ${jahr} abschließen? Änderungen sind danach nur noch über den Warn-Dialog möglich.`)) return;
    void aktion(() => api(`/geschaeftsjahre/${jahr}/abschliessen`, { method: 'POST', json: {} }), `Jahr ${jahr} ist abgeschlossen.`);
  };
  const uebernehmen = () => aktion(() => api('/migration/ergebnisuebernahme', { method: 'POST', json: {} }), 'Ergebnisübernahme gebucht.');

  if (isLoading) return <p>Lade …</p>;
  if (error || !st) return <p><StatusText ton="fehler">Abschlussstatus konnte nicht geladen werden.</StatusText></p>;
  const leiste = schrittleiste(st);
  const kontoNamen = new Map(konten.map((k) => [k.nummer, k.name]));

  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Jahresabschluss" titel={`Abschluss ${jahr}`}>
        <JahrStatusChip status={st.status} />
        {einstellungen && (
          <Link to="/einstellungen?bereich=firma">
            Hebesatz {einstellungen.hebesatzProzent} % · Verlustvortrag {formatEuro(einstellungen.verlustvortragKstCent)}{einstellungen.verlustvortragStandJahr ? ` (Stand ${einstellungen.verlustvortragStandJahr})` : ''}
          </Link>
        )}
      </Seitenkopf>
      {st.status === 'geaendert_nach_abschluss' && <div className="sperr-banner"><Icon name="warnung" /> Nach dem Abschluss geändert: Ablauf wiederholen und erneut abschließen.</div>}
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      {meldung && <StatusText ton="ok">{meldung}</StatusText>}

      {uebernahme.length > 0 && (
        <section className="karte hinweis-karte">
          <div className="karte-kopf"><h2>Ergebnisübernahme für migrierte Jahre</h2></div>
          <p>Die Jahre {uebernahme.map((u) => u.jahr).join(', ')} stammen aus dem Excel-Archiv und haben noch keine Ergebnisbuchung. Die Übernahme bucht je Jahr das Jahresergebnis auf das Sammelkonto 9990 und zum 01.01. des Folgejahres auf den Verlustvortrag 0868 (bzw. Gewinnvortrag 0860), ohne die Jahre zu entsperren. Kumuliert: {formatEuro(uebernahme.reduce((s, u) => s + u.ergebnisCent, 0))}.</p>
          <button type="button" disabled={laeuft} onClick={uebernehmen}>Ergebnisübernahme buchen</button>
        </section>
      )}

      <ol className="schrittleiste" aria-label="Abschlussschritte">
        {leiste.map((s) => (
          <li key={s.schluessel} className={`leisten-schritt zustand-${s.zustand}${s.naechster ? ' naechster' : ''}`} aria-current={s.naechster ? 'step' : undefined}>
            <span className="leisten-zustand">{s.naechster ? 'jetzt' : s.text}</span>
            <span className="leisten-name">{s.nr} {s.name}</span>
          </li>
        ))}
      </ol>

      <div className="zeile oben">
        <div className="spalte breit">
          <SchrittListe schritte={st.schritte} steuern={st.steuern} laeuft={laeuft} onAusfuehren={ausfuehren} onRueckstellung={rueckstellung} onRueckstellungZuruecksetzen={rueckstellungZuruecksetzen} kontoNamen={kontoNamen} naechster={naechsterBuchungsschritt(leiste)} />
          <SteuernKarte jahr={jahr} h={st.steuern} />
        </div>
        <aside className="spalte">
          <PruefungenKarte pruefungen={st.pruefungen} />
          <section className="karte">
            <div className="karte-kopf"><h2>7 · Bilanz prüfen</h2></div>
            {st.bilanz.differenzCent === 0 ? <StatusText ton="ok">Aktiva = Passiva</StatusText> : <StatusText ton="fehler">Bilanz geht nicht auf: Differenz {formatEuro(st.bilanz.differenzCent)}</StatusText>}
            <p><Link to="/auswertungen">Bilanz und GuV {jahr} öffnen</Link></p>
          </section>
          <section className="karte">
            <div className="karte-kopf"><h2>8 · Jahr abschließen</h2></div>
            {st.gruende.length > 0 && (
              <>
                <p className="gruende-kopf">Vor dem Abschluss noch zu erledigen:</p>
                <ul className="gruende">{st.gruende.map((g, i) => <li key={i}><StatusText ton="fehler">{g}</StatusText></li>)}</ul>
              </>
            )}
            <button type="button" disabled={!st.abschliessbar || laeuft || st.status === 'abgeschlossen'} onClick={abschliessen}>
              {st.status === 'abgeschlossen' ? `Jahr ${jahr} ist abgeschlossen` : `Jahr ${jahr} abschließen`}
            </button>
          </section>
        </aside>
      </div>
    </section>
  );
}
