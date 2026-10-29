import type { Buchung, BuchungEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, apiUpload } from '../api/client';
import { BUCHUNGS_KEYS, useKonten, useVorlagen } from '../api/hooks';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';
import { BuchungsMaske } from './BuchungsMaske';
import type { BuchungVorbelegung } from './buchungHelfer';
import { Icon } from './shell/Icon';
import { Schublade } from './ui/Schublade';

/** Erfassung einer neuen Buchung von jeder Seite aus; die Schublade bleibt nach dem Buchen für die nächste offen. */
export function NeueBuchung({ offen, onSchliessen, vorbelegung = null }: { offen: boolean; onSchliessen: () => void; vorbelegung?: BuchungVorbelegung | null }) {
  const { jahr } = useJahr();
  const { data: konten = [] } = useKonten(true);
  const { data: vorlagen = [] } = useVorlagen();
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const [zuletzt, setZuletzt] = useState<Buchung | null>(null);

  const aktualisieren = () => Promise.all(BUCHUNGS_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const speichern = async (eingabe: BuchungEingabe) => {
    const neu = await mitSperrpruefung(() => api<Buchung>('/buchungen', { method: 'POST', json: eingabe }));
    setZuletzt(neu);
    await aktualisieren();
    return neu;
  };

  const belegAnhaengen = async (buchungId: number, datei: File) => {
    const formular = new FormData();
    formular.append('datei', datei);
    await apiUpload(`/buchungen/${buchungId}/belege`, formular);
    await aktualisieren();
  };

  const schliessen = () => {
    setZuletzt(null);
    onSchliessen();
  };

  const hinweis = zuletzt && (
    <span className="gebucht-hinweis">
      <Icon name="ok" groesse={16} /> {zuletzt.belegnummer} gebucht · <Link to={`/buchen?beleg=${zuletzt.id}`} onClick={schliessen}>Im Journal anzeigen</Link>
    </span>
  );

  return (
    <Schublade titel="Neue Buchung" offen={offen} onSchliessen={schliessen} breit>
      <BuchungsMaske key={`${jahr}-${JSON.stringify(vorbelegung)}`} konten={konten} jahr={jahr} vorlagen={vorlagen} vorbelegung={vorbelegung} onSpeichern={speichern} onBelegAnhaengen={belegAnhaengen} onAbbrechen={schliessen} hinweis={hinweis} />
    </Schublade>
  );
}
