import type { JahrGesperrtDetails } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiFehler, api } from '../api/client';
import { useGeschaeftsjahre } from '../api/hooks';
import { JahrGesperrtDialog } from '../komponenten/JahrGesperrtDialog';
import { useJahr } from './JahrKontext';

type MitSperrpruefung = <T>(aktion: () => Promise<T>) => Promise<T>;
const SperrContext = createContext<MitSperrpruefung | null>(null);

interface Offen {
  details: JahrGesperrtDetails;
  aktion: () => Promise<unknown>;
  resolve: (wert: unknown) => void;
  reject: (fehler: unknown) => void;
  original: ApiFehler;
}

export function SperrProvider({ children }: { children: ReactNode }) {
  const [offen, setOffenState] = useState<Offen | null>(null);
  const offenRef = useRef<Offen | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { setJahr } = useJahr();
  const { data: jahre = [] } = useGeschaeftsjahre();

  const setOffen = (wert: Offen | null) => {
    offenRef.current = wert;
    setOffenState(wert);
  };

  const mitSperrpruefung = useCallback<MitSperrpruefung>(async (aktion) => {
    try {
      return await aktion();
    } catch (e) {
      if (!(e instanceof ApiFehler) || e.code !== 'JAHR_GESPERRT') throw e;
      if (offenRef.current) throw new ApiFehler(409, 'DIALOG_OFFEN', 'Ein Entsperr-Dialog ist bereits offen');
      const details = e.details as JahrGesperrtDetails;
      return new Promise((resolve, reject) => {
        const neu: Offen = { details, aktion, resolve: resolve as (w: unknown) => void, reject, original: e };
        offenRef.current = neu;
        setFehler(null);
        setOffenState(neu);
      }) as Promise<never>;
    }
  }, []);

  const bestaetigen = async (begruendung: string) => {
    const aktuell = offenRef.current;
    if (!aktuell) return;
    setLaeuft(true);
    try {
      try {
        await api(`/geschaeftsjahre/${aktuell.details.jahr}/entsperren`, { method: 'POST', json: { begruendung, bestaetigung: aktuell.details.jahr } });
      } catch (e) {
        setFehler(e instanceof Error ? e.message : 'Entsperren fehlgeschlagen');
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['geschaeftsjahre'] });
      try {
        const ergebnis = await aktuell.aktion();
        aktuell.resolve(ergebnis);
      } catch (e) {
        aktuell.reject(e);
      }
      setOffen(null);
    } finally {
      setLaeuft(false);
    }
  };

  const abbrechen = () => {
    const aktuell = offenRef.current;
    if (!aktuell) return;
    aktuell.reject(aktuell.original);
    setOffen(null);
  };

  const korrekturImOffenenJahr = () => {
    const gesperrtesJahr = offenRef.current?.details.jahr ?? 0;
    const offeneJahre = jahre.filter((j) => j.status === 'offen').map((j) => j.jahr).sort((a, b) => a - b);
    const ziel = offeneJahre.find((j) => j > gesperrtesJahr) ?? offeneJahre[0] ?? new Date().getFullYear();
    abbrechen();
    setJahr(ziel);
    navigate('/buchen');
  };

  return (
    <SperrContext.Provider value={mitSperrpruefung}>
      {children}
      {offen && (
        <JahrGesperrtDialog details={offen.details} onBestaetigen={bestaetigen} onAbbrechen={abbrechen} onKorrekturImOffenenJahr={korrekturImOffenenJahr} laeuft={laeuft} fehler={fehler} />
      )}
    </SperrContext.Provider>
  );
}

export function useMitSperrpruefung(): MitSperrpruefung {
  const f = useContext(SperrContext);
  if (!f) throw new Error('useMitSperrpruefung außerhalb von SperrProvider');
  return f;
}
