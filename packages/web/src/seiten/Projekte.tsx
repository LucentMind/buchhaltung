import type { AuswertungModus, Projekt, ProjektEingabe, ProjektHinweis, ProjektVergleich } from '@buchhaltung/shared';
import { formatEuro } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { projekteApi, useProjekte, useProjektEinstellung, useProjektVergleich } from '../api/projekte';
import { datumDe, zahl } from '../komponenten/anzeige';
import { Anteilsbalken } from '../komponenten/diagramme/Anteilsbalken';
import { ProjektDetailAnsicht } from '../komponenten/projekte/ProjektDetailAnsicht';
import { ProjektChip } from '../komponenten/projekte/ProjektWahl';
import { ProjektFormular } from '../komponenten/projekte/ProjektFormular';
import { prozentText, STATUS_NAMEN } from '../komponenten/projekte/projektHelfer';
import { Chip, StatusText } from '../komponenten/ui/Chip';
import { Menue } from '../komponenten/ui/Menue';
import { Schublade } from '../komponenten/ui/Schublade';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

const KEYS = ['projekte', 'projektauswertung', 'projektdetail', 'projekt-einstellung'];
type Ton = 1 | 2 | 3 | 4;

function Hinweis({ h }: { h: ProjektHinweis }) {
  if (h.art === 'umsatz_ohne_projekt') return <StatusText ton="warnung"><Link to="/buchen?projekt=umsatz_ohne">{formatEuro(h.cent)} Umsatz {h.jahr} ohne Projekt</Link> – bitte zuordnen, sonst verzerrt er den Umlageschlüssel.</StatusText>;
  if (h.art === 'vorlaeufig') return <StatusText ton="neutral">{h.jahr} ist nicht abgeschlossen; die Zahlen sind vorläufig.</StatusText>;
  return <StatusText ton="warnung">AfA {h.jahr}: beim Projekt gebucht {formatEuro(h.gebuchtCent)}, laut Anlagen {formatEuro(h.sollCent)}.</StatusText>;
}

function Vergleich({ v }: { v: ProjektVergleich }) {
  const summe = (f: (z: ProjektVergleich['projekte'][number]) => number) => v.projekte.reduce((s, z) => s + f(z), 0);
  return (
    <div className="karte ohne-rand-innen tabelle-rahmen">
      <table aria-label={`Projektvergleich ${v.jahr}`}>
        <thead>
          <tr><th scope="col">Projekt</th><th scope="col" className="zahl">Umsatz</th><th scope="col" className="zahl">Direkte Kosten</th><th scope="col" className="zahl">Deckungsbeitrag</th><th scope="col" className="zahl">Schlüssel</th><th scope="col" className="zahl">Gemeinkosten</th><th scope="col" className="zahl">Ergebnis</th><th scope="col" className="zahl">Marge</th></tr>
        </thead>
        <tbody>
          {v.projekte.map((z) => (
            <tr key={z.projektId}>
              <td><span className={`projekt-punkt ton-${z.ton}`} aria-hidden="true" /> <Link to={`/projekte?projekt=${z.projektId}`}>{z.name}</Link>{z.status !== 'aktiv' && <> <Chip>{STATUS_NAMEN[z.status]}</Chip></>}</td>
              <td className="zahl">{zahl(z.umsatzCent)}</td>
              <td className="zahl">{zahl(z.direkteKostenCent)}</td>
              <td className="zahl">{zahl(z.deckungsbeitragCent)}</td>
              <td className="zahl">{prozentText(z.schluessel)}</td>
              <td className="zahl">{zahl(-z.umlageCent)}</td>
              <td className="zahl"><strong>{zahl(z.ergebnisCent)}</strong></td>
              <td className="zahl">{z.margeProzent === null ? '–' : `${z.margeProzent.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><th scope="row">Summe Projekte</th><td className="zahl">{zahl(summe((z) => z.umsatzCent))}</td><td className="zahl">{zahl(summe((z) => z.direkteKostenCent))}</td><td className="zahl">{zahl(summe((z) => z.deckungsbeitragCent))}</td><td /><td className="zahl">{zahl(-summe((z) => z.umlageCent))}</td><td className="zahl">{zahl(summe((z) => z.ergebnisCent))}</td><td /></tr>
          {v.nichtVerteiltCent !== 0 && <tr><th scope="row">Firma, nicht verteilt</th><td colSpan={5} /><td className="zahl">{zahl(v.nichtVerteiltCent)}</td><td /></tr>}
          <tr><th scope="row">Ertragsteuer</th><td colSpan={5} /><td className="zahl">{zahl(v.ertragsteuerCent)}</td><td /></tr>
          <tr><th scope="row">Jahresergebnis</th><td colSpan={5} /><td className="zahl"><strong>{zahl(v.jahresergebnisCent)}</strong></td><td /></tr>
        </tfoot>
      </table>
    </div>
  );
}

export function Projekte() {
  const { jahr } = useJahr();
  const [params, setParams] = useSearchParams();
  const modus: AuswertungModus = params.get('modus') === 'kumuliert' ? 'kumuliert' : 'jahr';
  const projektParam = params.get('projekt');
  const { data: v, error: vergleichFehler } = useProjektVergleich(jahr, modus);
  const { data: projekte = [] } = useProjekte();
  const { data: einstellung } = useProjektEinstellung();
  const [schublade, setSchublade] = useState<Projekt | 'neu' | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const aktualisieren = () => Promise.all(KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const setzeModus = (m: AuswertungModus) => { const n = new URLSearchParams(params); if (m === 'jahr') n.delete('modus'); else n.set('modus', m); setParams(n); };
  const speichern = async (e: ProjektEingabe) => {
    if (schublade === 'neu') await projekteApi.anlegen(e);
    else if (schublade) await projekteApi.aendern(schublade.id, e);
    setSchublade(null);
    await aktualisieren();
  };
  const loeschen = async (p: Projekt) => {
    if (!window.confirm(`Projekt „${p.name}“ löschen?`)) return;
    setFehler(null);
    try { await projekteApi.loeschen(p.id); await aktualisieren(); } catch (e) { setFehler(e instanceof Error ? e.message : 'Löschen fehlgeschlagen'); }
  };
  const startjahrSetzen = async (wert: string) => {
    const umlageStartjahr = Number(wert);
    if (!Number.isInteger(umlageStartjahr) || umlageStartjahr === einstellung?.umlageStartjahr) return;
    setFehler(null);
    try { await projekteApi.einstellungSetzen({ umlageStartjahr }); await aktualisieren(); } catch (e) { setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen'); }
  };
  const exportUrl = (format: 'pdf' | 'csv', teil?: string) => `/api/exporte/projekte/${format}?jahr=${jahr}&modus=${modus}${teil ? `&teil=${teil}` : ''}`;

  if (projektParam !== null) return <ProjektDetailAnsicht projektId={Number(projektParam)} jahr={jahr} modus={modus} />;

  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Bücher" titel="Projekte">
        <span role="group" aria-label="Zeitraum">
          <button type="button" className="filter-chip" aria-pressed={modus === 'jahr'} onClick={() => setzeModus('jahr')}>{jahr}</button>
          <button type="button" className="filter-chip" aria-pressed={modus === 'kumuliert'} onClick={() => setzeModus('kumuliert')}>kumuliert bis {jahr}</button>
        </span>
        <Menue label="Exportieren" punkte={[
          { name: 'PDF-Bericht', onWahl: () => window.open(exportUrl('pdf'), '_blank') },
          { name: 'CSV Projekt-GuV', onWahl: () => window.open(exportUrl('csv', 'guv'), '_blank') },
          { name: 'CSV Kategorien', onWahl: () => window.open(exportUrl('csv', 'kategorien'), '_blank') },
          { name: 'CSV Monatsverlauf', onWahl: () => window.open(exportUrl('csv', 'monate'), '_blank') },
        ]} />
        <button type="button" onClick={() => setSchublade('neu')}>Projekt anlegen</button>
      </Seitenkopf>
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      {vergleichFehler && <StatusText ton="fehler">{vergleichFehler instanceof Error ? vergleichFehler.message : 'Laden fehlgeschlagen'}</StatusText>}
      {v?.hinweise.map((h, i) => <Hinweis key={i} h={h} />)}
      {v && v.projekte.length > 0 && (
        <>
          <Vergleich v={v} />
          <div className="karte">
            <h2>Umsatz und Kosten je Projekt</h2>
            <Anteilsbalken label={`Umsatz und Kosten je Projekt ${jahr}`} zeilen={v.projekte.map((z) => ({
              name: z.kuerzel,
              teile: [
                { name: 'Ergebnis', cent: Math.max(0, z.ergebnisCent), ton: 1 as Ton },
                { name: 'Direkte Kosten', cent: z.direkteKostenCent, ton: 3 as Ton },
                { name: 'Gemeinkosten', cent: -z.umlageCent, ton: 4 as Ton },
              ],
            }))} />
          </div>
        </>
      )}
      {v && v.projekte.length === 0 && <p className="leerzustand">Noch keine Projekte. Lege ein Projekt an und ordne Buchungen im Journal zu.</p>}
      <div className="karte ohne-rand-innen tabelle-rahmen">
        <table aria-label="Projekte">
          <thead><tr><th scope="col">Projekt</th><th scope="col">Zeitraum</th><th scope="col">Status</th><th scope="col"><span className="unsichtbar">Aktionen</span></th></tr></thead>
          <tbody>
            {projekte.map((p) => (
              <tr key={p.id}>
                <td><ProjektChip projekt={p} /> {p.name}</td>
                <td>{datumDe(p.startDatum)} – {p.endeDatum ? datumDe(p.endeDatum) : 'offen'}</td>
                <td>{STATUS_NAMEN[p.status]}</td>
                <td className="zahl"><Menue label={`Aktionen für ${p.name}`} punkte={[{ name: 'Bearbeiten', onWahl: () => setSchublade(p) }, { name: 'Löschen', gefahr: true, onWahl: () => void loeschen(p) }]} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {einstellung && (
        <label className="leise">Gemeinkosten umlegen ab
          <input key={einstellung.umlageStartjahr} type="number" min={2000} max={2100} defaultValue={einstellung.umlageStartjahr} onBlur={(e) => void startjahrSetzen(e.target.value)} aria-label="Umlage ab Jahr" />
        </label>
      )}
      <Schublade titel={schublade === 'neu' ? 'Projekt anlegen' : 'Projekt bearbeiten'} offen={schublade !== null} onSchliessen={() => setSchublade(null)}>
        {schublade !== null && <ProjektFormular key={schublade === 'neu' ? 'neu' : schublade.id} start={schublade === 'neu' ? null : schublade} onSpeichern={speichern} onAbbrechen={() => setSchublade(null)} />}
      </Schublade>
    </section>
  );
}
