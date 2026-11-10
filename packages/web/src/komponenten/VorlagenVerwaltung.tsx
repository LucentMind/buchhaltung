import { STEUERSCHLUESSEL, VorlageEingabeSchema, feldFehler, type Konto, type Projekt, type SteuerschluesselCode, type Vorlage, type VorlageEingabe } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';
import { ProjektOptionen, projektWert } from './projekte/ProjektWahl';
import { Feld, useFeldPruefung } from './ui/Feld';

interface Props {
  konten: Konto[];
  vorlagen: Vorlage[];
  projekte?: Projekt[];
  onSpeichern: (id: number | null, e: VorlageEingabe) => Promise<void>;
  onLoeschen: (id: number) => Promise<void>;
}

const leer = (): VorlageEingabe => ({ name: '', textMuster: '', gegenkonto: '', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: null, projektId: null });

export function VorlagenVerwaltung({ konten, vorlagen, projekte = [], onSpeichern, onLoeschen }: Props) {
  const [id, setId] = useState<number | null>(null);
  const [f, setF] = useState<VorlageEingabe>(leer);
  const [fehler, setFehler] = useState<string | null>(null);
  const setze = <K extends keyof VorlageEingabe>(k: K, v: VorlageEingabe[K]) => setF((alt) => ({ ...alt, [k]: v }));

  const bereinigt: VorlageEingabe = { ...f, name: f.name.trim(), textMuster: f.textMuster.trim(), importRegex: f.importRegex?.trim() ? f.importRegex.trim() : null };
  const p = useFeldPruefung({
    ...feldFehler(VorlageEingabeSchema, bereinigt),
    ...(bereinigt.name ? {} : { name: 'Name fehlt' }),
    ...(f.gegenkonto ? {} : { gegenkonto: 'Gegenkonto wählen' }),
  });

  const bearbeiten = (v: Vorlage) => {
    p.zuruecksetzen();
    setId(v.id);
    setF({ name: v.name, textMuster: v.textMuster, gegenkonto: v.gegenkonto, finanzkonto: v.finanzkonto, richtung: v.richtung, steuerschluessel: v.steuerschluessel, importRegex: v.importRegex, projektId: v.projektId });
  };

  const absenden = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFehler(null);
    if (!p.freigeben(e.currentTarget)) return;
    try {
      await onSpeichern(id, bereinigt);
      setId(null);
      setF(leer());
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    }
  };

  return (
    <div>
      <table>
        <thead><tr><th>Name</th><th>Text</th><th>Gegenkonto</th><th>Finanzkonto</th><th>Richtung</th><th>Steuer</th><th>Import-Regex</th><th></th></tr></thead>
        <tbody>
          {vorlagen.map((v) => (
            <tr key={v.id}>
              <td>{v.name}</td><td>{v.textMuster}</td><td>{v.gegenkonto} {v.gegenkontoName}</td><td>{v.finanzkonto}</td><td>{v.richtung}</td><td>{v.steuerschluessel}</td><td><code>{v.importRegex ?? ''}</code></td>
              <td>
                <button type="button" className="sekundaer" aria-label={`${v.name} bearbeiten`} onClick={() => bearbeiten(v)}>Bearbeiten</button>{' '}
                <button type="button" className="gefahr" aria-label={`${v.name} löschen`} onClick={() => onLoeschen(v.id)}>Löschen</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="maske" noValidate onSubmit={absenden}>
        <Feld pruefung={p} name="name" label="Name"><input {...p.eingabe('name')} value={f.name} onChange={(e) => setze('name', e.target.value)} required maxLength={100} /></Feld>
        <Feld pruefung={p} name="textMuster" label="Textvorschlag"><input {...p.eingabe('textMuster')} value={f.textMuster} onChange={(e) => setze('textMuster', e.target.value)} maxLength={200} /></Feld>
        <Feld pruefung={p} name="gegenkonto" label="Gegenkonto">
          <select {...p.eingabe('gegenkonto')} value={f.gegenkonto} onChange={(e) => setze('gegenkonto', e.target.value)} required>
            <option value="">– wählen –</option>
            {konten.filter((k) => k.typ !== 'steuer').map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
          </select>
        </Feld>
        <label>Finanzkonto
          <select value={f.finanzkonto} onChange={(e) => setze('finanzkonto', e.target.value)}>
            {konten.filter((k) => ['1000', '1200', '1360'].includes(k.nummer)).map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
          </select>
        </label>
        <label>Richtung
          <select value={f.richtung} onChange={(e) => setze('richtung', e.target.value as 'ausgabe' | 'einnahme')}>
            <option value="ausgabe">Ausgabe</option>
            <option value="einnahme">Einnahme</option>
          </select>
        </label>
        <label>Steuerschlüssel
          <select value={f.steuerschluessel} onChange={(e) => setze('steuerschluessel', e.target.value as SteuerschluesselCode)}>
            {STEUERSCHLUESSEL.filter((s) => !s.nurRechnung).map((s) => <option key={s.code} value={s.code}>{s.bezeichnung}</option>)}
          </select>
        </label>
        {projekte.length > 0 && (
          <label>Projekt
            <select value={f.projektId ?? ''} onChange={(e) => setze('projektId', projektWert(e.target.value))}>
              <ProjektOptionen projekte={projekte} aktuell={f.projektId ?? null} />
            </select>
          </label>
        )}
        <Feld pruefung={p} name="importRegex" label="Import-Regex" className="voll"><input {...p.eingabe('importRegex')} value={f.importRegex ?? ''} placeholder="z. B. bankgeb|entgelt" onChange={(e) => setze('importRegex', e.target.value)} /></Feld>
        {fehler && <p className="voll fehler">{fehler}</p>}
        <div className="voll aktionen">
          <button type="submit">Vorlage speichern</button>
          {id !== null && <button type="button" className="sekundaer" onClick={() => { setId(null); setF(leer()); p.zuruecksetzen(); }}>Abbrechen</button>}
        </div>
      </form>
    </div>
  );
}
