import { formatEuro, type AltpostenEingabe, type RechnungBerechnung, type RechnungDetail, type RechnungEntwurf } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiFehler } from '../api/client';
import { BUCHUNGS_KEYS, useStammdaten } from '../api/hooks';
import { useProjekte } from '../api/projekte';
import { RECHNUNGS_KEYS, rechnungenApi, useArtikel, useKunden, useRechnung, useRechnungen } from '../api/rechnungen';
import { datumDe, heuteIso } from '../komponenten/anzeige';
import { AltpostenFormular } from '../komponenten/rechnung/AltpostenFormular';
import { BestaetigenDialog } from '../komponenten/rechnung/BestaetigenDialog';
import { FestschreibenDialog } from '../komponenten/rechnung/FestschreibenDialog';
import { RechnungAnsicht } from '../komponenten/rechnung/RechnungAnsicht';
import { RechnungEditor } from '../komponenten/rechnung/RechnungEditor';
import { leererEntwurf, ZAHLSTATUS_TEXT } from '../komponenten/rechnung/rechnungHelfer';
import { Chip } from '../komponenten/ui/Chip';
import { Reiter } from '../komponenten/ui/Reiter';
import { Schublade } from '../komponenten/ui/Schublade';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useMitSperrpruefung } from '../kontext/SperrKontext';

type Filter = 'alle' | 'entwurf' | 'offen' | 'ueberfaellig' | 'bezahlt' | 'storniert';
const FILTER: { wert: Filter; name: string }[] = [
  { wert: 'alle', name: 'Alle' }, { wert: 'entwurf', name: 'Entwürfe' }, { wert: 'offen', name: 'Offen' }, { wert: 'ueberfaellig', name: 'Überfällig' }, { wert: 'bezahlt', name: 'Bezahlt' }, { wert: 'storniert', name: 'Storniert' },
];
const TON: Partial<Record<RechnungDetail['zahlstatus'], 'ok' | 'warnung'>> = { bezahlt: 'ok', teilbezahlt: 'warnung' };

const alsEntwurf = (r: RechnungDetail): RechnungEntwurf => ({
  kundeId: r.kundeId, projektId: r.projektId ?? null, betreff: r.betreff, rechnungsdatum: r.rechnungsdatum, leistungVon: r.leistungVon, leistungBis: r.leistungBis, preisart: r.preisart, format: r.format,
  kaeuferreferenz: r.kaeuferreferenz, kopftext: r.kopftext, fusstext: r.fusstext, zahlungstext: r.zahlungstext,
  positionen: r.positionen.map((p) => ({ artikelId: p.artikelId, text: p.text, mengeMilli: p.mengeMilli, einheit: p.einheit, preisCent: p.preisCent, steuersatz: p.steuersatz, befreiungsgrund: p.befreiungsgrund, erloeskonto: p.erloeskonto })),
});

export function Rechnungen() {
  const [filter, setFilter] = useState<Filter>('alle');
  const [offen, setOffen] = useState<number | 'neu' | null>(null);
  const [dialog, setDialog] = useState<RechnungBerechnung | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [altposten, setAltposten] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const { data: liste = [] } = useRechnungen(filter === 'alle' ? undefined : filter);
  const { data: kunden = [] } = useKunden();
  const { data: projekte = [] } = useProjekte();
  const { data: artikel = [] } = useArtikel();
  const { data: stammdaten } = useStammdaten();
  const { data: detail } = useRechnung(typeof offen === 'number' ? offen : null);
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const aktualisieren = () => Promise.all([...BUCHUNGS_KEYS, ...RECHNUNGS_KEYS].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  /** Führt eine Aktion mit Sperrprüfung aus; ein Ergebnis mit `id` (Entwurf, Korrektur, Storno) wird in der Schublade geöffnet. */
  const aktion = async (f: () => Promise<unknown>): Promise<boolean> => {
    setFehler(null);
    try {
      const ergebnis = await mitSperrpruefung(f);
      if (ergebnis && typeof ergebnis === 'object' && 'id' in ergebnis) setOffen((ergebnis as RechnungDetail).id);
      return true;
    } catch (e) {
      if (!(e instanceof ApiFehler && (e.code === 'JAHR_GESPERRT' || e.code === 'DIALOG_OFFEN'))) setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
      return false;
    } finally {
      await aktualisieren();
    }
  };
  /** Altposten anlegen: bei gesperrtem Jahr mit Entsperr-Dialog; andere Fehler zeigt das Formular. */
  const altpostenSpeichern = async (e: AltpostenEingabe) => {
    let r: RechnungDetail;
    try {
      r = await mitSperrpruefung(() => rechnungenApi.altposten(e));
    } catch (err) {
      if (err instanceof ApiFehler && (err.code === 'JAHR_GESPERRT' || err.code === 'DIALOG_OFFEN')) return;
      throw err;
    } finally {
      await aktualisieren();
    }
    setAltposten(false);
    setFehler(null);
    setOffen(r.id);
  };
  const schliessen = () => { setOffen(null); setDialog(null); setLoeschen(false); setFehler(null); };
  const heute = heuteIso();
  const meldung = fehler && <p role="alert">{fehler}</p>;

  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Laufend" titel="Rechnungen">
        <button type="button" className="sekundaer" disabled={kunden.length === 0} onClick={() => setAltposten(true)}>Altposten erfassen</button>
        <button type="button" disabled={kunden.length === 0} onClick={() => { setFehler(null); setOffen('neu'); }}>Neue Rechnung</button>
      </Seitenkopf>
      {kunden.length === 0 && <p className="meldung">Zuerst unter „Kunden &amp; Artikel“ einen Kunden anlegen.</p>}
      {offen === null && meldung}
      <div>
        <Reiter label="Filter" reiter={FILTER} aktiv={filter} onWahl={setFilter} />
        <div className="karte ohne-rand-innen tabelle-rahmen">
          <table className="liste">
            <thead><tr><th>Nummer</th><th>Kunde</th><th>Datum</th><th>Fällig</th><th className="zahl">Betrag</th><th className="zahl">Offen</th><th>Status</th></tr></thead>
            <tbody>
              {liste.map((r) => (
                <tr key={r.id} className="klickbar" tabIndex={0} onClick={() => { setFehler(null); setOffen(r.id); }} onKeyDown={(e) => { if (e.key === 'Enter') { setFehler(null); setOffen(r.id); } }}>
                  <td>{r.nummer ?? '–'}</td><td>{r.kundeName}</td><td>{datumDe(r.rechnungsdatum)}</td><td>{r.faelligAm ? datumDe(r.faelligAm) : ''}</td>
                  <td className="zahl">{formatEuro(r.bruttoCent)}</td><td className="zahl">{formatEuro(r.offenCent)}</td>
                  <td>
                    <Chip ton={r.ueberfaelligTage > 0 ? 'fehler' : TON[r.zahlstatus] ?? 'neutral'}>{ZAHLSTATUS_TEXT[r.zahlstatus]}</Chip>
                    {r.ueberfaelligTage > 0 && <span className="leise"> {r.ueberfaelligTage} Tage überfällig</span>}
                  </td>
                </tr>
              ))}
              {liste.length === 0 && <tr><td colSpan={7} className="leise">Keine Rechnungen in dieser Ansicht.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <Schublade titel={offen === 'neu' ? 'Neue Rechnung' : detail?.nummer ?? 'Entwurf'} offen={offen !== null} breit onSchliessen={schliessen}>
        {meldung}
        {offen === 'neu' && kunden[0] && (
          <RechnungEditor start={leererEntwurf(kunden[0].id, heute)} kunden={kunden} artikel={artikel} projekte={projekte}
            onSpeichern={async (e) => { const r = await rechnungenApi.anlegen(e); await aktualisieren(); setOffen(r.id); return r; }} />
        )}
        {detail && detail.status === 'entwurf' && (
          <RechnungEditor key={detail.id} start={alsEntwurf(detail)} kunden={kunden} artikel={artikel} projekte={projekte}
            onSpeichern={async (e) => { const r = await rechnungenApi.ersetzen(detail.id, e); await aktualisieren(); return r; }}
            onVorschau={() => window.open(`/api/rechnungen/${detail.id}/vorschau`, '_blank')}
            onFestschreiben={() => void aktion(async () => { setDialog(await rechnungenApi.berechnen(detail.id)); })}
            onLoeschen={() => setLoeschen(true)} />
        )}
        {detail && detail.status !== 'entwurf' && (
          <RechnungAnsicht r={detail} kunde={kunden.find((k) => k.id === detail.kundeId)} firma={stammdaten?.firma ?? ''} heute={heute} onAktion={aktion} />
        )}
      </Schublade>
      <Schublade titel="Altposten erfassen" offen={altposten} onSchliessen={() => setAltposten(false)}>
        <AltpostenFormular kunden={kunden} onSpeichern={altpostenSpeichern} onAbbrechen={() => setAltposten(false)} />
      </Schublade>
      {loeschen && detail && (
        <BestaetigenDialog titel="Entwurf löschen" bestaetigenText="Löschen" onAbbrechen={() => setLoeschen(false)}
          onBestaetigen={() => { setLoeschen(false); void aktion(async () => { await rechnungenApi.loeschen(detail.id); setOffen(null); }); }}>
          <p>Der Entwurf für {detail.kundeName} über {formatEuro(detail.bruttoCent)} wird gelöscht. Das lässt sich nicht rückgängig machen.</p>
        </BestaetigenDialog>
      )}
      {dialog && detail && (
        <FestschreibenDialog berechnung={dialog} laeuft={laeuft} onAbbrechen={() => setDialog(null)}
          onBestaetigen={() => { setLaeuft(true); void aktion(() => rechnungenApi.festschreiben(detail.id)).finally(() => { setLaeuft(false); setDialog(null); }); }} />
      )}
    </section>
  );
}
