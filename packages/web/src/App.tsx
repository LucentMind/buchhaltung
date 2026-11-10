import { STANDARD_TITEL, anzeigeFirma } from '@buchhaltung/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useStammdaten } from './api/hooks';
import { AgentKnopf } from './komponenten/agent/AgentKnopf';
import { AgentLeiste } from './komponenten/agent/AgentLeiste';
import { VORBELEGUNG_PARAMETER, vorbelegungAusUrl, type BuchungVorbelegung } from './komponenten/buchungHelfer';
import { NeueBuchung } from './komponenten/NeueBuchung';
import { Kopfleiste } from './komponenten/shell/Kopfleiste';
import { useNavZaehler } from './komponenten/shell/navZaehler';
import { Seitenleiste } from './komponenten/shell/Seitenleiste';
import { StammdatenHinweis } from './komponenten/shell/StammdatenHinweis';
import { Suche } from './komponenten/shell/Suche';
import { ErfassungKontext, type ErfassungStart } from './kontext/ErfassungKontext';
import { Abschluss } from './seiten/Abschluss';
import { Anlagen } from './seiten/Anlagen';
import { Auswertungen } from './seiten/Auswertungen';
import { Projekte } from './seiten/Projekte';
import { BankImport } from './seiten/BankImport';
import { Belegeingang } from './seiten/Belegeingang';
import { Buchen } from './seiten/Buchen';
import { Dashboard } from './seiten/Dashboard';
import { Einstellungen } from './seiten/Einstellungen';
import { Elster } from './seiten/Elster';
import { Exporte } from './seiten/Exporte';
import { Konten } from './seiten/Konten';
import { KundenArtikel } from './seiten/KundenArtikel';
import { OffenePosten } from './seiten/OffenePosten';
import { Protokoll } from './seiten/Protokoll';
import { Rechnungen } from './seiten/Rechnungen';
import { Voranmeldung } from './seiten/Voranmeldung';

export function App() {
  const [menueOffen, setMenueOffen] = useState(false);
  const zaehler = useNavZaehler();
  const { data: stammdaten } = useStammdaten();
  const firma = anzeigeFirma(stammdaten?.firma);
  const stammdatenFehlen = stammdaten !== undefined && stammdaten.firma.trim() === '';
  useEffect(() => {
    document.title = firma === STANDARD_TITEL ? STANDARD_TITEL : `${firma} · Buchhaltung`;
  }, [firma]);
  const ort = useLocation();
  const navigate = useNavigate();
  const [neueBuchung, setNeueBuchung] = useState(false);
  const [vorbelegung, setVorbelegung] = useState<BuchungVorbelegung | null>(null);
  const [zusatz, setZusatz] = useState<Pick<ErfassungStart, 'titel' | 'nachBuchen'> | null>(null);
  /** Öffnet die Erfassung; ohne Start leer wie über „+ Buchung“. */
  const oeffneErfassung = useCallback((start?: ErfassungStart) => {
    setVorbelegung(start?.vorbelegung ?? null);
    setZusatz(start ? { titel: start.titel, nachBuchen: start.nachBuchen } : null);
    setNeueBuchung(true);
  }, []);
  const leiste = useRef<HTMLElement>(null);
  const menueKnopf = useRef<HTMLButtonElement>(null);
  const kopf = useRef<HTMLDivElement>(null);
  const rahmen = useRef<HTMLDivElement>(null);
  useEffect(() => setMenueOffen(false), [ort.pathname]);
  // Offenes Mobilmenü: Fokus auf den ersten Link; Escape schließt und gibt den Fokus an den Menüknopf zurück.
  useEffect(() => {
    if (!menueOffen) return;
    leiste.current?.querySelector<HTMLElement>('a[href]')?.focus();
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenueOffen(false);
      menueKnopf.current?.focus();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [menueOffen]);

  // ?neu=1 (Lesezeichen, Verweise) öffnet die Erfassung auf der aktuellen Seite, optional vorbelegt; die Parameter werden danach entfernt.
  useEffect(() => {
    const p = new URLSearchParams(ort.search);
    if (p.get('neu') !== '1') return;
    setVorbelegung(vorbelegungAusUrl(p));
    setZusatz(null);
    setNeueBuchung(true);
    p.delete('neu');
    for (const k of VORBELEGUNG_PARAMETER) p.delete(k);
    const rest = p.toString();
    navigate({ pathname: ort.pathname, search: rest ? `?${rest}` : '' }, { replace: true });
  }, [ort.pathname, ort.search, navigate]);

  // Taste N öffnet die Erfassung, solange nicht in ein Feld getippt wird und kein Dialog offen ist.
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'n' && e.key !== 'N') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const ziel = e.target instanceof HTMLElement ? e.target : null;
      if (ziel?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      oeffneErfassung();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [oeffneErfassung]);

  // Die Assistent-Leiste hängt unter der Kopfleiste; deren Höhe (wächst schmal auf zwei Zeilen) steht als --kopf-hoehe bereit.
  useEffect(() => {
    const k = kopf.current;
    if (!k || typeof ResizeObserver === 'undefined') return;
    const beobachter = new ResizeObserver(() => rahmen.current?.style.setProperty('--kopf-hoehe', `${k.offsetHeight}px`));
    beobachter.observe(k);
    return () => beobachter.disconnect();
  }, []);

  return (
    <ErfassungKontext.Provider value={oeffneErfassung}>
      <div ref={rahmen} className={menueOffen ? 'app menue-offen' : 'app'}>
        <a className="sprungmarke" href="#inhalt">Zum Inhalt springen</a>
        <aside id="app-leiste" ref={leiste} className="app-leiste">
          <Seitenleiste firma={firma} zaehler={zaehler} />
        </aside>
        {menueOffen && <div className="app-abdeckung" aria-hidden="true" onClick={() => setMenueOffen(false)} />}
        <div className="app-haupt">
          <div ref={kopf} className="app-kopf">
            <Kopfleiste onMenue={() => setMenueOffen(true)} onBuchung={() => oeffneErfassung()} menueOffen={menueOffen} menueRef={menueKnopf} suche={<Suche />} rechts={<AgentKnopf />} />
          </div>
          <div className="app-koerper">
            <div className="app-rumpf">
              <main id="inhalt" className="app-inhalt">
                {stammdatenFehlen && <StammdatenHinweis />}
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/buchen" element={<Buchen />} />
                  <Route path="/rechnungen" element={<Rechnungen />} />
                  <Route path="/offene-posten" element={<OffenePosten />} />
                  <Route path="/kunden-artikel" element={<KundenArtikel />} />
                  <Route path="/belegeingang" element={<Belegeingang />} />
                  <Route path="/bank-import" element={<BankImport />} />
                  <Route path="/voranmeldung" element={<Voranmeldung />} />
                  <Route path="/konten" element={<Konten />} />
                  <Route path="/anlagen" element={<Anlagen />} />
                  <Route path="/auswertungen" element={<Auswertungen />} />
                  <Route path="/projekte" element={<Projekte />} />
                  <Route path="/abschluss" element={<Abschluss />} />
                  <Route path="/exporte" element={<Exporte />} />
                  <Route path="/elster" element={<Elster />} />
                  <Route path="/protokoll" element={<Protokoll />} />
                  <Route path="/einstellungen" element={<Einstellungen />} />
                </Routes>
              </main>
            </div>
            {/* Bleibt auch geschlossen eingehängt (hidden), damit das Abzeichen offener Freigaben live bleibt. */}
            <AgentLeiste />
          </div>
        </div>
        <NeueBuchung offen={neueBuchung} onSchliessen={() => { setNeueBuchung(false); setZusatz(null); }} vorbelegung={vorbelegung} titel={zusatz?.titel} nachBuchen={zusatz?.nachBuchen} />
      </div>
    </ErfassungKontext.Provider>
  );
}
