import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { useSkr03Suche } from '../api/hooks';

export function Skr03Uebernahme() {
  const [suche, setSuche] = useState('');
  const [meldung, setMeldung] = useState<string | null>(null);
  const { data: treffer = [], isFetching } = useSkr03Suche(suche);
  const queryClient = useQueryClient();

  const uebernehmen = async (nummer: string) => {
    setMeldung(null);
    try {
      await api(`/skr03/${nummer}`, { method: 'POST' });
      setMeldung(`Konto ${nummer} angelegt.`);
      await Promise.all(['konten', 'skr03', 'ebilanz'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : 'Anlegen fehlgeschlagen');
    }
  };

  return (
    <div>
      <label>Suche (Nummer oder Bezeichnung) <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="z. B. 4930 oder Bürobedarf" /></label>
      {meldung && <p>{meldung}</p>}
      {isFetching && <p>Suche …</p>}
      {treffer.length > 0 && (
        <table>
          <thead><tr><th>Konto</th><th>Bezeichnung</th><th>Typ (Vorschlag)</th><th>E-Bilanz (Vorschlag)</th><th></th></tr></thead>
          <tbody>
            {treffer.map((k) => (
              <tr key={k.nummer}>
                <td>{k.nummer}</td><td>{k.name}</td><td>{k.typVorschlag}</td><td><code>{k.taxonomieVorschlag ?? '–'}</code></td>
                <td>{k.angelegt ? 'angelegt' : <button type="button" onClick={() => uebernehmen(k.nummer)}>Übernehmen</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
