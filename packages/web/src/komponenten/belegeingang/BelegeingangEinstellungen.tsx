import { MODELLE, type BelegeingangModus, type Modell } from '@buchhaltung/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { belegeingangApi, useBelegeingang } from '../../api/belegeingang';
import { Feld, useFeldPruefung } from '../ui/Feld';
import { usd } from './belegeingangHelfer';

const MODELL_NAMEN: Record<Modell, string> = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5' };

export function BelegeingangEinstellungen() {
  const queryClient = useQueryClient();
  const { data: einst } = useQuery({ queryKey: ['belegeingang-einstellungen'], queryFn: belegeingangApi.einstellungen });
  const { data: liste } = useBelegeingang();
  const [modus, setModus] = useState<BelegeingangModus>('manuell');
  const [deckel, setDeckel] = useState('2');
  const [modell, setModell] = useState<Modell>('claude-sonnet-5-5');
  const [meldung, setMeldung] = useState<string | null>(null);
  useEffect(() => {
    if (!einst) return;
    setModus(einst.modus);
    setDeckel(String(einst.deckelUsd).replace('.', ','));
    setModell(einst.modell);
  }, [einst]);

  const deckelUsd = deckel.trim() === '' ? Number.NaN : Number(deckel.trim().replace(',', '.'));
  const p = useFeldPruefung({ deckel: !Number.isFinite(deckelUsd) || deckelUsd < 0 ? 'Monatsdeckel als Zahl in USD angeben' : deckelUsd > 1000 ? 'Höchstens 1000' : undefined });

  const speichern = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setMeldung(null);
    if (!p.freigeben(e.currentTarget)) return;
    try {
      await belegeingangApi.einstellungenSpeichern({ modus, deckelUsd, modell });
      await queryClient.invalidateQueries({ queryKey: ['belegeingang-einstellungen'] });
      await queryClient.invalidateQueries({ queryKey: ['belegeingang'] });
      setMeldung('Gespeichert.');
    } catch (err) {
      setMeldung(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    }
  };

  return (
    <div>
      <p>
        Belege ohne lesbaren Text (Scans, Fotos) kann Claude auslesen. Das nutzt dieselbe Anmeldung wie der Assistent und zählt auf den Monatsdeckel dieser Seite, nicht auf das Budget einer Unterhaltung.
        {liste && <> Kosten bisher: <strong>{usd(liste.kostenMonatUsd)} in diesem Monat</strong> (Schätzung des SDK).</>}
      </p>
      <form className="maske" noValidate onSubmit={speichern}>
        <fieldset className="voll" role="radiogroup" aria-label="Lesen mit Claude">
          <label><input type="radio" name="modus" checked={modus === 'manuell'} onChange={() => setModus('manuell')} /> manuell: nur per Knopf „Mit Claude lesen“</label>
          <label><input type="radio" name="modus" checked={modus === 'automatisch'} onChange={() => setModus('automatisch')} /> automatisch: nicht erkannte Belege sofort lesen, bis der Monatsdeckel erreicht ist</label>
        </fieldset>
        <Feld pruefung={p} name="deckel" label="Monatsdeckel (USD)"><input {...p.eingabe('deckel')} aria-label="Monatsdeckel (USD)" value={deckel} onChange={(e) => setDeckel(e.target.value)} inputMode="decimal" /></Feld>
        <label>Modell<select aria-label="Modell" value={modell} onChange={(e) => setModell(e.target.value as Modell)}>{MODELLE.map((m) => <option key={m} value={m}>{MODELL_NAMEN[m]}</option>)}</select></label>
        <div className="voll"><button type="submit">Speichern</button></div>
      </form>
      {meldung && <p className="hinweis">{meldung}</p>}
    </div>
  );
}
