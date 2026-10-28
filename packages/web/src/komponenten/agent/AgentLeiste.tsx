import { FEHLER_ANMELDUNG_FEHLT, MODELLE, type AgentAnhang, type Anmeldequelle, type FreigabeAntwort, type Modell, type NummeriertesEreignis, type SitzungStatus } from '@buchhaltung/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { agentApi } from '../../api/agent';
import { ApiFehler } from '../../api/client';
import { useAgentStream } from '../../api/agentStream';
import { BUCHUNGS_KEYS, useGeschaeftsjahre } from '../../api/hooks';
import { useAgent } from '../../kontext/AgentKontext';
import { useJahr } from '../../kontext/JahrKontext';
import { Icon } from '../shell/Icon';
import { AnhangChips, AnhangKnopf, useAnhangAnnahme } from './Anhaenge';
import { Eingabe } from './Eingabe';
import { begrenzeBreite, BREITE_MAX, BREITE_MIN, BREITE_STANDARD, useLeistenBreite } from './leistenBreite';
import { schnellaktionenFuer } from './schnellaktionen';
import { Unterhaltungen } from './Unterhaltungen';
import { Verlauf } from './Verlauf';
import { ausNachrichten, formatUsd, mergeVerlauf, wendeEreignisAn, type VerlaufEintrag } from './verlaufHelfer';

const QUELLEN: Record<Anmeldequelle, string> = { unbekannt: 'Anmeldung unbekannt', claude_login: 'Claude-Login', api_key: 'API-Key', auth_token: 'Auth-Token', fehlt: 'Anmeldung fehlt' };
const MODELL_NAMEN: Record<Modell, string> = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5' };
const STATUS_TEXT: Partial<Record<SitzungStatus, string>> = { denkt: 'denkt', werkzeug: 'arbeitet', wartet_auf_freigabe: 'wartet auf Freigabe', unterbrochen: 'unterbrochen', fehler: 'Fehler' };
/** Schrittweite der Pfeiltasten am Breitengriff. */
const BREITE_SCHRITT = 24;

/** Abfragen, die sich durch Aktionen des Assistenten ändern können. */
const DATEN_KEYS = [...BUCHUNGS_KEYS, 'konten', 'vorlagen', 'anlagen', 'fristen', 'stammdaten', 'einstellungen', 'agent-unterhaltungen', 'agent-unterhaltung'];

/**
 * Die Leiste bleibt auch bei geschlossener Seitenleiste eingehängt (dann `hidden`), damit Stream und
 * Zähler offener Freigaben für das Abzeichen im Header aktuell bleiben (Spec 10).
 */
export function AgentLeiste() {
  const { jahr } = useJahr();
  const { pathname } = useLocation();
  const { offen, setOffen, unterhaltungId, setUnterhaltungId, auswahl, setOffeneFreigaben } = useAgent();
  const [breite, setBreite] = useLeistenBreite();
  const [zieht, setZieht] = useState(false);
  /** Zähler statt Boolean: dragenter/dragleave feuern auch beim Wechsel zwischen Kindelementen. */
  const [ablageTiefe, setAblageTiefe] = useState(0);
  const [vorschlaegeOffen, setVorschlaegeOffen] = useState(false);
  const { data: jahre = [] } = useGeschaeftsjahre();
  const gesperrteJahre = useMemo(() => jahre.filter((j) => j.status !== 'offen').map((j) => j.jahr), [jahre]);
  const queryClient = useQueryClient();
  const [eintraege, setEintraege] = useState<VerlaufEintrag[]>([]);
  const [status, setStatus] = useState<SitzungStatus>('bereit');
  const [fehler, setFehler] = useState<string | null>(null);
  const [anmeldequelle, setAnmeldequelle] = useState<Anmeldequelle>('unbekannt');
  const [kosten, setKosten] = useState(0);
  /** Hochgeladene Dateien, die mit der nächsten Nachricht mitgehen. */
  const [neueAnhaenge, setNeueAnhaenge] = useState<AgentAnhang[]>([]);
  const [laedtAnhang, setLaedtAnhang] = useState(false);
  /** Verhindert doppeltes Senden (auch über Schnellaktionen), solange die Unterhaltung noch angelegt oder die Nachricht übertragen wird. */
  const sendet = useRef(false);
  /** Unterhaltung, zu der der lokale Zustand gehört; `undefined` = noch nichts zugeordnet. */
  const angezeigt = useRef<number | null | undefined>(undefined);
  /** Beginn der aktuellen Stream-Verbindung; ältere Ereignisse sind Wiedergabe des Server-Puffers, keine Live-Ereignisse. */
  const streamStart = useRef(Date.now());
  /** Wurde die Verbindung seit dem letzten erfolgreichen Öffnen unterbrochen? */
  const getrennt = useRef(false);

  const { data: statusServer } = useQuery({ queryKey: ['agent-status'], queryFn: agentApi.status });
  const { data: liste = [] } = useQuery({ queryKey: ['agent-unterhaltungen'], queryFn: agentApi.unterhaltungen });
  const { data: detail, error: detailFehler } = useQuery({ queryKey: ['agent-unterhaltung', unterhaltungId], queryFn: () => agentApi.hole(unterhaltungId!), enabled: unterhaltungId !== null });

  // Gemerkte Unterhaltung kennt der Server nicht mehr (gelöscht, andere Datenbank): zurück auf „Neue Unterhaltung“.
  useEffect(() => {
    if (detailFehler instanceof ApiFehler && detailFehler.status === 404) setUnterhaltungId(null);
  }, [detailFehler, setUnterhaltungId]);

  // Beim Wechsel der Unterhaltung (auch auf „Neue Unterhaltung“) darf nichts von der vorigen übrig bleiben.
  useEffect(() => {
    streamStart.current = Date.now();
    getrennt.current = false;
    if (angezeigt.current === unterhaltungId) return; // gerade erst angelegt, der lokale Zustand gehört schon dazu
    angezeigt.current = unterhaltungId;
    setEintraege([]);
    setStatus('bereit');
    setKosten(0);
    setFehler(null);
    setNeueAnhaenge([]); // Anhänge gehören zu einer Unterhaltung
    setAnmeldequelle(statusServer?.anmeldequelle ?? 'unbekannt');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unterhaltungId]);

  useEffect(() => { if (statusServer) setAnmeldequelle(statusServer.anmeldequelle); }, [statusServer]);
  useEffect(() => {
    if (!detail) return;
    // Zusammenführen statt Ersetzen: laufender Text und Live-Ergebnisse sind im Abruf (noch) nicht enthalten.
    setEintraege((alt) => mergeVerlauf(ausNachrichten(detail.nachrichten), alt));
    setStatus(detail.status as SitzungStatus);
    setKosten(detail.unterhaltung.kostenUsd);
    setAnmeldequelle((q) => (detail.unterhaltung.anmeldequelle === 'unbekannt' ? q : detail.unterhaltung.anmeldequelle));
  }, [detail]);
  useEffect(() => { setOffeneFreigaben(eintraege.filter((e) => (e.typ === 'freigabe' || e.typ === 'rueckfrage') && e.ergebnis === null).length); }, [eintraege, setOffeneFreigaben]);

  const aktualisiereDaten = useCallback(() => {
    void Promise.all(DATEN_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  }, [queryClient]);

  /**
   * Live = Zeitstempel nicht vor dem Verbindungsaufbau (Server und Browser laufen auf demselben Rechner).
   * Der Server spielt beim Abonnieren bis zu 500 alte Ereignisse ab; sie ergänzen den Verlauf (idempotent),
   * dürfen aber weder das Fehlerbanner setzen noch die Datenabfragen neu laden. Ohne lesbaren Zeitstempel gilt ein Ereignis als live.
   */
  const istLive = (e: NummeriertesEreignis): boolean => {
    const t = Date.parse(e.zeitpunkt);
    return Number.isNaN(t) || t >= streamStart.current;
  };

  const beiEreignis = useCallback((e: NummeriertesEreignis) => {
    setEintraege((alt) => wendeEreignisAn(alt, e));
    const live = istLive(e);
    if (e.art === 'status') setStatus(e.status);
    if (e.art === 'init') setAnmeldequelle(e.anmeldequelle);
    // Abgelehnte Anmeldung: Banner mit Anleitung; ein späteres init setzt die Quelle wieder.
    if (e.art === 'fehler' && e.code === FEHLER_ANMELDUNG_FEHLT) setAnmeldequelle('fehlt');
    if (e.art === 'fehler' && live) setFehler(e.text);
    if (e.art === 'runde_ende') {
      // kostenGesamtUsd = Kosten der Unterhaltung (vom Server berechnet); kostenUsd ist nur die Runde.
      setKosten((k) => Math.max(k, e.kostenGesamtUsd));
      if (live) aktualisiereDaten();
    }
  }, [aktualisiereDaten]);

  // Nach einem Verbindungsabriss (Serverneustart, Netz, Lücke über den Puffer hinaus) alles vom Server neu holen.
  const beiVerbindung = useCallback((offenVerbunden: boolean) => {
    if (!offenVerbunden) { getrennt.current = true; return; }
    if (!getrennt.current) return;
    getrennt.current = false;
    aktualisiereDaten();
  }, [aktualisiereDaten]);
  useAgentStream(unterhaltungId, beiEreignis, beiVerbindung);

  const sichereUnterhaltung = async (): Promise<number> => {
    if (unterhaltungId !== null) return unterhaltungId;
    const u = await agentApi.anlegen();
    angezeigt.current = u.id; // lokaler Zustand (inkl. gleich folgender Nutzernachricht) gehört zur neuen Unterhaltung
    setUnterhaltungId(u.id);
    await queryClient.invalidateQueries({ queryKey: ['agent-unterhaltungen'] });
    return u.id;
  };

  const hochladen = async (datei: File) => {
    setLaedtAnhang(true);
    try {
      const id = await sichereUnterhaltung();
      const a = await agentApi.anhangHochladen(id, datei);
      // Wurde währenddessen die Unterhaltung gewechselt, gehört der Anhang nicht mehr in die Auswahl.
      if (angezeigt.current === id) setNeueAnhaenge((l) => [...l, a]);
    } finally {
      setLaedtAnhang(false);
    }
  };

  /** Liefert `false`, wenn das Senden scheiterte (Eingabe behält dann den Text). */
  const senden = async (text: string): Promise<boolean> => {
    if (sendet.current) return false;
    sendet.current = true;
    try {
      return await sendeNachricht(text);
    } finally {
      sendet.current = false;
    }
  };

  const sendeNachricht = async (text: string): Promise<boolean> => {
    setFehler(null);
    let id: number;
    try {
      id = await sichereUnterhaltung();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Unterhaltung konnte nicht angelegt werden');
      return false;
    }
    const anhangIds = neueAnhaenge.map((a) => a.id);
    const eintrag: VerlaufEintrag = { typ: 'nutzer', text, anhangIds };
    const vorher = status;
    setEintraege((alt) => [...alt, eintrag]);
    // Eine offene Freigabe hält die Runde an; die Nachricht wartet beim Server, der Status bleibt.
    setStatus((s) => (s === 'wartet_auf_freigabe' ? s : 'denkt'));
    try {
      await agentApi.senden(id, text, anhangIds, { jahr, seite: pathname, ...(auswahl ? { auswahl } : {}) });
      setNeueAnhaenge((l) => l.filter((a) => !anhangIds.includes(a.id))); // erst nach Erfolg; zwischenzeitlich Hochgeladenes bleibt
      return true;
    } catch (e) {
      setEintraege((alt) => alt.filter((x) => x !== eintrag));
      setStatus(vorher);
      setFehler(e instanceof Error ? e.message : 'Senden fehlgeschlagen');
      void queryClient.invalidateQueries({ queryKey: ['agent-unterhaltung', id] }); // Status vom Server bestätigen lassen
      return false;
    }
  };

  const antwort = async (anfrageId: string, a: FreigabeAntwort) => {
    if (unterhaltungId === null) return;
    try {
      await agentApi.freigeben(unterhaltungId, anfrageId, a);
    } catch (e) {
      if (e instanceof ApiFehler && e.code === 'FREIGABE_VERFALLEN') {
        // Die Anfrage gibt es serverseitig nicht mehr (z. B. nach einem Neustart): Karte als verfallen markieren statt Banner.
        const verfallen: NummeriertesEreignis = { art: 'freigabe_erledigt', anfrageId, ergebnis: 'verfallen', nr: 0, unterhaltungId, zeitpunkt: new Date().toISOString() };
        setEintraege((alt) => wendeEreignisAn(alt, verfallen));
        return;
      }
      setFehler(e instanceof Error ? e.message : 'Freigabe fehlgeschlagen');
    }
  };

  const budgetErhoehen = async () => {
    if (!aktiv) return;
    try {
      await agentApi.aendern(aktiv.id, { budgetUsd: aktiv.budgetUsd + 5 });
      setFehler(null);
      await queryClient.invalidateQueries({ queryKey: ['agent-unterhaltung', aktiv.id] });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Budget konnte nicht erhöht werden');
    }
  };

  const laeuft = status === 'denkt' || status === 'werkzeug' || status === 'wartet_auf_freigabe';
  const aktiv = detail?.unterhaltung ?? null;
  const { annehmen, fehler: anhangFehler } = useAnhangAnnahme(hochladen, laedtAnhang);
  const anhangName = useCallback((id: number) => [...(detail?.anhaenge ?? []), ...neueAnhaenge].find((a) => a.id === id)?.dateiname, [detail, neueAnhaenge]);
  const vorschlaege = schnellaktionenFuer(pathname);

  /** Tatsächlich gezeigte Breite: CSS begrenzt die gespeicherte Breite auf die Fensterbreite. */
  const sichtbareBreite = begrenzeBreite(breite, window.innerWidth);
  /** Breite per Ziehen am linken Rand: nach links wird die Leiste breiter. */
  const ziehenStart = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = e.clientX;
    const startBreite = sichtbareBreite;
    setZieht(true);
    const bewegen = (ev: globalThis.PointerEvent) => setBreite(startBreite + start - ev.clientX);
    const ende = () => {
      setZieht(false);
      window.removeEventListener('pointermove', bewegen);
      window.removeEventListener('pointerup', ende);
    };
    window.addEventListener('pointermove', bewegen);
    window.addEventListener('pointerup', ende);
  };
  const griffTaste = (e: KeyboardEvent<HTMLDivElement>) => {
    const neu = { ArrowLeft: sichtbareBreite + BREITE_SCHRITT, ArrowRight: sichtbareBreite - BREITE_SCHRITT, Home: BREITE_MIN, End: BREITE_MAX }[e.key];
    if (neu === undefined) return;
    e.preventDefault();
    setBreite(neu);
  };
  const istDateiZug = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const ablage = {
    onDragEnter: (e: DragEvent) => { if (istDateiZug(e)) { e.preventDefault(); setAblageTiefe((t) => t + 1); } },
    onDragOver: (e: DragEvent) => { if (istDateiZug(e)) e.preventDefault(); },
    onDragLeave: (e: DragEvent) => { if (istDateiZug(e)) setAblageTiefe((t) => Math.max(0, t - 1)); },
    onDrop: (e: DragEvent) => { e.preventDefault(); setAblageTiefe(0); void annehmen(e.dataTransfer.files); },
  };

  const vorschlagKnoepfe = (
    <div className="agent-vorschlaege">
      {vorschlaege.map((t) => <button key={t} type="button" className="agent-vorschlag" disabled={laeuft} onClick={() => { setVorschlaegeOffen(false); void senden(t); }}>{t}</button>)}
    </div>
  );

  return (
    <aside className={`agent-leiste${zieht ? ' zieht' : ''}`} aria-label="Assistent" hidden={!offen} style={{ '--agent-breite': `${breite}px` } as CSSProperties} {...ablage}>
      <div
        className="agent-griff" role="separator" aria-orientation="vertical" aria-label="Breite des Assistenten" tabIndex={0}
        aria-valuemin={BREITE_MIN} aria-valuemax={begrenzeBreite(BREITE_MAX, window.innerWidth)} aria-valuenow={sichtbareBreite} title="Ziehen ändert die Breite, Doppelklick setzt sie zurück"
        onPointerDown={ziehenStart} onDoubleClick={() => setBreite(BREITE_STANDARD)} onKeyDown={griffTaste}
      />
      <header className="agent-kopf">
        <Unterhaltungen
          liste={liste}
          aktiv={aktiv}
          onWaehlen={(id) => setUnterhaltungId(id)}
          onNeu={() => setUnterhaltungId(null)}
          onUmbenennen={async (id, titel) => { await agentApi.aendern(id, { titel }); await queryClient.invalidateQueries({ queryKey: ['agent-unterhaltungen'] }); }}
          onLoeschen={async (id) => { await agentApi.loeschen(id); setUnterhaltungId(null); await queryClient.invalidateQueries({ queryKey: ['agent-unterhaltungen'] }); }}
          onSchliessen={() => setOffen(false)}
        />
        <div className="agent-meta">
          <select className="agent-modell" aria-label="Modell" value={aktiv?.modell ?? MODELLE[0]} disabled={!aktiv} onChange={async (e) => { if (aktiv) { await agentApi.aendern(aktiv.id, { modell: e.target.value as Modell }); await queryClient.invalidateQueries({ queryKey: ['agent-unterhaltung', aktiv.id] }); } }}>
            {MODELLE.map((m) => <option key={m} value={m}>{MODELL_NAMEN[m]}</option>)}
          </select>
          <span className={`chip badge${anmeldequelle === 'fehlt' ? ' chip-fehler' : ''}`} title="Anmeldequelle des Claude Agent SDK">{QUELLEN[anmeldequelle]}</span>
          <span className="agent-kosten" title="Geschätzte Kosten dieser Unterhaltung">{formatUsd(kosten)}</span>
          {STATUS_TEXT[status] && <span className={`chip agent-status status-${status}`}>{laeuft && <span className="punkt" />}{STATUS_TEXT[status]}</span>}
        </div>
      </header>
      {anmeldequelle === 'fehlt' && <p className="sperr-banner">Keine Anmeldung gefunden. Im Terminal <code>claude auth login</code> ausführen oder <code>ANTHROPIC_API_KEY</code> setzen und den Server neu starten.</p>}
      {fehler && <p className="agent-fehler banner" role="alert"><Icon name="fehler" groesse={16} /><span>{fehler}</span><button type="button" className="icon klein" aria-label="Meldung schließen" onClick={() => setFehler(null)}><Icon name="schliessen" groesse={14} /></button></p>}
      <Verlauf
        eintraege={eintraege}
        onAntwort={antwort}
        onBudgetErhoehen={budgetErhoehen}
        denkt={status === 'denkt' || status === 'werkzeug'}
        gesperrteJahre={gesperrteJahre}
        anhangName={anhangName}
        leer={(
          <div className="agent-leer">
            <span className="agent-leer-icon"><Icon name="assistent" groesse={22} /></span>
            <h2>Wie kann ich helfen?</h2>
            <p>Frag nach deinen Zahlen oder gib einen Auftrag, etwa „Buche die Adobe-Rechnung vom 12.3. über 59,99 € mit Reverse Charge“. Jede Änderung legt der Assistent dir vorher zur Freigabe vor.</p>
            {vorschlagKnoepfe}
            <p className="agent-leer-hinweis"><Icon name="bueroklammer" groesse={14} /> Belege (PDF, PNG, JPEG) einfach in dieses Fenster ziehen.</p>
          </div>
        )}
      />
      {eintraege.length > 0 && vorschlaegeOffen && vorschlagKnoepfe}
      <Eingabe
        laeuft={laeuft}
        onSenden={senden}
        onStopp={() => { if (unterhaltungId !== null) void agentApi.unterbrechen(unterhaltungId); }}
        oben={<AnhangChips anhaenge={neueAnhaenge} entfernen={(id) => setNeueAnhaenge((l) => l.filter((a) => a.id !== id))} laedt={laedtAnhang} fehler={anhangFehler} />}
        werkzeuge={(
          <>
            <AnhangKnopf onDateien={(d) => void annehmen(d)} laedt={laedtAnhang} />
            {eintraege.length > 0 && (
              <button type="button" className="icon" aria-label="Vorschläge" aria-expanded={vorschlaegeOffen} title="Vorschläge für diese Seite" onClick={() => setVorschlaegeOffen((o) => !o)}><Icon name="assistent" /></button>
            )}
          </>
        )}
      />
      {ablageTiefe > 0 && <div className="agent-ablage" aria-hidden="true"><Icon name="hochladen" groesse={28} /><strong>Beleg hier ablegen</strong><span>PDF, PNG oder JPEG</span></div>}
    </aside>
  );
}
