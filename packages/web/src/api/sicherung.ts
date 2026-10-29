import type { ArchivInfo, ArchivPruefung, PruefErgebnis, SicherungLauf, SicherungStatus, WiederherstellungVorschau } from '@buchhaltung/shared';
import { useQuery } from '@tanstack/react-query';
import { api, apiUpload } from './client';

export const sicherungApi = {
  status: () => api<SicherungStatus>('/sicherung/status'),
  zielordnerSetzen: (zielordner: string) => api<SicherungStatus>('/sicherung/einstellungen', { method: 'PUT', json: { zielordner } }),
  sichern: () => api<SicherungLauf>('/sicherung', { method: 'POST', json: {} }),
  archive: () => api<ArchivInfo[]>('/sicherung/archive'),
  archivPruefen: (name: string) => api<ArchivPruefung>(`/sicherung/archive/${encodeURIComponent(name)}/pruefen`, { method: 'POST', json: {} }),
  pruefen: () => api<PruefErgebnis>('/sicherung/pruefung', { method: 'POST', json: {} }),
  verwaisteEntfernen: () => api<{ entfernt: number }>('/sicherung/verwaiste-belege', { method: 'POST', json: {} }),
  vorbereiten: (archiv: string) => api<WiederherstellungVorschau>('/sicherung/wiederherstellung', { method: 'POST', json: { archiv } }),
  vorbereitenUpload: (datei: File) => {
    const formular = new FormData();
    formular.append('datei', datei);
    return apiUpload<WiederherstellungVorschau>('/sicherung/wiederherstellung', formular);
  },
  ausfuehren: (id: string, bestaetigung: string) => api<SicherungStatus>(`/sicherung/wiederherstellung/${id}/ausfuehren`, { method: 'POST', json: { bestaetigung } }),
  verwerfen: (id: string) => api<void>(`/sicherung/wiederherstellung/${id}`, { method: 'DELETE' }),
};

export const useSicherungStatus = () => useQuery({ queryKey: ['sicherung-status'], queryFn: sicherungApi.status });
export const useSicherungsArchive = (aktiv: boolean) => useQuery({ queryKey: ['sicherung-archive'], queryFn: sicherungApi.archive, enabled: aktiv });
