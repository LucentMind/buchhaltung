import { ArtikelEingabeSchema, EINHEITEN, feldFehler, formatEuro, KundeEingabeSchema, type Artikel, type ArtikelEingabe, type Kunde, type KundeEingabe, type Projekt } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react';
import { useProjekte } from '../api/projekte';
import { ProjektOptionen, projektWert } from '../komponenten/projekte/ProjektWahl';
import { RECHNUNGS_KEYS, rechnungenApi, useArtikel, useKunden } from '../api/rechnungen';
import { preisAnzeige, preisLesen } from '../komponenten/rechnung/rechnungHelfer';
import { ZahlFeld } from '../komponenten/rechnung/ZahlFeld';
import { Chip } from '../komponenten/ui/Chip';
import { Feld, useFeldPruefung, type FeldPruefung } from '../komponenten/ui/Feld';
import { Reiter } from '../komponenten/ui/Reiter';
import { Schublade } from '../komponenten/ui/Schublade';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';

type KundeBearbeitung = KundeEingabe & { id?: number };
type ArtikelBearbeitung = ArtikelEingabe & { id?: number };

const LEER_KUNDE: KundeEingabe = { typ: 'unternehmen', name: '', format: 'zugferd' };
const LEER_ARTIKEL: ArtikelEingabe = { name: '', einheit: 'C62', preisCent: 0, preisBrutto: false, steuersatz: 19, erloeskonto: '8400' };
const TYP_TEXT: Record<Kunde['typ'], string> = { unternehmen: 'Unternehmen', privat: 'Privatperson' };
const FORMAT_TEXT: Record<Kunde['format'], string> = { zugferd: 'ZUGFeRD', xrechnung: 'XRechnung', pdf: 'PDF' };

function TextFeld({ p, name, label, wert, setze }: { p: FeldPruefung; name: string; label: string; wert: string | undefined; setze: (v: string) => void }) {
  return <Feld pruefung={p} name={name} label={label}><input {...p.eingabe(name)} value={wert ?? ''} onChange={(e) => setze(e.target.value)} /></Feld>;
}

/** Ein eigenes Bauteil je Maske, damit Hinweise mit dem Schließen der Schublade verschwinden. */
function KundeMaske({ kunde, setKunde, projekte, meldung, onSpeichern, onAbbrechen }: { kunde: KundeBearbeitung; setKunde: (k: KundeBearbeitung) => void; projekte: Projekt[]; meldung: ReactNode; onSpeichern: () => void; onAbbrechen: () => void }) {
  const p = useFeldPruefung(feldFehler(KundeEingabeSchema, kunde));
  const absenden = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); if (p.freigeben(e.currentTarget)) onSpeichern(); };
  const feld = (name: keyof KundeEingabe & string, label: string) => <TextFeld p={p} name={name} label={label} wert={kunde[name] as string | undefined} setze={(v) => setKunde({ ...kunde, [name]: v })} />;
  return (
    <form className="maske einspaltig" noValidate onSubmit={absenden}>
      {meldung}
      {feld('nummer', 'Kundennummer (leer = vergeben)')}
      <label>Art<select value={kunde.typ} onChange={(e) => setKunde({ ...kunde, typ: e.target.value as Kunde['typ'] })}><option value="unternehmen">Unternehmen</option><option value="privat">Privatperson</option></select></label>
      {feld('name', 'Name')}
      {feld('zusatz', 'Zusatz')}
      {feld('strasse', 'Straße')}
      {feld('hausnummer', 'Hausnummer')}
      {feld('plz', 'PLZ')}
      {feld('ort', 'Ort')}
      {feld('email', 'E-Mail')}
      {/* Bleibt bei Privatpersonen sichtbar, solange der Wert ungültig ist, sonst ließe er sich nicht korrigieren. */}
      {(kunde.typ === 'unternehmen' || p.fehler.ustId) && feld('ustId', 'USt-IdNr.')}
      {kunde.typ === 'unternehmen' && (
        <label>Format
          <select value={kunde.format ?? 'zugferd'} onChange={(e) => setKunde({ ...kunde, format: e.target.value as Kunde['format'] })}>
            <option value="zugferd">ZUGFeRD (PDF mit XML)</option><option value="xrechnung">XRechnung (XML)</option><option value="pdf">PDF</option>
          </select>
        </label>
      )}
      {projekte.length > 0 && (
        <label>Standardprojekt
          <select value={kunde.standardProjektId ?? ''} onChange={(e) => setKunde({ ...kunde, standardProjektId: projektWert(e.target.value) })}>
            <ProjektOptionen projekte={projekte} aktuell={kunde.standardProjektId ?? null} />
          </select>
        </label>
      )}
      {kunde.typ === 'unternehmen' && kunde.format === 'xrechnung' && feld('kaeuferreferenz', 'Käuferreferenz / Leitweg-ID')}
      <label className="schalter"><input type="checkbox" checked={kunde.aktiv ?? true} onChange={(e) => setKunde({ ...kunde, aktiv: e.target.checked })} />aktiv</label>
      <div className="aktionen">
        <button type="submit">Speichern</button>
        <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>
      </div>
    </form>
  );
}

function ArtikelMaske({ artikel, setArtikel, meldung, onSpeichern, onAbbrechen }: { artikel: ArtikelBearbeitung; setArtikel: Dispatch<SetStateAction<ArtikelBearbeitung | null>>; meldung: ReactNode; onSpeichern: () => void; onAbbrechen: () => void }) {
  const p = useFeldPruefung(feldFehler(ArtikelEingabeSchema, artikel));
  const absenden = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); if (p.freigeben(e.currentTarget)) onSpeichern(); };
  return (
    <form className="maske einspaltig" noValidate onSubmit={absenden}>
      {meldung}
      <TextFeld p={p} name="name" label="Name" wert={artikel.name} setze={(v) => setArtikel({ ...artikel, name: v })} />
      <label>Einheit
        <select value={artikel.einheit} onChange={(e) => setArtikel({ ...artikel, einheit: e.target.value as Artikel['einheit'] })}>
          {EINHEITEN.map((x) => <option key={x.code} value={x.code}>{x.name || '–'}</option>)}
        </select>
      </label>
      <Feld pruefung={p} name="preisCent" label="Preis"><ZahlFeld eingabe={p.eingabe('preisCent')} label="Preis" wert={artikel.preisCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setArtikel((a) => (a ? { ...a, preisCent: n } : a))} /></Feld>
      <label className="schalter"><input type="checkbox" checked={artikel.preisBrutto ?? false} onChange={(e) => setArtikel({ ...artikel, preisBrutto: e.target.checked })} />Bruttopreis</label>
      <Feld pruefung={p} name="steuersatz" label="Steuersatz">
        <select {...p.eingabe('steuersatz')} value={artikel.steuersatz} onChange={(e) => setArtikel({ ...artikel, steuersatz: Number(e.target.value) as Artikel['steuersatz'] })}>
          <option value={19}>19 %</option><option value={7}>7 %</option><option value={0}>0 %</option>
        </select>
      </Feld>
      {artikel.steuersatz === 0 && <TextFeld p={p} name="befreiungsgrund" label="Befreiungsgrund" wert={artikel.befreiungsgrund} setze={(v) => setArtikel({ ...artikel, befreiungsgrund: v })} />}
      <TextFeld p={p} name="erloeskonto" label="Erlöskonto" wert={artikel.erloeskonto} setze={(v) => setArtikel({ ...artikel, erloeskonto: v })} />
      <label className="schalter"><input type="checkbox" checked={artikel.aktiv ?? true} onChange={(e) => setArtikel({ ...artikel, aktiv: e.target.checked })} />aktiv</label>
      <div className="aktionen">
        <button type="submit">Speichern</button>
        <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>
      </div>
    </form>
  );
}

export function KundenArtikel() {
  const [reiter, setReiter] = useState<'kunden' | 'artikel'>('kunden');
  const [kunde, setKunde] = useState<KundeBearbeitung | null>(null);
  const [artikel, setArtikel] = useState<ArtikelBearbeitung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const { data: kunden = [] } = useKunden();
  const { data: projekte = [] } = useProjekte();
  const { data: artikelListe = [] } = useArtikel();
  const queryClient = useQueryClient();
  const schliessen = () => { setKunde(null); setArtikel(null); setFehler(null); };
  const speichern = async (f: () => Promise<unknown>) => {
    setFehler(null);
    try {
      await f();
      schliessen();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen');
    }
    await Promise.all(RECHNUNGS_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  };
  const kundeSpeichern = ({ id, ...eingabe }: KundeBearbeitung) => speichern(() => (id ? rechnungenApi.kundeAendern(id, eingabe) : rechnungenApi.kundeAnlegen(eingabe)));
  const artikelSpeichern = ({ id, ...eingabe }: ArtikelBearbeitung) => speichern(() => (id ? rechnungenApi.artikelAendern(id, eingabe) : rechnungenApi.artikelAnlegen(eingabe)));
  const zeile = (aktion: () => void) => ({ className: 'klickbar', tabIndex: 0, onClick: aktion, onKeyDown: (e: { key: string }) => { if (e.key === 'Enter') aktion(); } });
  const meldung = fehler && <p role="alert">{fehler}</p>;

  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Bücher" titel="Kunden & Artikel">
        {reiter === 'kunden'
          ? <button type="button" onClick={() => { setFehler(null); setKunde(LEER_KUNDE); }}>Neuer Kunde</button>
          : <button type="button" onClick={() => { setFehler(null); setArtikel(LEER_ARTIKEL); }}>Neuer Artikel</button>}
      </Seitenkopf>
      <div>
        <Reiter label="Bereich" reiter={[{ wert: 'kunden', name: 'Kunden' }, { wert: 'artikel', name: 'Artikel' }]} aktiv={reiter} onWahl={setReiter} />
        <div className="karte ohne-rand-innen tabelle-rahmen">
          {reiter === 'kunden' ? (
            <table className="liste">
              <thead><tr><th>Nummer</th><th>Name</th><th>Art</th><th>Format</th><th>E-Mail</th></tr></thead>
              <tbody>
                {kunden.map((k: Kunde) => (
                  <tr key={k.id} {...zeile(() => { setFehler(null); setKunde({ ...k }); })}>
                    <td>{k.nummer}</td><td>{k.name}{!k.aktiv && <> <Chip>inaktiv</Chip></>}</td><td>{TYP_TEXT[k.typ]}</td><td>{FORMAT_TEXT[k.format]}</td><td>{k.email}</td>
                  </tr>
                ))}
                {kunden.length === 0 && <tr><td colSpan={5} className="leise">Noch keine Kunden.</td></tr>}
              </tbody>
            </table>
          ) : (
            <table className="liste">
              <thead><tr><th>Nummer</th><th>Name</th><th className="zahl">Preis</th><th className="zahl">USt.</th><th>Konto</th></tr></thead>
              <tbody>
                {artikelListe.map((a: Artikel) => (
                  <tr key={a.id} {...zeile(() => { setFehler(null); setArtikel({ ...a }); })}>
                    <td>{a.nummer}</td><td>{a.name}{!a.aktiv && <> <Chip>inaktiv</Chip></>}</td><td className="zahl">{formatEuro(a.preisCent)} {a.preisBrutto ? 'brutto' : 'netto'}</td><td className="zahl">{a.steuersatz} %</td><td className="mono">{a.erloeskonto}</td>
                  </tr>
                ))}
                {artikelListe.length === 0 && <tr><td colSpan={5} className="leise">Noch keine Artikel.</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <Schublade titel={kunde?.id ? 'Kunde bearbeiten' : 'Neuer Kunde'} offen={kunde !== null} onSchliessen={schliessen}>
        {kunde && <KundeMaske kunde={kunde} setKunde={setKunde} projekte={projekte} meldung={meldung} onSpeichern={() => void kundeSpeichern(kunde)} onAbbrechen={schliessen} />}
      </Schublade>

      <Schublade titel={artikel?.id ? 'Artikel bearbeiten' : 'Neuer Artikel'} offen={artikel !== null} onSchliessen={schliessen}>
        {artikel && <ArtikelMaske artikel={artikel} setArtikel={setArtikel} meldung={meldung} onSpeichern={() => void artikelSpeichern(artikel)} onAbbrechen={schliessen} />}
      </Schublade>
    </section>
  );
}
