import type { AgentAnhang, AgentNachricht, AgentStatus, AgentUnterhaltung, FreigabeAnfrage, FreigabeAntwort, Modell, Rueckfrage, Seitenkontext } from '@buchhaltung/shared';
import { api, apiUpload } from './client';

export interface UnterhaltungDetail { unterhaltung: AgentUnterhaltung; nachrichten: AgentNachricht[]; anhaenge: AgentAnhang[]; offeneAnfragen: (FreigabeAnfrage | Rueckfrage)[]; status: string }
export interface AgentEinstellungen { modell: Modell; budgetUsd: number }

export const agentApi = {
  status: () => api<AgentStatus & { arbeitsordnerBytes: number; unterhaltungen: number }>('/agent/status'),
  einstellungen: () => api<AgentEinstellungen>('/agent/einstellungen'),
  einstellungenSpeichern: (e: AgentEinstellungen) => api<AgentEinstellungen>('/agent/einstellungen', { method: 'PUT', json: e }),
  aufraeumen: (aelterAlsTage: number) => api<{ geloescht: number }>('/agent/aufraeumen', { method: 'POST', json: { aelterAlsTage } }),
  unterhaltungen: () => api<AgentUnterhaltung[]>('/agent/unterhaltungen'),
  anlegen: (modell?: Modell) => api<AgentUnterhaltung>('/agent/unterhaltungen', { method: 'POST', json: modell ? { modell } : {} }),
  hole: (id: number) => api<UnterhaltungDetail>(`/agent/unterhaltungen/${id}`),
  aendern: (id: number, patch: { titel?: string; modell?: Modell; budgetUsd?: number }) => api<AgentUnterhaltung>(`/agent/unterhaltungen/${id}`, { method: 'PATCH', json: patch }),
  loeschen: (id: number) => api<void>(`/agent/unterhaltungen/${id}`, { method: 'DELETE' }),
  senden: (id: number, text: string, anhangIds: number[], kontext: Seitenkontext) => api<{ ok: true }>(`/agent/unterhaltungen/${id}/nachrichten`, { method: 'POST', json: { text, anhangIds, kontext } }),
  anhangHochladen: (id: number, datei: File) => {
    const f = new FormData();
    f.append('datei', datei);
    return apiUpload<AgentAnhang>(`/agent/unterhaltungen/${id}/anhaenge`, f);
  },
  freigeben: (id: number, anfrageId: string, antwort: FreigabeAntwort) => api<void>(`/agent/unterhaltungen/${id}/freigaben/${encodeURIComponent(anfrageId)}`, { method: 'POST', json: antwort }),
  unterbrechen: (id: number) => api<void>(`/agent/unterhaltungen/${id}/unterbrechen`, { method: 'POST', json: {} }),
};
