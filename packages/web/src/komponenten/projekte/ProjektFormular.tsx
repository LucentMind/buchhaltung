import { feldFehler, ProjektEingabeSchema, type Projekt, type ProjektEingabe, type ProjektStatus } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';
import { Feld, useFeldPruefung } from '../ui/Feld';
import { STATUS_NAMEN } from './projektHelfer';

type Entwurf = { name: string; kuerzel: string; ton: number; beschreibung: string; status: ProjektStatus; startDatum: string; endeDatum: string | null };
const ausProjekt = (p: Projekt | null): Entwurf =>
  p ? { name: p.name, kuerzel: p.kuerzel, ton: p.ton, beschreibung: p.beschreibung, status: p.status, startDatum: p.startDatum, endeDatum: p.endeDatum }
    : { name: '', kuerzel: '', ton: 1, beschreibung: '', status: 'aktiv', startDatum: '', endeDatum: null };

export function ProjektFormular({ start, onSpeichern, onAbbrechen }: { start: Projekt | null; onSpeichern: (e: ProjektEingabe) => Promise<void>; onAbbrechen: () => void }) {
  const [f, setF] = useState<Entwurf>(() => ausProjekt(start));
  const [fehler, setFehler] = useState<string | null>(null);
  const bereinigt: ProjektEingabe = { ...f, name: f.name.trim(), kuerzel: f.kuerzel.trim(), beschreibung: f.beschreibung.trim() };
  const p = useFeldPruefung(feldFehler(ProjektEingabeSchema, bereinigt));
  const setze = <K extends keyof Entwurf>(k: K, v: Entwurf[K]) => setF((x) => ({ ...x, [k]: v }));

  const absenden = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFehler(null);
    if (!p.freigeben(e.currentTarget)) return;
    try {
      await onSpeichern(bereinigt);
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    }
  };

  return (
    <form className="maske einspaltig" noValidate onSubmit={absenden}>
      <Feld pruefung={p} name="name" label="Name"><input {...p.eingabe('name')} value={f.name} onChange={(e) => setze('name', e.target.value)} maxLength={100} /></Feld>
      <Feld pruefung={p} name="kuerzel" label="Kürzel"><input {...p.eingabe('kuerzel')} value={f.kuerzel} onChange={(e) => setze('kuerzel', e.target.value.toUpperCase())} /></Feld>
      <fieldset className="farbwahl">
        <legend>Farbe</legend>
        {[1, 2, 3, 4].map((t) => (
          <label key={t} className="farbwahl-punkt">
            <input type="radio" name="ton" aria-label={`Farbe ${t}`} checked={f.ton === t} onChange={() => setze('ton', t)} />
            <span className={`projekt-punkt ton-${t}`} aria-hidden="true" />
          </label>
        ))}
      </fieldset>
      <Feld pruefung={p} name="startDatum" label="Start"><input {...p.eingabe('startDatum')} type="date" value={f.startDatum} onChange={(e) => setze('startDatum', e.target.value)} /></Feld>
      <Feld pruefung={p} name="endeDatum" label="Ende"><input {...p.eingabe('endeDatum')} type="date" value={f.endeDatum ?? ''} onChange={(e) => setze('endeDatum', e.target.value || null)} /></Feld>
      <label>Status
        <select value={f.status} onChange={(e) => setze('status', e.target.value as ProjektStatus)}>
          {(Object.keys(STATUS_NAMEN) as ProjektStatus[]).map((s) => <option key={s} value={s}>{STATUS_NAMEN[s]}</option>)}
        </select>
      </label>
      <label>Beschreibung<textarea value={f.beschreibung} onChange={(e) => setze('beschreibung', e.target.value)} rows={3} maxLength={2000} /></label>
      {fehler && <p className="fehler" role="alert">{fehler}</p>}
      <div className="aktionen">
        <button type="submit">Speichern</button>
        <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>
      </div>
    </form>
  );
}
