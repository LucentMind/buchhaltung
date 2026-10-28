import { parseBetrag, type Anlage, type AnlageEingabe, type Konto } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';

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

export function AnlageFormular({ konten, jahr, vorlage, onSpeichern, onAbbrechen }: Props) {
  const [f, setF] = useState(() => anfang(vorlage, jahr));
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const setze = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((alt) => ({ ...alt, [k]: v }));

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    try {
      if (!f.bezeichnung.trim()) throw new Error('Bezeichnung fehlt');
      const nutzungsdauerMonate = Number(f.nutzungsdauer);
      if (!Number.isInteger(nutzungsdauerMonate) || nutzungsdauerMonate <= 0) throw new Error('Nutzungsdauer in ganzen Monaten angeben');
      const buchwertStartCent = f.buchwertStart.trim() === '' ? null : parseBetrag(f.buchwertStart);
      const buchwertStartJahr = f.buchwertStartJahr.trim() === '' ? null : Number(f.buchwertStartJahr);
      if ((buchwertStartCent === null) !== (buchwertStartJahr === null)) throw new Error('Altanlage: Buchwert und Jahr nur zusammen angeben');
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
    <form className="maske" onSubmit={absenden}>
      <label className="voll">Bezeichnung<input value={f.bezeichnung} onChange={(e) => setze('bezeichnung', e.target.value)} required maxLength={200} /></label>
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
      <label>Anschaffungsdatum<input type="date" value={f.anschaffungDatum} onChange={(e) => setze('anschaffungDatum', e.target.value)} required /></label>
      <label>Anschaffungskosten netto<input value={f.anschaffung} inputMode="decimal" placeholder="z. B. 1.200,00" onChange={(e) => setze('anschaffung', e.target.value)} required /></label>
      <label>Nutzungsdauer (Monate)<input value={f.nutzungsdauer} inputMode="numeric" onChange={(e) => setze('nutzungsdauer', e.target.value)} required /></label>
      <label>Methode
        <select value={f.methode} onChange={(e) => setze('methode', e.target.value as Anlage['methode'])}>
          <option value="linear">linear, monatsgenau</option>
          <option value="gwg_sofort">GWG, Sofortabschreibung (bis 800 € netto)</option>
        </select>
      </label>
      <label>Restwert<input value={f.restwert} inputMode="decimal" onChange={(e) => setze('restwert', e.target.value)} /></label>
      <label>Abgangsdatum<input type="date" value={f.abgangDatum} onChange={(e) => setze('abgangDatum', e.target.value)} /></label>
      <label>Altanlage: Buchwert zum 01.01.<input value={f.buchwertStart} inputMode="decimal" placeholder="leer = normale Anlage" onChange={(e) => setze('buchwertStart', e.target.value)} /></label>
      <label>Altanlage: Jahr<input value={f.buchwertStartJahr} inputMode="numeric" placeholder="z. B. 2025" onChange={(e) => setze('buchwertStartJahr', e.target.value)} /></label>
      {fehler && <p className="voll fehler">{fehler}</p>}
      <div className="voll aktionen">
        <button type="submit" disabled={laeuft}>Anlage speichern</button>
        {onAbbrechen && <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>}
      </div>
    </form>
  );
}
