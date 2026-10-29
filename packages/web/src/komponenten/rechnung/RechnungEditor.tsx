import { EINHEITEN, formatEuro, parseBetrag, type Artikel, type EinheitCode, type Kunde, type RechnungDetail, type RechnungEntwurf } from '@buchhaltung/shared';
import { useState } from 'react';
import { ganzerMonat } from './rechnungHelfer';
import { ZahlFeld } from './ZahlFeld';

type Position = RechnungEntwurf['positionen'][number];
const leerePosition = (): Position => ({ artikelId: null, text: '', mengeMilli: 1000, einheit: 'C62', preisCent: 0, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400' });

const mengeAnzeige = (milli: number) => (milli / 1000).toLocaleString('de-DE', { maximumFractionDigits: 3 });
const mengeLesen = (text: string): number | null => {
  const n = Number(text.trim().replace(/\./g, '').replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(n) ? null : Math.round(n * 1000);
};
const preisAnzeige = (cent: number) => (cent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const preisLesen = (text: string): number | null => {
  try { return parseBetrag(text); } catch { return null; }
};

interface Props {
  start: RechnungEntwurf;
  kunden: Kunde[];
  artikel: Artikel[];
  onSpeichern: (e: RechnungEntwurf) => Promise<RechnungDetail>;
  onVorschau?: () => void;
  onFestschreiben?: () => void;
  onLoeschen?: () => void;
}

export function RechnungEditor({ start, kunden, artikel, onSpeichern, onVorschau, onFestschreiben, onLoeschen }: Props) {
  const [e, setE] = useState<RechnungEntwurf>(start);
  const [fehler, setFehler] = useState<string | null>(null);
  const setze = <K extends keyof RechnungEntwurf>(k: K, v: RechnungEntwurf[K]) => setE((x) => ({ ...x, [k]: v }));
  const setzePos = (i: number, p: Partial<Position>) => setE((x) => ({ ...x, positionen: x.positionen.map((q, j) => (j === i ? { ...q, ...p } : q)) }));
  const ausArtikel = (i: number, id: number) => {
    const a = artikel.find((x) => x.id === id);
    if (!a) { setzePos(i, { artikelId: null }); return; }
    const brutto = e.preisart === 'brutto';
    const preis = a.preisBrutto === brutto ? a.preisCent : brutto ? Math.round((a.preisCent * (100 + a.steuersatz)) / 100) : Math.round((a.preisCent * 100) / (100 + a.steuersatz));
    setzePos(i, { artikelId: a.id, text: a.name, einheit: a.einheit, preisCent: preis, steuersatz: a.steuersatz, befreiungsgrund: a.befreiungsgrund, erloeskonto: a.erloeskonto });
  };
  const speichern = async (): Promise<boolean> => {
    setFehler(null);
    try {
      await onSpeichern(e);
      return true;
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
      return false;
    }
  };
  const summe = e.positionen.reduce((s, p) => s + Math.round((p.mengeMilli * p.preisCent) / 1000), 0);
  const nullProzent = e.positionen.some((p) => p.steuersatz === 0);

  return (
    <form className="maske" onSubmit={(ev) => { ev.preventDefault(); void speichern(); }}>
      <label className="voll">Kunde
        <select value={e.kundeId} onChange={(ev) => setze('kundeId', Number(ev.target.value))}>
          {kunden.filter((k) => k.aktiv || k.id === e.kundeId).map((k) => <option key={k.id} value={k.id}>{k.nummer} · {k.name}</option>)}
        </select>
      </label>
      <label className="voll">Betreff<input value={e.betreff} onChange={(ev) => setze('betreff', ev.target.value)} /></label>
      <label>Rechnungsdatum<input type="date" value={e.rechnungsdatum} onChange={(ev) => setze('rechnungsdatum', ev.target.value)} /></label>
      <label>Preise
        <select value={e.preisart} onChange={(ev) => setze('preisart', ev.target.value as RechnungEntwurf['preisart'])}>
          <option value="netto">netto</option><option value="brutto">brutto</option>
        </select>
      </label>
      <label>Leistung von<input type="date" value={e.leistungVon} onChange={(ev) => setze('leistungVon', ev.target.value)} /></label>
      <label>Leistung bis<input type="date" value={e.leistungBis ?? ''} onChange={(ev) => setze('leistungBis', ev.target.value || null)} /></label>
      <div className="aktionen voll">
        <button type="button" className="sekundaer" onClick={() => setE((x) => ({ ...x, leistungVon: x.rechnungsdatum, leistungBis: null }))}>= Rechnungsdatum</button>
        <button type="button" className="sekundaer" onClick={() => { const m = ganzerMonat(e.leistungVon); setE((x) => ({ ...x, leistungVon: m.von, leistungBis: m.bis })); }}>ganzer Monat</button>
      </div>
      <div className="voll tabelle-rahmen">
        <table className="liste">
          <thead><tr><th>Artikel</th><th>Text</th><th>Menge</th><th>Einheit</th><th>Preis</th><th>USt.</th><th>Erlöskonto</th><th /></tr></thead>
          <tbody>
            {e.positionen.map((p, i) => (
              <tr key={i}>
                <td>
                  <select aria-label={`Artikel ${i + 1}`} value={p.artikelId ?? ''} onChange={(ev) => ausArtikel(i, Number(ev.target.value))}>
                    <option value="">–</option>
                    {artikel.filter((a) => a.aktiv || a.id === p.artikelId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </td>
                <td><input aria-label={`Text ${i + 1}`} value={p.text} onChange={(ev) => setzePos(i, { text: ev.target.value })} /></td>
                <td><ZahlFeld label={`Menge ${i + 1}`} wert={p.mengeMilli} anzeige={mengeAnzeige} lies={mengeLesen} onWert={(n) => setzePos(i, { mengeMilli: n })} /></td>
                <td>
                  <select aria-label={`Einheit ${i + 1}`} value={p.einheit} onChange={(ev) => setzePos(i, { einheit: ev.target.value as EinheitCode })}>
                    {EINHEITEN.map((x) => <option key={x.code} value={x.code}>{x.name || '–'}</option>)}
                  </select>
                </td>
                <td><ZahlFeld label={`Preis ${i + 1}`} wert={p.preisCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setzePos(i, { preisCent: n })} /></td>
                <td>
                  <select aria-label={`Steuersatz ${i + 1}`} value={p.steuersatz} onChange={(ev) => setzePos(i, { steuersatz: Number(ev.target.value) as Position['steuersatz'] })}>
                    <option value={19}>19 %</option><option value={7}>7 %</option><option value={0}>0 %</option>
                  </select>
                </td>
                <td><input aria-label={`Erlöskonto ${i + 1}`} value={p.erloeskonto} maxLength={4} onChange={(ev) => setzePos(i, { erloeskonto: ev.target.value })} /></td>
                <td><button type="button" className="sekundaer" aria-label={`Position ${i + 1} entfernen`} onClick={() => setE((x) => ({ ...x, positionen: x.positionen.filter((_, j) => j !== i) }))}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nullProzent && (
        <label className="voll">Befreiungsgrund (0 %)
          <input value={e.positionen.find((p) => p.steuersatz === 0)?.befreiungsgrund ?? ''} onChange={(ev) => setE((x) => ({ ...x, positionen: x.positionen.map((p) => (p.steuersatz === 0 ? { ...p, befreiungsgrund: ev.target.value } : p)) }))} />
        </label>
      )}
      <div className="aktionen voll">
        <button type="button" className="sekundaer" onClick={() => setE((x) => ({ ...x, positionen: [...x.positionen, leerePosition()] }))}>Position hinzufügen</button>
        <span className="leise">Summe Positionen ({e.preisart}): {formatEuro(summe)} – genaue Summen nach dem Speichern</span>
      </div>
      <details className="voll">
        <summary>Texte</summary>
        <label>Kopftext<textarea value={e.kopftext} onChange={(ev) => setze('kopftext', ev.target.value)} /></label>
        <label>Zahlungstext (leer = Standard)<textarea value={e.zahlungstext ?? ''} onChange={(ev) => setze('zahlungstext', ev.target.value || null)} /></label>
        <label>Fußtext (leer = Standard)<textarea value={e.fusstext ?? ''} onChange={(ev) => setze('fusstext', ev.target.value || null)} /></label>
      </details>
      {fehler && <p className="voll" role="alert">{fehler}</p>}
      <div className="aktionen voll">
        <button type="submit">Speichern</button>
        {onVorschau && <button type="button" className="sekundaer" onClick={onVorschau}>Vorschau</button>}
        {onFestschreiben && <button type="button" className="sekundaer" onClick={() => { void speichern().then((ok) => { if (ok) onFestschreiben(); }); }}>Festschreiben …</button>}
        {onLoeschen && <button type="button" className="gefahr" onClick={onLoeschen}>Entwurf löschen</button>}
      </div>
    </form>
  );
}
