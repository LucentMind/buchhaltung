import { EINHEITEN, feldFehler, formatEuro, RechnungEntwurfSchema, type Artikel, type EinheitCode, type Kunde, type Projekt, type RechnungDetail, type RechnungEntwurf } from '@buchhaltung/shared';
import { useRef, useState } from 'react';
import { ProjektOptionen, projektWert } from '../projekte/ProjektWahl';
import { Feld, FeldHinweis, useFeldPruefung } from '../ui/Feld';
import { ganzerMonat, mengeAnzeige, mengeLesen, preisAnzeige, preisLesen } from './rechnungHelfer';
import { ZahlFeld } from './ZahlFeld';

type Position = RechnungEntwurf['positionen'][number];
const leerePosition = (): Position => ({ artikelId: null, text: '', mengeMilli: 1000, einheit: 'C62', preisCent: 0, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400' });

interface Props {
  start: RechnungEntwurf;
  kunden: Kunde[];
  artikel: Artikel[];
  projekte?: Projekt[];
  onSpeichern: (e: RechnungEntwurf) => Promise<RechnungDetail>;
  onVorschau?: () => void;
  onFestschreiben?: () => void;
  onLoeschen?: () => void;
}

export function RechnungEditor({ start, kunden, artikel, projekte = [], onSpeichern, onVorschau, onFestschreiben, onLoeschen }: Props) {
  const [e, setE] = useState<RechnungEntwurf>(start);
  const [fehler, setFehler] = useState<string | null>(null);
  const [preisartGewechselt, setPreisartGewechselt] = useState(false);
  const formular = useRef<HTMLFormElement>(null);
  const p = useFeldPruefung(feldFehler(RechnungEntwurfSchema, e));
  const setze = <K extends keyof RechnungEntwurf>(k: K, v: RechnungEntwurf[K]) => setE((x) => ({ ...x, [k]: v }));
  // Nur aktive Projekte werden vorbelegt; der Server lehnt eine ausdrückliche Wahl ruhender oder beendeter Projekte ab.
  const standardVon = (kundeId: number): number | null => {
    const id = kunden.find((k) => k.id === kundeId)?.standardProjektId ?? null;
    return id !== null && projekte.some((x) => x.id === id && x.status === 'aktiv') ? id : null;
  };
  const kundenStandard = standardVon(e.kundeId);
  const projektId = e.projektId !== undefined ? e.projektId : kundenStandard;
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
    if (!p.freigeben(formular.current!)) return false;
    try {
      await onSpeichern(projekte.length > 0 ? { ...e, projektId } : e);
      return true;
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
      return false;
    }
  };
  // Unlesbare Mengen und Preise (NaN) zählen nicht mit; ihr Hinweis steht am Feld.
  const summe = e.positionen.reduce((s, q) => s + (Math.round((q.mengeMilli * q.preisCent) / 1000) || 0), 0);
  const nullProzent = e.positionen.some((q) => q.steuersatz === 0);

  return (
    <form ref={formular} className="maske" noValidate onSubmit={(ev) => { ev.preventDefault(); void speichern(); }}>
      <label className="voll">Kunde
        <select value={e.kundeId} onChange={(ev) => { const id = Number(ev.target.value); setE((x) => ({ ...x, kundeId: id, projektId: standardVon(id) })); }}>
          {kunden.filter((k) => k.aktiv || k.id === e.kundeId).map((k) => <option key={k.id} value={k.id}>{k.nummer} · {k.name}</option>)}
        </select>
      </label>
      <Feld pruefung={p} name="betreff" label="Betreff" className="voll"><input {...p.eingabe('betreff')} value={e.betreff} onChange={(ev) => setze('betreff', ev.target.value)} /></Feld>
      {projekte.length > 0 && (
        <label>Projekt
          <select value={projektId ?? ''} onChange={(ev) => setze('projektId', projektWert(ev.target.value))}>
            <ProjektOptionen projekte={projekte} aktuell={projektId} />
          </select>
        </label>
      )}
      <Feld pruefung={p} name="rechnungsdatum" label="Rechnungsdatum"><input {...p.eingabe('rechnungsdatum')} type="date" value={e.rechnungsdatum} onChange={(ev) => setze('rechnungsdatum', ev.target.value)} /></Feld>
      <label>Preise
        <select value={e.preisart} onChange={(ev) => { setze('preisart', ev.target.value as RechnungEntwurf['preisart']); if (e.positionen.length > 0) setPreisartGewechselt(true); }}>
          <option value="netto">netto</option><option value="brutto">brutto</option>
        </select>
        {preisartGewechselt && <span className="leise">Die Preise der Positionen werden nicht umgerechnet.</span>}
      </label>
      <Feld pruefung={p} name="leistungVon" label="Leistung von"><input {...p.eingabe('leistungVon')} type="date" value={e.leistungVon} onChange={(ev) => setze('leistungVon', ev.target.value)} /></Feld>
      <Feld pruefung={p} name="leistungBis" label="Leistung bis"><input {...p.eingabe('leistungBis')} type="date" value={e.leistungBis ?? ''} onChange={(ev) => setze('leistungBis', ev.target.value || null)} /></Feld>
      <div className="aktionen voll">
        <button type="button" className="sekundaer" onClick={() => setE((x) => ({ ...x, leistungVon: x.rechnungsdatum, leistungBis: null }))}>= Rechnungsdatum</button>
        <button type="button" className="sekundaer" onClick={() => { const m = ganzerMonat(e.leistungVon); setE((x) => ({ ...x, leistungVon: m.von, leistungBis: m.bis })); }}>ganzer Monat</button>
      </div>
      <div className="voll tabelle-rahmen">
        <table className="liste">
          <thead><tr><th>Artikel</th><th>Text</th><th>Menge</th><th>Einheit</th><th>Preis</th><th>USt.</th><th>Erlöskonto</th><th /></tr></thead>
          <tbody>
            {e.positionen.map((q, i) => (
              <tr key={i}>
                <td>
                  <select aria-label={`Artikel ${i + 1}`} value={q.artikelId ?? ''} onChange={(ev) => ausArtikel(i, Number(ev.target.value))}>
                    <option value="">–</option>
                    {artikel.filter((a) => a.aktiv || a.id === q.artikelId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </td>
                <td><input {...p.eingabe(`positionen.${i}.text`)} aria-label={`Text ${i + 1}`} value={q.text} onChange={(ev) => setzePos(i, { text: ev.target.value })} /><FeldHinweis pruefung={p} name={`positionen.${i}.text`} /></td>
                <td><ZahlFeld eingabe={p.eingabe(`positionen.${i}.mengeMilli`)} label={`Menge ${i + 1}`} wert={q.mengeMilli} anzeige={mengeAnzeige} lies={mengeLesen} onWert={(n) => setzePos(i, { mengeMilli: n })} /><FeldHinweis pruefung={p} name={`positionen.${i}.mengeMilli`} /></td>
                <td>
                  <select aria-label={`Einheit ${i + 1}`} value={q.einheit} onChange={(ev) => setzePos(i, { einheit: ev.target.value as EinheitCode })}>
                    {EINHEITEN.map((x) => <option key={x.code} value={x.code}>{x.name || '–'}</option>)}
                  </select>
                </td>
                <td><ZahlFeld eingabe={p.eingabe(`positionen.${i}.preisCent`)} label={`Preis ${i + 1}`} wert={q.preisCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setzePos(i, { preisCent: n })} /><FeldHinweis pruefung={p} name={`positionen.${i}.preisCent`} /></td>
                <td>
                  <select aria-label={`Steuersatz ${i + 1}`} value={q.steuersatz} onChange={(ev) => setzePos(i, { steuersatz: Number(ev.target.value) as Position['steuersatz'] })}>
                    <option value={19}>19 %</option><option value={7}>7 %</option><option value={0}>0 %</option>
                  </select>
                </td>
                <td><input {...p.eingabe(`positionen.${i}.erloeskonto`)} aria-label={`Erlöskonto ${i + 1}`} value={q.erloeskonto} maxLength={4} onChange={(ev) => setzePos(i, { erloeskonto: ev.target.value })} /><FeldHinweis pruefung={p} name={`positionen.${i}.erloeskonto`} /></td>
                <td><button type="button" className="sekundaer" aria-label={`Position ${i + 1} entfernen`} onClick={() => setE((x) => ({ ...x, positionen: x.positionen.filter((_, j) => j !== i) }))}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nullProzent && (
        <label className="voll">Befreiungsgrund (0 %)
          <input value={e.positionen.find((q) => q.steuersatz === 0)?.befreiungsgrund ?? ''} onChange={(ev) => setE((x) => ({ ...x, positionen: x.positionen.map((q) => (q.steuersatz === 0 ? { ...q, befreiungsgrund: ev.target.value } : q)) }))} />
        </label>
      )}
      <div className="aktionen voll">
        <button type="button" className="sekundaer" onClick={() => setE((x) => ({ ...x, positionen: [...x.positionen, leerePosition()] }))}>Position hinzufügen</button>
        <span className="leise">Summe Positionen ({e.preisart}): {formatEuro(summe)} – genaue Summen nach dem Speichern</span>
      </div>
      <details className="voll">
        <summary>Texte</summary>
        <Feld pruefung={p} name="kopftext" label="Kopftext"><textarea {...p.eingabe('kopftext')} value={e.kopftext} onChange={(ev) => setze('kopftext', ev.target.value)} /></Feld>
        <Feld pruefung={p} name="zahlungstext" label="Zahlungstext (leer = Standard)"><textarea {...p.eingabe('zahlungstext')} value={e.zahlungstext ?? ''} onChange={(ev) => setze('zahlungstext', ev.target.value || null)} /></Feld>
        <Feld pruefung={p} name="fusstext" label="Fußtext (leer = Standard)"><textarea {...p.eingabe('fusstext')} value={e.fusstext ?? ''} onChange={(ev) => setze('fusstext', ev.target.value || null)} /></Feld>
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
