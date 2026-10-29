import { formatEuro, type BelegEingang, type Buchung } from '@buchhaltung/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import { datumDe } from '../anzeige';
import { buchungsBetrag } from '../buchungHelfer';
import { StatusText } from '../ui/Chip';
import { Schublade } from '../ui/Schublade';

const FINANZKONTEN = ['1000', '1200', '1360'];
/** Betrag der Finanzkonto-Zeile, sonst Summe Soll ohne Steuerzeilen (wie im Journal). */
const betragVon = (b: Buchung): number => b.zeilen.find((z) => FINANZKONTEN.includes(z.konto))?.betragCent ?? buchungsBetrag(b);

/** Suche über alle Jahre; Buchungen ohne Beleg zuerst, gleicher Betrag hervorgehoben. */
export function BuchungWaehlen({ eintrag, onWahl, onSchliessen }: { eintrag: BelegEingang | null; onWahl: (buchungId: number) => Promise<void>; onSchliessen: () => void }) {
  const { data: buchungen = [] } = useQuery({ queryKey: ['buchungen', 'alle'], queryFn: () => api<Buchung[]>('/buchungen'), enabled: eintrag !== null });
  const [suche, setSuche] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const treffer = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return buchungen
      .filter((b) => b.herkunft !== 'abschluss' && b.stornoFuerId === null)
      .filter((b) => !s || b.text.toLowerCase().includes(s) || b.belegnummer.includes(s) || formatEuro(betragVon(b)).includes(s))
      .sort((a, b) => Number((a.belege?.length ?? 0) > 0) - Number((b.belege?.length ?? 0) > 0) || b.datum.localeCompare(a.datum))
      .slice(0, 50);
  }, [buchungen, suche]);
  const waehlen = async (id: number) => {
    setFehler(null);
    try {
      await onWahl(id);
      onSchliessen();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Zuordnen fehlgeschlagen');
    }
  };
  return (
    <Schublade titel={eintrag ? `Buchung für „${eintrag.dateiname}“ wählen` : 'Buchung wählen'} offen={eintrag !== null} onSchliessen={onSchliessen}>
      <label>Suche (Text, Belegnummer, Betrag)<input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} /></label>
      {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
      <ul className="buchung-wahl">
        {treffer.map((b) => {
          const gleich = eintrag?.betragCent !== null && betragVon(b) === eintrag?.betragCent;
          return (
            <li key={b.id} className={gleich ? 'gleicher-betrag' : undefined}>
              <button type="button" className="zeilen-knopf" onClick={() => void waehlen(b.id)}>
                <span className="mono">{b.belegnummer}</span> · {datumDe(b.datum)} · {b.text} · {formatEuro(betragVon(b))}{(b.belege?.length ?? 0) > 0 && ' · 📎'}
              </button>
            </li>
          );
        })}
      </ul>
    </Schublade>
  );
}
