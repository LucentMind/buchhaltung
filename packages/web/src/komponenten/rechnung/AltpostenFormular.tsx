import { formatEuro, rundeCent, type AltpostenEingabe, type Kunde } from '@buchhaltung/shared';
import { useState } from 'react';
import { BestaetigenDialog } from './BestaetigenDialog';
import { preisAnzeige, preisLesen } from './rechnungHelfer';
import { ZahlFeld } from './ZahlFeld';

/** `steuerCent` null: Steuer wird aus dem Netto berechnet, bis sie von Hand geändert wird. */
interface Satzzeile { satz: 19 | 7; nettoCent: number; steuerCent: number | null; erloeskonto: string }

const steuerVon = (z: Satzzeile): number => z.steuerCent ?? rundeCent((z.nettoCent * z.satz) / 100);

interface Props {
  kunden: Kunde[];
  /** Legt den Altposten an; ein Fehler (Ablehnung durch den Server) erscheint im Formular. */
  onSpeichern: (e: AltpostenEingabe) => Promise<void>;
  onAbbrechen: () => void;
}

export function AltpostenFormular({ kunden, onSpeichern, onAbbrechen }: Props) {
  const [k, setK] = useState({ kundeId: kunden[0]?.id ?? 0, nummer: '', rechnungsdatum: '', leistungVon: '', leistungBis: '', faelligAm: '', betreff: '', buchen: true });
  const [saetze, setSaetze] = useState<Satzzeile[]>([{ satz: 19, nettoCent: 0, steuerCent: null, erloeskonto: '8400' }]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const setzeSatz = (i: number, s: Partial<Satzzeile>) => setSaetze((x) => x.map((y, j) => (j === i ? { ...y, ...s } : y)));
  const gefuellt = saetze.filter((s) => s.nettoCent > 0);
  const brutto = gefuellt.reduce((summe, s) => summe + s.nettoCent + steuerVon(s), 0);

  const eingabe = (): AltpostenEingabe => ({
    ...k,
    leistungBis: k.leistungBis || null,
    saetze: gefuellt.map((s) => ({ satz: s.satz, nettoCent: s.nettoCent, steuerCent: steuerVon(s), erloeskonto: s.erloeskonto, befreiungsgrund: '' })),
  });
  const speichern = async () => {
    setFrage(false);
    setLaeuft(true);
    try {
      await onSpeichern(eingabe());
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    } finally {
      setLaeuft(false);
    }
  };
  const absenden = () => {
    setFehler(null);
    if (gefuellt.length === 0) { setFehler('Netto-Betrag fehlt'); return; }
    if (k.buchen) setFrage(true);
    else void speichern();
  };
  const datum = (label: string, feld: 'rechnungsdatum' | 'leistungVon' | 'leistungBis' | 'faelligAm') => <label>{label}<input type="date" value={k[feld]} onChange={(e) => setK({ ...k, [feld]: e.target.value })} /></label>;

  return (
    <>
      <form className="maske einspaltig" onSubmit={(e) => { e.preventDefault(); absenden(); }}>
        <label>Kunde<select value={k.kundeId} onChange={(e) => setK({ ...k, kundeId: Number(e.target.value) })}>{kunden.map((x) => <option key={x.id} value={x.id}>{x.nummer} · {x.name}</option>)}</select></label>
        <label>Rechnungsnummer<input value={k.nummer} onChange={(e) => setK({ ...k, nummer: e.target.value })} /></label>
        {datum('Rechnungsdatum', 'rechnungsdatum')}{datum('Leistung von', 'leistungVon')}{datum('Leistung bis', 'leistungBis')}{datum('Fällig am', 'faelligAm')}
        <label>Betreff<input value={k.betreff} onChange={(e) => setK({ ...k, betreff: e.target.value })} /></label>
        {saetze.map((s, i) => (
          <fieldset key={s.satz}>
            <legend>{s.satz} %</legend>
            <label>Netto<ZahlFeld label={`Netto ${s.satz} %`} wert={s.nettoCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setzeSatz(i, { nettoCent: n })} /></label>
            <label>Steuer<ZahlFeld label={`Steuer ${s.satz} %`} wert={steuerVon(s)} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setzeSatz(i, { steuerCent: n })} /></label>
            <label>Erlöskonto<input value={s.erloeskonto} maxLength={4} onChange={(e) => setzeSatz(i, { erloeskonto: e.target.value })} /></label>
          </fieldset>
        ))}
        {saetze.length === 1 && <div className="aktionen"><button type="button" className="sekundaer" onClick={() => setSaetze([...saetze, { satz: 7, nettoCent: 0, steuerCent: null, erloeskonto: '8300' }])}>7 %-Anteil hinzufügen</button></div>}
        <label className="schalter"><input type="checkbox" checked={k.buchen} onChange={(e) => setK({ ...k, buchen: e.target.checked })} />Forderung jetzt buchen (aus, wenn sie schon im Saldovortrag steht)</label>
        {fehler && <p role="alert">{fehler}</p>}
        <div className="aktionen">
          <button type="submit" disabled={laeuft}>Altposten speichern</button>
          <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>
        </div>
      </form>
      {frage && (
        <BestaetigenDialog titel="Altposten buchen" bestaetigenText="Buchen" onAbbrechen={() => setFrage(false)} onBestaetigen={() => void speichern()}>
          <p>Der Altposten {k.nummer} über {formatEuro(brutto)} wird als Forderung gebucht. Das lässt sich nicht rückgängig machen.</p>
        </BestaetigenDialog>
      )}
    </>
  );
}
