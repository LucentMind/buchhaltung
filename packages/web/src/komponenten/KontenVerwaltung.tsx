import { KATEGORIEN, kontoTypVorschlag, type Kategorie, type KontoKategorieZeile, type Konto, type KontoEingabe, type KontoTyp } from '@buchhaltung/shared';
import { useCallback, useState, type FormEvent } from 'react';
import { KONTOTYP_NAMEN } from './anzeige';
import { Icon } from './shell/Icon';
import { Skr03Uebernahme } from './Skr03Uebernahme';
import { Chip, StatusText } from './ui/Chip';
import { Feld, useFeldPruefung } from './ui/Feld';
import { Schublade } from './ui/Schublade';

interface Props {
  konten: Konto[];
  /** neu = true legt an, sonst wird das Konto mit derselben Nummer geändert; ein Fehler wird angezeigt. */
  onSpeichern: (neu: boolean, e: KontoEingabe) => Promise<void>;
  kategorien?: KontoKategorieZeile[];
  onKategorie?: (konto: string, kategorie: Kategorie | null) => Promise<void>;
}

export { KONTOTYP_NAMEN };

type TypFilter = KontoTyp | 'alle' | 'inaktiv';

const leer = (): KontoEingabe => ({ nummer: '', name: '', typ: 'aufwand', taxonomiePosition: null, aktiv: true });
const ausKonto = (k: Konto): KontoEingabe => ({ nummer: k.nummer, name: k.name, typ: k.typ, taxonomiePosition: k.taxonomiePosition, aktiv: k.aktiv });

export function KontenVerwaltung({ konten, onSpeichern, kategorien = [], onKategorie }: Props) {
  const kategorieVon = new Map(kategorien.map((k) => [k.konto, k]));
  const [f, setF] = useState<KontoEingabe>(leer);
  const [bearbeite, setBearbeite] = useState(false);
  const [typGewaehlt, setTypGewaehlt] = useState(false);
  const [suche, setSuche] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [schublade, setSchublade] = useState<'konto' | 'skr03' | null>(null);
  const [typFilter, setTypFilter] = useState<TypFilter>('alle');

  const nummerText = f.nummer.trim();
  const p = useFeldPruefung({
    nummer: !/^\d{4}$/.test(nummerText) ? 'Kontonummer muss vierstellig sein' : !bearbeite && konten.some((k) => k.nummer === nummerText) ? `Konto ${nummerText} existiert bereits` : undefined,
    name: f.name.trim() ? undefined : 'Bezeichnung fehlt',
  });
  const { zuruecksetzen: hinweiseZuruecksetzen } = p;

  const nummerAendern = (nummer: string) =>
    setF((alt) => ({ ...alt, nummer, typ: !typGewaehlt && /^\d{4}$/.test(nummer) ? kontoTypVorschlag(nummer) : alt.typ }));

  const speichere = async (neu: boolean, e: KontoEingabe): Promise<boolean> => {
    setFehler(null);
    try {
      await onSpeichern(neu, e);
      return true;
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
      return false;
    }
  };

  const zuruecksetzen = () => {
    setF(leer());
    setBearbeite(false);
    setTypGewaehlt(false);
    hinweiseZuruecksetzen();
  };
  const schliessen = useCallback(() => {
    setSchublade(null);
    setF(leer());
    setBearbeite(false);
    setTypGewaehlt(false);
    setFehler(null);
    hinweiseZuruecksetzen();
  }, [hinweiseZuruecksetzen]);

  const absenden = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    setFehler(null);
    if (!p.freigeben(ev.currentTarget)) return;
    if (await speichere(!bearbeite, { ...f, nummer: nummerText, name: f.name.trim() })) schliessen();
  };

  const bearbeiten = (k: Konto) => {
    setF(ausKonto(k));
    setBearbeite(true);
    setTypGewaehlt(true);
    setFehler(null);
    hinweiseZuruecksetzen();
    setSchublade('konto');
  };

  const s = suche.trim().toLowerCase();
  const anzahl = (t: KontoTyp) => konten.filter((k) => k.typ === t).length;
  const inaktiv = konten.filter((k) => !k.aktiv).length;
  // Ein Filter ohne Konten (Chip verschwunden) gilt nicht mehr: zurück auf „alle“.
  const filter: TypFilter = (typFilter === 'inaktiv' && inaktiv === 0) || (typFilter !== 'alle' && typFilter !== 'inaktiv' && anzahl(typFilter) === 0) ? 'alle' : typFilter;
  const gefiltert = konten.filter((k) => (filter === 'alle' || (filter === 'inaktiv' ? !k.aktiv : k.typ === filter)) && (!s || k.nummer.startsWith(s) || k.name.toLowerCase().includes(s)));

  return (
    <div>
      <div className="filterleiste">
        <button type="button" className="filter-chip" aria-pressed={filter === 'alle'} onClick={() => setTypFilter('alle')}>alle · {konten.length}</button>
        {(Object.keys(KONTOTYP_NAMEN) as KontoTyp[]).filter((t) => anzahl(t) > 0).map((t) => (
          <button key={t} type="button" className="filter-chip" aria-pressed={filter === t} onClick={() => setTypFilter(t)}>{KONTOTYP_NAMEN[t]} · {anzahl(t)}</button>
        ))}
        {inaktiv > 0 && <button type="button" className="filter-chip" aria-pressed={filter === 'inaktiv'} onClick={() => setTypFilter('inaktiv')}>inaktiv · {inaktiv}</button>}
      </div>
      <div className="filterleiste">
        <label className="suchfeld"><Icon name="suche" groesse={15} /><input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Nummer oder Bezeichnung" aria-label="Konten suchen" /></label>
        <span className="leise">{gefiltert.length} {gefiltert.length === 1 ? 'Konto' : 'Konten'}</span>
        <span className="filter-rechts">
          <button type="button" className="sekundaer" onClick={() => setSchublade('skr03')}>Aus SKR03 übernehmen</button>
          <button type="button" onClick={() => { zuruecksetzen(); setFehler(null); setSchublade('konto'); }}>Neues Konto</button>
        </span>
      </div>
      {fehler && schublade === null && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
      <div className="karte ohne-rand-innen tabelle-rahmen">
        <table>
          <thead><tr><th scope="col">Konto</th><th scope="col">Bezeichnung</th><th scope="col">Typ</th>{onKategorie && <th scope="col">Kategorie</th>}<th scope="col">Status</th><th scope="col"><span className="unsichtbar">Bearbeiten</span></th></tr></thead>
          <tbody>
            {gefiltert.map((k) => (
              <tr key={k.nummer} className={k.aktiv ? undefined : 'inaktiv'}>
                <td className="mono">{k.nummer}</td>
                <td>{k.name}</td>
                <td><Chip>{KONTOTYP_NAMEN[k.typ]}</Chip></td>
                {onKategorie && (
                  <td>
                    {kategorieVon.has(k.nummer) && (
                      <select aria-label={`Kategorie ${k.nummer}`} value={kategorieVon.get(k.nummer)!.kategorie} onChange={(e) => void onKategorie(k.nummer, e.target.value as Kategorie)}>
                        {KATEGORIEN.map((x) => <option key={x.schluessel} value={x.schluessel}>{x.name}{x.schluessel === kategorieVon.get(k.nummer)!.standard ? ' (Standard)' : ''}</option>)}
                      </select>
                    )}
                  </td>
                )}
                <td>
                  <span className="schalter-zeile">
                    <button type="button" role="switch" aria-checked={k.aktiv} aria-label={`${k.nummer} aktiv`} className="schalter" onClick={() => speichere(false, { ...ausKonto(k), aktiv: !k.aktiv })}><span className="schalter-knopf" aria-hidden="true" /></button>
                    <span className="leise">{k.aktiv ? 'aktiv' : 'inaktiv'}</span>
                  </span>
                </td>
                <td className="zahl"><button type="button" className="icon" aria-label={`${k.nummer} bearbeiten`} onClick={() => bearbeiten(k)}><Icon name="buchen" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Schublade titel={bearbeite ? `Konto ${f.nummer} bearbeiten` : 'Neues Konto'} offen={schublade === 'konto'} onSchliessen={schliessen}>
        <form className="maske einspaltig" noValidate onSubmit={absenden}>
          <Feld pruefung={p} name="nummer" label="Kontonummer"><input {...p.eingabe('nummer')} value={f.nummer} onChange={(e) => nummerAendern(e.target.value)} readOnly={bearbeite} inputMode="numeric" maxLength={4} required /></Feld>
          <Feld pruefung={p} name="name" label="Bezeichnung"><input {...p.eingabe('name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={200} required /></Feld>
          <label>Kontotyp
            <select value={f.typ} onChange={(e) => { setTypGewaehlt(true); setF({ ...f, typ: e.target.value as KontoTyp }); }}>
              {Object.entries(KONTOTYP_NAMEN).map(([typ, name]) => <option key={typ} value={typ}>{name}</option>)}
            </select>
          </label>
          <p className="leise">Der Kontotyp lässt sich nur ändern, solange keine Buchungen auf dem Konto stehen; deaktivierte Konten erscheinen nicht mehr in den Auswahllisten.</p>
          {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
          <div className="aktionen">
            <button type="submit">{bearbeite ? 'Konto speichern' : 'Konto anlegen'}</button>
            <button type="button" className="sekundaer" onClick={schliessen}>Abbrechen</button>
          </div>
        </form>
      </Schublade>
      <Schublade titel="Konto aus SKR03 übernehmen" offen={schublade === 'skr03'} onSchliessen={schliessen}>
        <Skr03Uebernahme />
      </Schublade>
    </div>
  );
}
