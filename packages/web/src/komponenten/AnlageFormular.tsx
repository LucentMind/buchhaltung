import { parseBetrag, type Anlage, type AnlageEingabe, type Konto } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';
import { Feld, useFeldPruefung } from './ui/Feld';
import { betragFehler, datumFehler } from './ui/pruefHelfer';

interface Props {
  konten: Konto[];
  jahr: number;
  vorlage?: Anlage;
  onSpeichern: (e: AnlageEingabe) => Promise<void>;
  onAbbrechen?: () => void;
}

const euro = (cent: number | null): string => (cent === null ? '' : (cent / 100).toFixed(2).replace('.', ','));

function anfang(v: Anlage | undefined, jahr: number) {
  return {
    bezeichnung: v?.bezeichnung ?? '',
    konto: v?.konto ?? '0490',
    afaKonto: v?.afaKonto ?? '4830',
    anschaffungDatum: v?.anschaffungDatum ?? `${jahr}-01-01`,
    anschaffung: euro(v?.anschaffungCent ?? null),
    nutzungsdauer: v ? String(v.nutzungsdauerMonate) : '',
    methode: v?.methode ?? ('linear' as Anlage['methode']),
    restwert: euro(v?.restwertCent ?? 0),
    abgangDatum: v?.abgangDatum ?? '',
    buchwertStart: euro(v?.buchwertStartCent ?? null),
    buchwertStartJahr: v?.buchwertStartJahr ? String(v.buchwertStartJahr) : '',
  };
}

const ZUSAMMEN = 'Altanlage: Buchwert und Jahr nur zusammen angeben';

function anlageFehler(f: ReturnType<typeof anfang>): Record<string, string | undefined> {
  const dauer = Number(f.nutzungsdauer);
  const jahrText = f.buchwertStartJahr.trim();
  const jahr = Number(jahrText);
  const mitBuchwert = f.buchwertStart.trim() !== '';
  return {
    bezeichnung: f.bezeichnung.trim() ? undefined : 'Bezeichnung fehlt',
    anschaffungDatum: datumFehler(f.anschaffungDatum),
    anschaffung: betragFehler(f.anschaffung, { min: 'null' }),
    nutzungsdauer: Number.isInteger(dauer) && dauer > 0 && dauer <= 1200 ? undefined : 'Nutzungsdauer in ganzen Monaten angeben',
    restwert: betragFehler(f.restwert, { pflicht: false, min: 'null' }),
    abgangDatum: datumFehler(f.abgangDatum, { pflicht: false }),
    buchwertStart: betragFehler(f.buchwertStart, { pflicht: false, min: 'null' }) ?? (!mitBuchwert && jahrText !== '' ? ZUSAMMEN : undefined),
    buchwertStartJahr: jahrText === '' ? (mitBuchwert ? ZUSAMMEN : undefined) : Number.isInteger(jahr) && jahr >= 2000 && jahr <= 2100 ? undefined : 'Jahr zwischen 2000 und 2100 angeben',
  };
}

export function AnlageFormular({ konten, jahr, vorlage, onSpeichern, onAbbrechen }: Props) {
  const [f, setF] = useState(() => anfang(vorlage, jahr));
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const setze = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((alt) => ({ ...alt, [k]: v }));

  const p = useFeldPruefung(anlageFehler(f));

  const absenden = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFehler(null);
    if (!p.freigeben(e.currentTarget)) return;
    try {
      const nutzungsdauerMonate = Number(f.nutzungsdauer);
      const buchwertStartCent = f.buchwertStart.trim() === '' ? null : parseBetrag(f.buchwertStart);
      const buchwertStartJahr = f.buchwertStartJahr.trim() === '' ? null : Number(f.buchwertStartJahr);
      const eingabe: AnlageEingabe = {
        bezeichnung: f.bezeichnung.trim(),
        konto: f.konto,
        afaKonto: f.afaKonto,
        anschaffungDatum: f.anschaffungDatum,
        anschaffungCent: parseBetrag(f.anschaffung),
        nutzungsdauerMonate,
        methode: f.methode,
        restwertCent: f.restwert.trim() === '' ? 0 : parseBetrag(f.restwert),
        abgangDatum: f.abgangDatum.trim() === '' ? null : f.abgangDatum,
        anschaffungsBuchungId: vorlage?.anschaffungsBuchungId ?? null,
        buchwertStartCent,
        buchwertStartJahr,
      };
      setLaeuft(true);
      await onSpeichern(eingabe);
      if (!vorlage) setF(anfang(undefined, jahr));
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <form className="maske" noValidate onSubmit={absenden}>
      <Feld pruefung={p} name="bezeichnung" label="Bezeichnung" className="voll"><input {...p.eingabe('bezeichnung')} value={f.bezeichnung} onChange={(e) => setze('bezeichnung', e.target.value)} required maxLength={200} /></Feld>
      <label>Anlagekonto
        <select value={f.konto} onChange={(e) => setze('konto', e.target.value)}>
          {konten.filter((k) => k.typ === 'aktiv').map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
        </select>
      </label>
      <label>AfA-Konto
        <select value={f.afaKonto} onChange={(e) => setze('afaKonto', e.target.value)}>
          {konten.filter((k) => k.typ === 'aufwand').map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
        </select>
      </label>
      <Feld pruefung={p} name="anschaffungDatum" label="Anschaffungsdatum"><input {...p.eingabe('anschaffungDatum')} type="date" value={f.anschaffungDatum} onChange={(e) => setze('anschaffungDatum', e.target.value)} required /></Feld>
      <Feld pruefung={p} name="anschaffung" label="Anschaffungskosten netto"><input {...p.eingabe('anschaffung')} value={f.anschaffung} inputMode="decimal" placeholder="z. B. 1.200,00" onChange={(e) => setze('anschaffung', e.target.value)} required /></Feld>
      <Feld pruefung={p} name="nutzungsdauer" label="Nutzungsdauer (Monate)"><input {...p.eingabe('nutzungsdauer')} value={f.nutzungsdauer} inputMode="numeric" onChange={(e) => setze('nutzungsdauer', e.target.value)} required /></Feld>
      <label>Methode
        <select value={f.methode} onChange={(e) => setze('methode', e.target.value as Anlage['methode'])}>
          <option value="linear">linear, monatsgenau</option>
          <option value="gwg_sofort">GWG, Sofortabschreibung (bis 800 € netto)</option>
        </select>
      </label>
      <Feld pruefung={p} name="restwert" label="Restwert"><input {...p.eingabe('restwert')} value={f.restwert} inputMode="decimal" onChange={(e) => setze('restwert', e.target.value)} /></Feld>
      <Feld pruefung={p} name="abgangDatum" label="Abgangsdatum"><input {...p.eingabe('abgangDatum')} type="date" value={f.abgangDatum} onChange={(e) => setze('abgangDatum', e.target.value)} /></Feld>
      <Feld pruefung={p} name="buchwertStart" label="Altanlage: Buchwert zum 01.01."><input {...p.eingabe('buchwertStart')} value={f.buchwertStart} inputMode="decimal" placeholder="leer = normale Anlage" onChange={(e) => setze('buchwertStart', e.target.value)} /></Feld>
      <Feld pruefung={p} name="buchwertStartJahr" label="Altanlage: Jahr"><input {...p.eingabe('buchwertStartJahr')} value={f.buchwertStartJahr} inputMode="numeric" placeholder="z. B. 2025" onChange={(e) => setze('buchwertStartJahr', e.target.value)} /></Feld>
      {fehler && <p className="voll fehler">{fehler}</p>}
      <div className="voll aktionen">
        <button type="submit" disabled={laeuft}>Anlage speichern</button>
        {onAbbrechen && <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>}
      </div>
    </form>
  );
}
