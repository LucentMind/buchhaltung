import { BUNDESLAENDER, BUNDESLAND_NAMEN, EinstellungenSchema, StammdatenSchema, parseBetrag, pruefeSteuernummer, steuernummer13, steuernummerBeispiel, steuernummerForm, type Bundesland, type Einstellungen, type Stammdaten } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';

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

/** Stammdaten (Tabelle stammdaten) und Steuerparameter (Tabelle einstellung) in einem Formular. */
export function StammdatenFormular({ stammdaten, einstellungen, onSpeichern }: Props) {
  const [s, setS] = useState<Stammdaten>(stammdaten);
  const [hebesatz, setHebesatz] = useState(String(einstellungen.hebesatzProzent));
  const [vortragKst, setVortragKst] = useState(euroText(einstellungen.verlustvortragKstCent));
  const [vortragGewst, setVortragGewst] = useState(euroText(einstellungen.verlustvortragGewstCent));
  const [standJahr, setStandJahr] = useState(einstellungen.verlustvortragStandJahr === null ? '' : String(einstellungen.verlustvortragStandJahr));
  const [fehler, setFehler] = useState<string | null>(null);
  const [gespeichert, setGespeichert] = useState(false);

  const absenden = async (ev: FormEvent) => {
    ev.preventDefault();
    setFehler(null);
    setGespeichert(false);
    const sd = StammdatenSchema.safeParse(s);
    if (!sd.success) return setFehler(sd.error.issues.map((i) => i.message).join('; '));
    let e: Einstellungen;
    try {
      e = EinstellungenSchema.parse({
        hebesatzProzent: Number(hebesatz.replace(',', '.')),
        verlustvortragKstCent: parseBetrag(vortragKst || '0'),
        verlustvortragGewstCent: parseBetrag(vortragGewst || '0'),
        verlustvortragStandJahr: standJahr ? Number(standJahr) : null,
      });
    } catch (err) {
      return setFehler(err instanceof Error ? err.message : 'Steuerparameter ungültig');
    }
    try {
      await onSpeichern(sd.data, e);
      setGespeichert(true);
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    }
  };

  return (
    <form className="maske" onSubmit={absenden}>
      {FELDER_VOR_LAND.map(([feld, label]) => (
        <label key={feld}>{label}<input value={s[feld]} onChange={(e) => setS({ ...s, [feld]: e.target.value })} /></label>
      ))}
      <label>Bundesland (Finanzamt)
        <select value={s.bundesland} onChange={(e) => setS({ ...s, bundesland: e.target.value as Bundesland })}>
          {BUNDESLAENDER.map((l) => <option key={l} value={l}>{BUNDESLAND_NAMEN[l]}</option>)}
        </select>
      </label>
      {FELDER_NACH_LAND.map(([feld, label]) => (
        <label key={feld}>{label}<input value={s[feld]} placeholder={feld === 'steuernummer' ? steuernummerBeispiel(s.bundesland) : undefined} onChange={(e) => setS({ ...s, [feld]: e.target.value })} /></label>
      ))}
      <p className="voll">ELSTER-Steuernummer: {pruefeSteuernummer(s.steuernummer, s.bundesland) ? steuernummer13(s.steuernummer, s.bundesland) : `– (Form ${steuernummerForm(s.bundesland)})`} · Rechtsform GmbH · Kleinstkapitalgesellschaft · SKR03 · Bilanzstichtag 31.12.</p>
      <label className="voll schalter"><input type="checkbox" checked={s.steuerlicheBeratung} onChange={(e) => setS({ ...s, steuerlicheBeratung: e.target.checked })} /> Steuerliche Beratung beauftragt (längere Abgabefristen)</label>
      <label className="voll">Versteuerung
        <select value={s.versteuerung} onChange={(e) => setS({ ...s, versteuerung: e.target.value as Stammdaten['versteuerung'] })}>
          <option value="ist">Ist-Versteuerung (nach vereinnahmten Entgelten)</option>
          <option value="soll">Soll-Versteuerung (nach vereinbarten Entgelten)</option>
        </select>
      </label>
      <p className="voll hinweis">Bestimmt, wann die Umsatzsteuer aus Rechnungen in der Voranmeldung erscheint. Wechsel nur zum Jahreswechsel.</p>
      <label className="voll">Angaben unter der Bilanz<textarea rows={3} value={s.angabenUnterBilanz} onChange={(e) => setS({ ...s, angabenUnterBilanz: e.target.value })} /></label>
      <label>Hebesatz Gewerbesteuer (%)<input value={hebesatz} onChange={(e) => setHebesatz(e.target.value)} inputMode="decimal" /></label>
      <label>Verlustvortrag KSt (€)<input value={vortragKst} onChange={(e) => setVortragKst(e.target.value)} inputMode="decimal" /></label>
      <label>Gewerbeverlustvortrag (€)<input value={vortragGewst} onChange={(e) => setVortragGewst(e.target.value)} inputMode="decimal" /></label>
      <label>Stand zum 31.12. des Jahres<input value={standJahr} onChange={(e) => setStandJahr(e.target.value)} inputMode="numeric" /></label>
      {fehler && <p className="voll fehler">{fehler}</p>}
      {gespeichert && <p className="voll">Gespeichert.</p>}
      <div className="voll aktionen"><button type="submit">Stammdaten speichern</button></div>
    </form>
  );
}
