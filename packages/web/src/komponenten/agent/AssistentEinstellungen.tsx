import { MODELLE, type Anmeldequelle, type Modell } from '@buchhaltung/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { agentApi } from '../../api/agent';

const QUELLEN: Record<Anmeldequelle, string> = { unbekannt: 'noch nicht ermittelt (erste Unterhaltung starten)', claude_login: 'Claude-Login', api_key: 'API-Key', auth_token: 'Auth-Token', fehlt: 'keine Anmeldung gefunden' };
/** Nur Namen: Preise ändern sich und stehen nicht fest in der Oberfläche. */
const MODELL_NAMEN: Record<Modell, string> = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5' };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

export function AssistentEinstellungen() {
  const queryClient = useQueryClient();
  const { data: status } = useQuery({ queryKey: ['agent-status'], queryFn: agentApi.status });
  const { data: einst } = useQuery({ queryKey: ['agent-einstellungen'], queryFn: agentApi.einstellungen });
  const [modell, setModell] = useState<Modell>('claude-opus-5-5');
  const [budget, setBudget] = useState('5');
  const [meldung, setMeldung] = useState<string | null>(null);
  useEffect(() => { if (einst) { setModell(einst.modell); setBudget(String(einst.budgetUsd)); } }, [einst]);

  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    setMeldung(null);
    try {
      await agentApi.einstellungenSpeichern({ modell, budgetUsd: Number(budget.replace(',', '.')) });
      await queryClient.invalidateQueries({ queryKey: ['agent-einstellungen'] });
      await queryClient.invalidateQueries({ queryKey: ['agent-status'] });
      setMeldung('Gespeichert.');
    } catch (err) {
      setMeldung(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    }
  };
  const aufraeumen = async () => {
    setMeldung(null);
    try {
      const r = await agentApi.aufraeumen(90);
      await queryClient.invalidateQueries({ queryKey: ['agent-status'] });
      setMeldung(`${r.geloescht} Anhänge gelöscht.`);
    } catch (err) {
      setMeldung(err instanceof Error ? err.message : 'Aufräumen fehlgeschlagen');
    }
  };

  return (
    <div className="agent-einstellungen">
      <p>
        Anmeldung des Agent SDK: <strong>{status ? QUELLEN[status.anmeldequelle] : '…'}</strong>. Das SDK nutzt die Reihenfolge <code>ANTHROPIC_AUTH_TOKEN</code>, <code>ANTHROPIC_API_KEY</code>, <code>CLAUDE_CODE_OAUTH_TOKEN</code>, dann den Login der Claude-Code-Binary.
        Die Anwendung speichert keine Zugangsdaten. Mit Claude-Login zählt der Verbrauch auf das Abo-Kontingent, mit API-Key wird nach Verbrauch abgerechnet.
      </p>
      {status && <p>{status.unterhaltungen} Unterhaltungen · {status.laufendeSitzungen} laufende Sitzungen · Arbeitsordner {mb(status.arbeitsordnerBytes)}</p>}
      <form className="maske" onSubmit={speichern}>
        <label>Standardmodell
          <select aria-label="Standardmodell" value={modell} onChange={(e) => setModell(e.target.value as Modell)}>{MODELLE.map((m) => <option key={m} value={m}>{MODELL_NAMEN[m]}</option>)}</select>
        </label>
        <label>Budget je Unterhaltung (USD)
          <input aria-label="Budget je Unterhaltung (USD)" value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="decimal" />
        </label>
        <div className="voll"><button type="submit">Speichern</button> <button type="button" className="sekundaer" onClick={() => void aufraeumen()}>Anhänge älter als 90 Tage löschen (ohne Belege)</button></div>
      </form>
      {meldung && <p className="hinweis">{meldung}</p>}
    </div>
  );
}
