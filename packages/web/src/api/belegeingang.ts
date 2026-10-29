import type { AufnahmeErgebnis, BelegEingang, BelegeingangEinstellungen, BelegeingangListe, BelegFelder, BuchungsvorschlagBeleg, ZuordnenErgebnis } from '@buchhaltung/shared';
import { useQuery } from '@tanstack/react-query';
import { api, apiUpload } from './client';

const formular = (datei: File) => {
  const f = new FormData();
  f.append('datei', datei);
  return f;
};

export const belegeingangApi = {
  liste: () => api<BelegeingangListe>('/belegeingang'),
  hochladen: (datei: File) => apiUpload<AufnahmeErgebnis>('/belegeingang', formular(datei)),
  aufBuchung: (datei: File, buchungId: number) => apiUpload<ZuordnenErgebnis>(`/belegeingang?buchungId=${buchungId}`, formular(datei)),
  aendern: (id: number, felder: BelegFelder) => api<BelegEingang>(`/belegeingang/${id}`, { method: 'PATCH', json: felder }),
  verwerfen: (id: number) => api<{ ok: true }>(`/belegeingang/${id}`, { method: 'DELETE' }),
  lesen: (id: number) => api<BelegEingang>(`/belegeingang/${id}/lesen`, { method: 'POST', json: {} }),
  lesenAlle: () => api<{ anzahl: number }>('/belegeingang/lesen-alle', { method: 'POST', json: {} }),
  zuordnen: (id: number, buchungId: number) => api<ZuordnenErgebnis>(`/belegeingang/${id}/zuordnen`, { method: 'POST', json: { buchungId } }),
  zuordnenSichere: () => api<{ zugeordnet: number }>('/belegeingang/zuordnen-sichere', { method: 'POST', json: {} }),
  buchungsvorschlag: (id: number) => api<BuchungsvorschlagBeleg>(`/belegeingang/${id}/buchungsvorschlag`),
  einstellungen: () => api<BelegeingangEinstellungen>('/belegeingang/einstellungen'),
  einstellungenSpeichern: (e: BelegeingangEinstellungen) => api<BelegeingangEinstellungen>('/belegeingang/einstellungen', { method: 'PUT', json: e }),
};

/** Fragt alle 2 s nach, solange ein Beleg gelesen wird. */
export const useBelegeingang = () =>
  useQuery({ queryKey: ['belegeingang'], queryFn: belegeingangApi.liste, refetchInterval: (q) => (q.state.data?.eintraege.some((e) => e.status === 'wird_gelesen') ? 2000 : false) });
