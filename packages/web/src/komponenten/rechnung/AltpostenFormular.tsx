import { AltpostenEingabeSchema, feldFehler, formatEuro, rundeCent, type AltpostenEingabe, type Kunde } from '@buchhaltung/shared';
import { useState } from 'react';
import { Feld, useFeldPruefung } from '../ui/Feld';
import { BestaetigenDialog } from './BestaetigenDialog';
import { preisAnzeige, preisLesen } from './rechnungHelfer';
import { ZahlFeld } from './ZahlFeld';

/** `steuerCent` null: Steuer wird aus dem Netto berechnet, bis sie von Hand geändert wird. */
interface Satzzeile { satz: 19 | 7; nettoCent: number; steuerCent: number | null; erloeskonto: string }

const steuerVon = (z: Satzzeile): number => z.steuerCent ?? rundeCent((z.nettoCent * z.satz) / 100);
const satzFeld = (satz: number, feld: string) => `satz${satz}.${feld}`;

/** Das Schema sieht nur gefüllte Sätze; die Meldungen gehören aber an die Zeile des jeweiligen Steuersatzes. */
function altpostenFehler(eingabe: AltpostenEingabe, saetze: Satzzeile[], gefuellt: Satzzeile[]): Record<string, string> {
  const fehler: Record<string, string> = {};
  for (const [pfad, text] of Object.entries(feldFehler(AltpostenEingabeSchema, eingabe))) {
    const satz = /^saetze\.(\d+)\.(.+)$/.exec(pfad);
    if (satz) fehler[satzFeld(gefuellt[Number(satz[1])]!.satz, satz[2]!)] = text;
    else if (pfad !== 'saetze') fehler[pfad] = text;
  }
  const unlesbar = saetze.filter((s) => Number.isNaN(s.nettoCent));
  for (const s of unlesbar) fehler[satzFeld(s.satz, 'nettoCent')] = 'Bitte eine Zahl eingeben';
  if (gefuellt.length === 0 && unlesbar.length === 0) fehler[satzFeld(saetze[0]!.satz, 'nettoCent')] = 'Netto-Betrag fehlt';
  return fehler;
}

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
  const p = useFeldPruefung(altpostenFehler(eingabe(), saetze, gefuellt));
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
  const absenden = (form: HTMLFormElement) => {
    setFehler(null);
    if (!p.freigeben(form)) return;
    if (k.buchen) setFrage(true);
    else void speichern();
  };
  const datum = (label: string, feld: 'rechnungsdatum' | 'leistungVon' | 'leistungBis' | 'faelligAm') => <Feld pruefung={p} name={feld} label={label}><input {...p.eingabe(feld)} type="date" value={k[feld]} onChange={(e) => setK({ ...k, [feld]: e.target.value })} /></Feld>;

  return (
    <>
      <form className="maske einspaltig" noValidate onSubmit={(e) => { e.preventDefault(); absenden(e.currentTarget); }}>
        <label>Kunde<select value={k.kundeId} onChange={(e) => setK({ ...k, kundeId: Number(e.target.value) })}>{kunden.map((x) => <option key={x.id} value={x.id}>{x.nummer} · {x.name}</option>)}</select></label>
        <Feld pruefung={p} name="nummer" label="Rechnungsnummer"><input {...p.eingabe('nummer')} value={k.nummer} onChange={(e) => setK({ ...k, nummer: e.target.value })} /></Feld>
        {datum('Rechnungsdatum', 'rechnungsdatum')}{datum('Leistung von', 'leistungVon')}{datum('Leistung bis', 'leistungBis')}{datum('Fällig am', 'faelligAm')}
        <Feld pruefung={p} name="betreff" label="Betreff"><input {...p.eingabe('betreff')} value={k.betreff} onChange={(e) => setK({ ...k, betreff: e.target.value })} /></Feld>
        {saetze.map((s, i) => (
          <fieldset key={s.satz}>
            <legend>{s.satz} %</legend>
            <Feld pruefung={p} name={satzFeld(s.satz, 'nettoCent')} label="Netto"><ZahlFeld eingabe={p.eingabe(satzFeld(s.satz, 'nettoCent'))} label={`Netto ${s.satz} %`} wert={s.nettoCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setzeSatz(i, { nettoCent: n })} /></Feld>
            <Feld pruefung={p} name={satzFeld(s.satz, 'steuerCent')} label="Steuer"><ZahlFeld eingabe={p.eingabe(satzFeld(s.satz, 'steuerCent'))} label={`Steuer ${s.satz} %`} wert={steuerVon(s)} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setzeSatz(i, { steuerCent: n })} /></Feld>
            <Feld pruefung={p} name={satzFeld(s.satz, 'erloeskonto')} label="Erlöskonto"><input {...p.eingabe(satzFeld(s.satz, 'erloeskonto'))} value={s.erloeskonto} maxLength={4} onChange={(e) => setzeSatz(i, { erloeskonto: e.target.value })} /></Feld>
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
