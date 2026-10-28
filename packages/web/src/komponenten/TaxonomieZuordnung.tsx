import type { Konto } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { useEbilanzPruefung, useKonten, useTaxonomieBezeichnungen, useTaxonomieSuche } from '../api/hooks';
import { saldoSH } from './anzeige';
import { StatusText } from './ui/Chip';

function PositionWaehlen({ version, onWahl, onAbbrechen }: { version: string; onWahl: (name: string) => void; onAbbrechen: () => void }) {
  const [suche, setSuche] = useState('');
  const { data: treffer = [] } = useTaxonomieSuche(version, suche);
  return (
    <div>
      <input autoFocus placeholder="Position suchen (Name oder Bezeichnung)" value={suche} onChange={(e) => setSuche(e.target.value)} />{' '}
      <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>
      <ul className="belege">
        {treffer.map((p) => (
          <li key={p.name}><button type="button" className="sekundaer" onClick={() => onWahl(p.name)}>Wählen</button> <code>{p.name}</code> {p.bezeichnung}{p.kennzeichen ? ` (${p.kennzeichen})` : ''}</li>
        ))}
      </ul>
    </div>
  );
}

/** Tabelle Konto → E-Bilanz-Position für die Konten mit Saldo im gewählten Jahr (oder alle Konten). */
export function TaxonomieZuordnung({ jahr }: { jahr: number }) {
  const { data: pruefung, isError, error: pruefungFehler } = useEbilanzPruefung(jahr);
  const { data: bezeichnungen } = useTaxonomieBezeichnungen(pruefung?.version);
  const { data: konten = [] } = useKonten(false);
  const [alle, setAlle] = useState(false);
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const queryClient = useQueryClient();
  if (isError) return <p><StatusText ton="fehler">Für {jahr} gibt es noch kein Geschäftsjahr oder die Prüfung ist fehlgeschlagen: {pruefungFehler instanceof Error ? pruefungFehler.message : 'unbekannter Fehler'}</StatusText></p>;
  if (!pruefung) return <p>Lade …</p>;
  const saldo = new Map(pruefung.konten.map((k) => [k.konto, k.saldoCent]));
  const zeilen = konten.filter((k) => k.nummer !== '9990' && (alle || saldo.has(k.nummer)));

  const speichern = async (k: Konto, position: string | null) => {
    setFehler(null);
    try {
      await api(`/konten/${k.nummer}`, { method: 'PUT', json: { nummer: k.nummer, name: k.name, typ: k.typ, taxonomiePosition: position, aktiv: k.aktiv } });
      setBearbeitet(null);
      await Promise.all(['konten', 'ebilanz'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen');
    }
  };

  return (
    <div>
      <p>Taxonomie {pruefung.version} für {jahr}. Steuerkonten mit Haben-Saldo gehen beim Export automatisch auf die sonstigen Verbindlichkeiten.</p>
      <label><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> alle Konten zeigen</label>
      {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
      <div className="karte ohne-rand-innen tabelle-rahmen">
        <table>
          <thead><tr><th scope="col">Konto</th><th scope="col" className="zahl">Saldo {jahr}</th><th scope="col">E-Bilanz-Position</th><th scope="col"><span className="unsichtbar">Aktion</span></th></tr></thead>
          <tbody>
            {zeilen.map((k) => (
              <tr key={k.nummer}>
                <td><span className="konto-nr">{k.nummer}</span>{k.name}</td>
                <td className="zahl">{saldo.has(k.nummer) ? saldoSH(saldo.get(k.nummer)!) : ''}</td>
                <td>
                  {bearbeitet === k.nummer
                    ? <PositionWaehlen version={pruefung.version} onWahl={(p) => speichern(k, p)} onAbbrechen={() => setBearbeitet(null)} />
                    : k.taxonomiePosition
                      ? <><span>{bezeichnungen?.[k.taxonomiePosition] ?? k.taxonomiePosition}</span><div className="mono klein leise umbruch">{k.taxonomiePosition}</div></>
                      : <StatusText ton={saldo.has(k.nummer) ? 'fehler' : 'neutral'}>keine Position</StatusText>}
                </td>
                <td className="zahl">{bearbeitet !== k.nummer && <button type="button" className="text" onClick={() => setBearbeitet(k.nummer)}>ändern</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
