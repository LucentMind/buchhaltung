import { BUNDESLAENDER, BUNDESLAND_NAMEN, EinstellungenSchema, StammdatenSchema, feldFehler, parseBetrag, pruefeSteuernummer, steuernummer13, steuernummerBeispiel, steuernummerForm, type Bundesland, type Einstellungen, type Stammdaten } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';
import { Feld, useFeldPruefung } from './ui/Feld';

interface Props {
  stammdaten: Stammdaten;
  einstellungen: Einstellungen;
  onSpeichern: (s: Stammdaten, e: Einstellungen) => Promise<void>;
}

type Textfeld = Exclude<keyof Stammdaten, 'bundesland' | 'rechtsform' | 'steuerlicheBeratung' | 'angabenUnterBilanz' | 'versteuerung'>;
const FELDER_VOR_LAND: [Textfeld, string][] = [
  ['firma', 'Firma'], ['strasse', 'Straße'], ['hausnummer', 'Hausnummer'], ['plz', 'PLZ'], ['ort', 'Ort (Sitz)'],
  ['registergericht', 'Registergericht'], ['handelsregisternummer', 'Handelsregisternummer'],
];
const FELDER_NACH_LAND: [Textfeld, string][] = [
  ['steuernummer', 'Steuernummer'], ['finanzamt', 'Finanzamt'], ['ustId', 'USt-IdNr.'], ['wirtschaftsId', 'Wirtschafts-IdNr. (W-IdNr.)'],
  ['geschaeftsfuehrer', 'Geschäftsführer'], ['gesellschafter', 'Gesellschafter (mit Anteil)'],
];

const euroText = (cent: number) => (cent / 100).toFixed(2).replace('.', ',');

/** Liest die getippten Steuerparameter; unlesbare Beträge landen in `fehler`, alles Übrige prüft das Schema. */
function steuerparameter(hebesatz: string, vortragKst: string, vortragGewst: string, standJahr: string) {
  const fehler: Record<string, string> = {};
  const betrag = (feld: string, text: string) => {
    try {
      return parseBetrag(text || '0');
    } catch {
      fehler[feld] = 'Betrag ungültig, z. B. 1.234,56';
      return 0;
    }
  };
  const werte = {
    hebesatzProzent: Number(hebesatz.replace(',', '.')),
    verlustvortragKstCent: betrag('verlustvortragKstCent', vortragKst),
    verlustvortragGewstCent: betrag('verlustvortragGewstCent', vortragGewst),
    verlustvortragStandJahr: standJahr ? Number(standJahr) : null,
  };
  return { werte, fehler };
}

/** Stammdaten (Tabelle stammdaten) und Steuerparameter (Tabelle einstellung) in einem Formular. */
export function StammdatenFormular({ stammdaten, einstellungen, onSpeichern }: Props) {
  const [s, setS] = useState<Stammdaten>(stammdaten);
  const [hebesatz, setHebesatz] = useState(String(einstellungen.hebesatzProzent));
  const [vortragKst, setVortragKst] = useState(euroText(einstellungen.verlustvortragKstCent));
  const [vortragGewst, setVortragGewst] = useState(euroText(einstellungen.verlustvortragGewstCent));
  const [standJahr, setStandJahr] = useState(einstellungen.verlustvortragStandJahr === null ? '' : String(einstellungen.verlustvortragStandJahr));
  const [fehler, setFehler] = useState<string | null>(null);
  const [gespeichert, setGespeichert] = useState(false);

  const steuer = steuerparameter(hebesatz, vortragKst, vortragGewst, standJahr);
  const p = useFeldPruefung({ ...feldFehler(StammdatenSchema, s), ...feldFehler(EinstellungenSchema, steuer.werte), ...steuer.fehler });

  const absenden = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    setFehler(null);
    setGespeichert(false);
    if (!p.freigeben(ev.currentTarget)) return;
    try {
      await onSpeichern(StammdatenSchema.parse(s), EinstellungenSchema.parse(steuer.werte));
      setGespeichert(true);
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    }
  };

  const textfeld = ([feld, label]: [Textfeld, string]) => (
    <Feld key={feld} pruefung={p} name={feld} label={label}><input {...p.eingabe(feld)} value={s[feld]} placeholder={feld === 'steuernummer' ? steuernummerBeispiel(s.bundesland) : undefined} onChange={(e) => setS({ ...s, [feld]: e.target.value })} /></Feld>
  );

  return (
    <form className="maske" noValidate onSubmit={absenden}>
      {FELDER_VOR_LAND.map(textfeld)}
      <label>Bundesland (Finanzamt)
        <select value={s.bundesland} onChange={(e) => setS({ ...s, bundesland: e.target.value as Bundesland })}>
          {BUNDESLAENDER.map((l) => <option key={l} value={l}>{BUNDESLAND_NAMEN[l]}</option>)}
        </select>
      </label>
      {FELDER_NACH_LAND.map(textfeld)}
      <p className="voll">ELSTER-Steuernummer: {pruefeSteuernummer(s.steuernummer, s.bundesland) ? steuernummer13(s.steuernummer, s.bundesland) : `– (Form ${steuernummerForm(s.bundesland)})`} · Rechtsform GmbH · Kleinstkapitalgesellschaft · SKR03 · Bilanzstichtag 31.12.</p>
      <label className="voll schalter"><input type="checkbox" checked={s.steuerlicheBeratung} onChange={(e) => setS({ ...s, steuerlicheBeratung: e.target.checked })} /> Steuerliche Beratung beauftragt (längere Abgabefristen)</label>
      <label className="voll">Versteuerung
        <select value={s.versteuerung} onChange={(e) => setS({ ...s, versteuerung: e.target.value as Stammdaten['versteuerung'] })}>
          <option value="ist">Ist-Versteuerung (nach vereinnahmten Entgelten)</option>
          <option value="soll">Soll-Versteuerung (nach vereinbarten Entgelten)</option>
        </select>
      </label>
      <p className="voll hinweis">Bestimmt, wann die Umsatzsteuer aus Rechnungen in der Voranmeldung erscheint. Wechsel nur zum Jahreswechsel.</p>
      <Feld pruefung={p} name="angabenUnterBilanz" label="Angaben unter der Bilanz" className="voll"><textarea {...p.eingabe('angabenUnterBilanz')} rows={3} value={s.angabenUnterBilanz} onChange={(e) => setS({ ...s, angabenUnterBilanz: e.target.value })} /></Feld>
      <Feld pruefung={p} name="hebesatzProzent" label="Hebesatz Gewerbesteuer (%)"><input {...p.eingabe('hebesatzProzent')} value={hebesatz} onChange={(e) => setHebesatz(e.target.value)} inputMode="decimal" /></Feld>
      <Feld pruefung={p} name="verlustvortragKstCent" label="Verlustvortrag KSt (€)"><input {...p.eingabe('verlustvortragKstCent')} value={vortragKst} onChange={(e) => setVortragKst(e.target.value)} inputMode="decimal" /></Feld>
      <Feld pruefung={p} name="verlustvortragGewstCent" label="Gewerbeverlustvortrag (€)"><input {...p.eingabe('verlustvortragGewstCent')} value={vortragGewst} onChange={(e) => setVortragGewst(e.target.value)} inputMode="decimal" /></Feld>
      <Feld pruefung={p} name="verlustvortragStandJahr" label="Stand zum 31.12. des Jahres"><input {...p.eingabe('verlustvortragStandJahr')} value={standJahr} onChange={(e) => setStandJahr(e.target.value)} inputMode="numeric" /></Feld>
      {fehler && <p className="voll fehler">{fehler}</p>}
      {gespeichert && <p className="voll">Gespeichert.</p>}
      <div className="voll aktionen"><button type="submit">Stammdaten speichern</button></div>
    </form>
  );
}
