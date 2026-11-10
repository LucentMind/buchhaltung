import type { Buchung, BuchungEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiFehler, api, apiUpload } from '../api/client';
import { BUCHUNGS_KEYS, useBuchungen, useGeschaeftsjahre, useKonten } from '../api/hooks';
import { projekteApi, useProjekte } from '../api/projekte';
import { useRechnungsbezug } from '../api/rechnungen';
import { HERKUNFT_NAMEN, MONATE_LANG } from '../komponenten/anzeige';
import { BelegListe } from '../komponenten/BelegListe';
import { BuchungsMaske } from '../komponenten/BuchungsMaske';
import { ExportKnoepfe } from '../komponenten/ExportKnoepfe';
import { fehltBeleg, filtereJournal, kontenImJournal, LEERER_FILTER, projektFilterAusUrl, type JournalFilter } from '../komponenten/journalFilter';
import { guvKontoMenge, sammelBestaetigung } from '../komponenten/projekte/projektHelfer';
import { SammelZuordnung } from '../komponenten/projekte/SammelZuordnung';
import { JournalTabelle } from '../komponenten/JournalTabelle';
import { useAgent } from '../kontext/AgentKontext';
import { Icon } from '../komponenten/shell/Icon';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';
import { StatusText } from '../komponenten/ui/Chip';

export function Buchen() {
  const { jahr } = useJahr();
  const [params] = useSearchParams();
  const markiertId = params.get('beleg') ? Number(params.get('beleg')) : null;
  const { data: konten = [] } = useKonten(true);
  const { data: projekte = [] } = useProjekte();
  const { data: alleKonten = [] } = useKonten(false);
  const guvKonten = useMemo(() => guvKontoMenge(alleKonten), [alleKonten]);
  const { data: buchungen = [], isLoading } = useBuchungen(jahr);
  const { data: jahre = [] } = useGeschaeftsjahre();
  const { data: rechnungsbezug = [] } = useRechnungsbezug(jahr);
  const [bearbeitetId, setBearbeitetId] = useState<number | null>(null);
  const [filter, setFilter] = useState<JournalFilter>(() => ({ ...LEERER_FILTER, ohneBeleg: params.get('ohneBeleg') === '1', projekt: projektFilterAusUrl(params.get('projekt')) }));
  const [neuesteZuerst, setNeuesteZuerst] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const { setAuswahl } = useAgent();
  // Der Assistent erfährt, welche Buchung gerade im Blick ist (in Bearbeitung oder per Verweis markiert).
  useEffect(() => {
    const id = bearbeitetId ?? markiertId;
    setAuswahl(id ? { buchungId: id } : null);
    return () => setAuswahl(null);
  }, [bearbeitetId, markiertId, setAuswahl]);
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const status = jahre.find((j) => j.jahr === jahr)?.status ?? 'offen';
  const gesperrt = status !== 'offen';

  // Beim Jahreswechsel eine offene Bearbeitung verwerfen.
  const letztesJahr = useRef(jahr);
  useEffect(() => {
    if (letztesJahr.current === jahr) return;
    letztesJahr.current = jahr;
    setBearbeitetId(null);
  }, [jahr]);

  const gefiltert = filtereJournal(buchungen, filter);
  const aktualisieren = () => Promise.all(BUCHUNGS_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const speichern = async (id: number, eingabe: BuchungEingabe) => {
    const ergebnis = await mitSperrpruefung(() => api<Buchung>(`/buchungen/${id}`, { method: 'PUT', json: eingabe }));
    setBearbeitetId(null);
    await aktualisieren();
    return ergebnis;
  };

  const belegAnhaengen = async (buchungId: number, datei: File) => {
    const formular = new FormData();
    formular.append('datei', datei);
    await apiUpload(`/buchungen/${buchungId}/belege`, formular);
    await aktualisieren();
  };

  const belegEntfernen = async (buchungId: number, sha256: string) => {
    await mitSperrpruefung(() => api(`/buchungen/${buchungId}/belege/${sha256}`, { method: 'DELETE' }));
    await aktualisieren();
  };

  const meldeFehler = (e: unknown) => {
    if (e instanceof ApiFehler && (e.code === 'JAHR_GESPERRT' || e.code === 'DIALOG_OFFEN')) return;
    setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
  };

  const bearbeiten = (b: Buchung) => setBearbeitetId(b.id);

  const storno = async (b: Buchung) => {
    if (!window.confirm(`Buchung ${b.belegnummer} „${b.text}“ stornieren?`)) return;
    setFehler(null);
    try {
      await mitSperrpruefung(() => api(`/buchungen/${b.id}/storno`, { method: 'POST', json: {} }));
      if (bearbeitetId === b.id) setBearbeitetId(null);
      await aktualisieren();
    } catch (e) {
      meldeFehler(e);
    }
  };

  const loeschen = async (b: Buchung) => {
    if (!window.confirm(`Buchung ${b.belegnummer} „${b.text}“ endgültig löschen? Für abgeschlossene Vorgänge ist Storno der bessere Weg.`)) return;
    setFehler(null);
    try {
      await mitSperrpruefung(() => api(`/buchungen/${b.id}`, { method: 'DELETE' }));
      if (bearbeitetId === b.id) setBearbeitetId(null);
      await aktualisieren();
    } catch (e) {
      meldeFehler(e);
    }
  };

  const projektSetzen = async (b: Buchung, projektId: number | null) => {
    try {
      await projekteApi.umhaengen(b.id, projektId);
      await aktualisieren();
    } catch (e) {
      meldeFehler(e);
    }
  };
  const sammelZuordnen = async (projektId: number | null) => {
    const e = await projekteApi.sammel({ buchungIds: gefiltert.map((b) => b.id), projektId });
    await aktualisieren();
    return e;
  };

  const ohneBeleg = buchungen.filter((b) => fehltBeleg(b, buchungen)).length;
  const bebuchteKonten = kontenImJournal(buchungen);

  return (
    <section>
      <Seitenkopf bereich="Laufend" titel={`Journal ${jahr}`}><ExportKnoepfe art="journal" jahr={jahr} /></Seitenkopf>
      {gesperrt && (
        <div className="sperr-banner">
          <Icon name="schloss" /> GJ {jahr} ist {status === 'abgeschlossen' ? 'abgeschlossen' : 'nach Abschluss geändert'}. Änderungen öffnen einen Warn-Dialog und werden protokolliert.
        </div>
      )}
      <div className="filterleiste">
        <input type="search" aria-label="Im Journal filtern" placeholder="Im Journal filtern" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />
        <select aria-label="Monat" value={filter.monat ?? ''} onChange={(e) => setFilter({ ...filter, monat: e.target.value ? Number(e.target.value) : null })}>
          <option value="">alle Monate</option>
          {MONATE_LANG.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select aria-label="Konto" value={filter.konto ?? ''} onChange={(e) => setFilter({ ...filter, konto: e.target.value || null })}>
          <option value="">alle Konten</option>
          {bebuchteKonten.map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
        </select>
        <select aria-label="Herkunft" value={filter.herkunft ?? ''} onChange={(e) => setFilter({ ...filter, herkunft: (e.target.value || null) as JournalFilter['herkunft'] })}>
          <option value="">jede Herkunft</option>
          {Object.entries(HERKUNFT_NAMEN).map(([wert, name]) => <option key={wert} value={wert}>{name}</option>)}
        </select>
        {projekte.length > 0 && (
          <select aria-label="Projekt" value={filter.projekt ?? ''} onChange={(e) => setFilter({ ...filter, projekt: projektFilterAusUrl(e.target.value || null) })}>
            <option value="">alle Projekte</option>
            <option value="allgemein">allgemein</option>
            <option value="umsatz_ohne">ohne Projekt, mit Umsatz</option>
            {projekte.map((p) => <option key={p.id} value={p.id}>{p.kuerzel} · {p.name}</option>)}
          </select>
        )}
        {projekte.length > 0 && <SammelZuordnung anzahl={gefiltert.length} projekte={projekte} onZuordnen={sammelZuordnen} bestaetigung={(ziel) => sammelBestaetigung(gefiltert, filter.projekt, ziel, projekte)} />}
        {(ohneBeleg > 0 || filter.ohneBeleg) && (
          <button type="button" className="filter-chip warnung-chip" aria-pressed={filter.ohneBeleg} onClick={() => setFilter({ ...filter, ohneBeleg: !filter.ohneBeleg })}>ohne Beleg · {ohneBeleg}</button>
        )}
        <button type="button" className="text" onClick={() => setNeuesteZuerst(!neuesteZuerst)}>{neuesteZuerst ? 'neueste zuerst' : 'älteste zuerst'}</button>
        <span className="leise">{gefiltert.length === buchungen.length ? `${buchungen.length} Buchungen` : `${gefiltert.length} von ${buchungen.length} Buchungen`}</span>
      </div>
      {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
      {isLoading ? <p>Lade …</p> : (
        <JournalTabelle
          buchungen={gefiltert} alle={buchungen} gesperrt={gesperrt} markiertId={markiertId} neuesteZuerst={neuesteZuerst}
          onBearbeiten={bearbeiten} onStorno={storno} onLoeschen={loeschen} bearbeitetId={bearbeitetId} rechnungsbezug={rechnungsbezug}
          projekte={projekte} guvKonten={guvKonten} onProjekt={(b, p) => void projektSetzen(b, p)}
          renderBearbeitung={(b) => (
            <BuchungsMaske key={b.id} konten={konten} jahr={jahr} vorlage={b} projekte={projekte} onSpeichern={(e) => speichern(b.id, e)} onAbbrechen={() => setBearbeitetId(null)} />
          )}
          renderBelege={(b) => <BelegListe belege={b.belege ?? []} onAnhaengen={(d) => belegAnhaengen(b.id, d)} onEntfernen={(s) => belegEntfernen(b.id, s)} />}
        />
      )}
    </section>
  );
}
