import { EINHEITEN, formatEuro, type Artikel, type ArtikelEingabe, type Kunde, type KundeEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RECHNUNGS_KEYS, rechnungenApi, useArtikel, useKunden } from '../api/rechnungen';
import { preisAnzeige, preisLesen } from '../komponenten/rechnung/rechnungHelfer';
import { ZahlFeld } from '../komponenten/rechnung/ZahlFeld';
import { Chip } from '../komponenten/ui/Chip';
import { Reiter } from '../komponenten/ui/Reiter';
import { Schublade } from '../komponenten/ui/Schublade';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';

type KundeBearbeitung = KundeEingabe & { id?: number };
type ArtikelBearbeitung = ArtikelEingabe & { id?: number };

const LEER_KUNDE: KundeEingabe = { typ: 'unternehmen', name: '', format: 'zugferd' };
const LEER_ARTIKEL: ArtikelEingabe = { name: '', einheit: 'C62', preisCent: 0, preisBrutto: false, steuersatz: 19, erloeskonto: '8400' };
const TYP_TEXT: Record<Kunde['typ'], string> = { unternehmen: 'Unternehmen', privat: 'Privatperson' };
const FORMAT_TEXT: Record<Kunde['format'], string> = { zugferd: 'ZUGFeRD', xrechnung: 'XRechnung', pdf: 'PDF' };

export function KundenArtikel() {
  const [reiter, setReiter] = useState<'kunden' | 'artikel'>('kunden');
  const [kunde, setKunde] = useState<KundeBearbeitung | null>(null);
  const [artikel, setArtikel] = useState<ArtikelBearbeitung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const { data: kunden = [] } = useKunden();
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
  const textFeld = (label: string, wert: string | undefined, setze: (v: string) => void) => (
    <label key={label}>{label}<input value={wert ?? ''} onChange={(e) => setze(e.target.value)} /></label>
  );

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
        {kunde && (
          <form className="maske einspaltig" onSubmit={(e) => { e.preventDefault(); void kundeSpeichern(kunde); }}>
            {meldung}
            {textFeld('Kundennummer (leer = vergeben)', kunde.nummer, (v) => setKunde({ ...kunde, nummer: v }))}
            <label>Art<select value={kunde.typ} onChange={(e) => setKunde({ ...kunde, typ: e.target.value as Kunde['typ'] })}><option value="unternehmen">Unternehmen</option><option value="privat">Privatperson</option></select></label>
            {textFeld('Name', kunde.name, (v) => setKunde({ ...kunde, name: v }))}
            {textFeld('Zusatz', kunde.zusatz, (v) => setKunde({ ...kunde, zusatz: v }))}
            {textFeld('Straße', kunde.strasse, (v) => setKunde({ ...kunde, strasse: v }))}
            {textFeld('Hausnummer', kunde.hausnummer, (v) => setKunde({ ...kunde, hausnummer: v }))}
            {textFeld('PLZ', kunde.plz, (v) => setKunde({ ...kunde, plz: v }))}
            {textFeld('Ort', kunde.ort, (v) => setKunde({ ...kunde, ort: v }))}
            {textFeld('E-Mail', kunde.email, (v) => setKunde({ ...kunde, email: v }))}
            {kunde.typ === 'unternehmen' && textFeld('USt-IdNr.', kunde.ustId, (v) => setKunde({ ...kunde, ustId: v }))}
            {kunde.typ === 'unternehmen' && (
              <label>Format
                <select value={kunde.format ?? 'zugferd'} onChange={(e) => setKunde({ ...kunde, format: e.target.value as Kunde['format'] })}>
                  <option value="zugferd">ZUGFeRD (PDF mit XML)</option><option value="xrechnung">XRechnung (XML)</option><option value="pdf">PDF</option>
                </select>
              </label>
            )}
            {kunde.typ === 'unternehmen' && kunde.format === 'xrechnung' && textFeld('Käuferreferenz / Leitweg-ID', kunde.kaeuferreferenz, (v) => setKunde({ ...kunde, kaeuferreferenz: v }))}
            <label className="schalter"><input type="checkbox" checked={kunde.aktiv ?? true} onChange={(e) => setKunde({ ...kunde, aktiv: e.target.checked })} />aktiv</label>
            <div className="aktionen">
              <button type="submit">Speichern</button>
              <button type="button" className="sekundaer" onClick={schliessen}>Abbrechen</button>
            </div>
          </form>
        )}
      </Schublade>

      <Schublade titel={artikel?.id ? 'Artikel bearbeiten' : 'Neuer Artikel'} offen={artikel !== null} onSchliessen={schliessen}>
        {artikel && (
          <form className="maske einspaltig" onSubmit={(e) => { e.preventDefault(); void artikelSpeichern(artikel); }}>
            {meldung}
            {textFeld('Name', artikel.name, (v) => setArtikel({ ...artikel, name: v }))}
            <label>Einheit
              <select value={artikel.einheit} onChange={(e) => setArtikel({ ...artikel, einheit: e.target.value as Artikel['einheit'] })}>
                {EINHEITEN.map((x) => <option key={x.code} value={x.code}>{x.name || '–'}</option>)}
              </select>
            </label>
            <label>Preis<ZahlFeld label="Preis" wert={artikel.preisCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setArtikel((a) => (a ? { ...a, preisCent: n } : a))} /></label>
            <label className="schalter"><input type="checkbox" checked={artikel.preisBrutto ?? false} onChange={(e) => setArtikel({ ...artikel, preisBrutto: e.target.checked })} />Bruttopreis</label>
            <label>Steuersatz
              <select value={artikel.steuersatz} onChange={(e) => setArtikel({ ...artikel, steuersatz: Number(e.target.value) as Artikel['steuersatz'] })}>
                <option value={19}>19 %</option><option value={7}>7 %</option><option value={0}>0 %</option>
              </select>
            </label>
            {artikel.steuersatz === 0 && textFeld('Befreiungsgrund', artikel.befreiungsgrund, (v) => setArtikel({ ...artikel, befreiungsgrund: v }))}
            {textFeld('Erlöskonto', artikel.erloeskonto, (v) => setArtikel({ ...artikel, erloeskonto: v }))}
            <label className="schalter"><input type="checkbox" checked={artikel.aktiv ?? true} onChange={(e) => setArtikel({ ...artikel, aktiv: e.target.checked })} />aktiv</label>
            <div className="aktionen">
              <button type="submit">Speichern</button>
              <button type="button" className="sekundaer" onClick={schliessen}>Abbrechen</button>
            </div>
          </form>
        )}
      </Schublade>
    </section>
  );
}
