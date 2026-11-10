import type { Buchung, BuchungEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, apiUpload } from '../api/client';
import { BUCHUNGS_KEYS, useKonten, useVorlagen } from '../api/hooks';
import { useProjekte } from '../api/projekte';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';
import { BuchungsMaske } from './BuchungsMaske';
import type { BuchungVorbelegung } from './buchungHelfer';
import { Icon } from './shell/Icon';
import { StatusText } from './ui/Chip';
import { Schublade } from './ui/Schublade';

interface Props {
  offen: boolean;
  onSchliessen: () => void;
  vorbelegung?: BuchungVorbelegung | null;
  /** Überschrift der Schublade, Standard „Neue Buchung“. */
  titel?: string;
  /** Nach dem Buchen (etwa Beleg aus dem Eingang zuordnen); danach schließt die Schublade. Ohne: die Schublade bleibt für die nächste Buchung offen. */
  nachBuchen?: (b: Buchung) => Promise<void>;
}

/** Erfassung einer neuen Buchung von jeder Seite aus. */
export function NeueBuchung({ offen, onSchliessen, vorbelegung = null, titel, nachBuchen }: Props) {
  const { jahr } = useJahr();
  const { data: konten = [] } = useKonten(true);
  const { data: vorlagen = [] } = useVorlagen();
  const { data: projekte = [] } = useProjekte();
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const [zuletzt, setZuletzt] = useState<Buchung | null>(null);
  const [nachFehler, setNachFehler] = useState<string | null>(null);

  const aktualisieren = () => Promise.all(BUCHUNGS_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const schliessen = () => {
    setZuletzt(null);
    setNachFehler(null);
    onSchliessen();
  };

  const speichern = async (eingabe: BuchungEingabe) => {
    const neu = await mitSperrpruefung(() => api<Buchung>('/buchungen', { method: 'POST', json: eingabe }));
    setZuletzt(neu);
    await aktualisieren();
    if (nachBuchen) {
      try {
        await nachBuchen(neu);
        schliessen();
      } catch (e) {
        setNachFehler(`${neu.belegnummer} gebucht, aber der Beleg wurde nicht zugeordnet: ${e instanceof Error ? e.message : 'Fehler'}`);
      }
    }
    return neu;
  };

  const belegAnhaengen = async (buchungId: number, datei: File) => {
    const formular = new FormData();
    formular.append('datei', datei);
    await apiUpload(`/buchungen/${buchungId}/belege`, formular);
    await aktualisieren();
  };

  const hinweis = nachFehler ? <StatusText ton="fehler">{nachFehler}</StatusText> : zuletzt && (
    <span className="gebucht-hinweis">
      <Icon name="ok" groesse={16} /> {zuletzt.belegnummer} gebucht · <Link to={`/buchen?beleg=${zuletzt.id}`} onClick={schliessen}>Im Journal anzeigen</Link>
    </span>
  );

  return (
    <Schublade titel={titel ?? 'Neue Buchung'} offen={offen} onSchliessen={schliessen} breit>
      {/* Mit nachBuchen kommt der Beleg aus dem Eingang; das Dateifeld der Maske entfällt. Nach einem Fehler beim Zuordnen ist „Buchen“ gesperrt: die Buchung existiert schon. */}
      <BuchungsMaske key={`${jahr}-${JSON.stringify(vorbelegung)}`} konten={konten} jahr={jahr} vorlagen={vorlagen} projekte={projekte} vorbelegung={vorbelegung} onSpeichern={speichern} onBelegAnhaengen={nachBuchen ? undefined : belegAnhaengen} onAbbrechen={schliessen} hinweis={hinweis} gesperrt={nachFehler !== null} />
    </Schublade>
  );
}
