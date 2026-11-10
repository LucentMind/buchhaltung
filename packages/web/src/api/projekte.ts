import type {
  AfaUmhaengenErgebnis, AuswertungModus, Buchung, Kategorie, KontoKategorieZeile, Projekt, ProjektDetail, ProjektEingabe, ProjektEinstellung, ProjektVergleich, SammelErgebnis, SammelZuordnung,
} from '@buchhaltung/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './client';

/** Nach jeder Zuordnung neu laden: Projektrechnung und Journal. */
export const PROJEKT_KEYS = ['projekte', 'projektauswertung', 'projektdetail', 'konto-kategorien', 'projekt-einstellung', 'projekt-buchungen', 'buchungen', 'anlagen', 'rechnungen', 'rechnung'] as const;

/** Nach Änderungen an Zuordnungen oder Kategorien neu laden: Projektrechnung. */
export const PROJEKT_AUSWERTUNG_KEYS = ['projektauswertung', 'projektdetail'] as const;

export const projekteApi = {
  liste: () => api<Projekt[]>('/projekte'),
  anlegen: (e: ProjektEingabe) => api<Projekt>('/projekte', { method: 'POST', json: e }),
  aendern: (id: number, e: ProjektEingabe) => api<Projekt>(`/projekte/${id}`, { method: 'PUT', json: e }),
  loeschen: (id: number) => api<void>(`/projekte/${id}`, { method: 'DELETE' }),
  umhaengen: (buchungId: number, projektId: number | null) => api<{ buchungId: number; projektId: number | null }>(`/buchungen/${buchungId}/projekt`, { method: 'PUT', json: { projektId } }),
  sammel: (e: SammelZuordnung) => api<SammelErgebnis>('/projekte/zuordnen', { method: 'POST', json: e }),
  anlageProjekt: (anlageId: number, projektId: number | null) => api<unknown>(`/anlagen/${anlageId}/projekt`, { method: 'PUT', json: { projektId } }),
  vergleich: (jahr: number, modus: AuswertungModus) => api<ProjektVergleich>(`/projekte/auswertung?jahr=${jahr}&modus=${modus}`),
  detail: (id: number, jahr: number, modus: AuswertungModus) => api<ProjektDetail>(`/projekte/${id}/auswertung?jahr=${jahr}&modus=${modus}`),
  afaUmhaengen: (id: number, jahr: number) => api<AfaUmhaengenErgebnis>(`/projekte/${id}/afa-umhaengen`, { method: 'POST', json: { jahr } }),
  kategorien: () => api<KontoKategorieZeile[]>('/konten/kategorien'),
  kategorieSetzen: (konto: string, kategorie: Kategorie | null) => api<KontoKategorieZeile>(`/konten/${konto}/kategorie`, { method: 'PUT', json: { kategorie } }),
  einstellung: () => api<ProjektEinstellung>('/einstellungen/projekte'),
  einstellungSetzen: (e: ProjektEinstellung) => api<ProjektEinstellung>('/einstellungen/projekte', { method: 'PUT', json: e }),
  buchungen: (jahr: number, projekt: number | 'allgemein') => api<Buchung[]>(`/buchungen?jahr=${jahr}&projekt=${projekt}`),
};

export const useProjekte = () => useQuery({ queryKey: ['projekte'], queryFn: projekteApi.liste });
export const useProjektVergleich = (jahr: number, modus: AuswertungModus) => useQuery({ queryKey: ['projektauswertung', jahr, modus], queryFn: () => projekteApi.vergleich(jahr, modus) });
export const useProjektDetail = (id: number | null, jahr: number, modus: AuswertungModus) =>
  useQuery({ queryKey: ['projektdetail', id, jahr, modus], queryFn: () => projekteApi.detail(id!, jahr, modus), enabled: id !== null });
export const useKontoKategorien = () => useQuery({ queryKey: ['konto-kategorien'], queryFn: projekteApi.kategorien });
export const useProjektEinstellung = () => useQuery({ queryKey: ['projekt-einstellung'], queryFn: projekteApi.einstellung });
export const useProjektBuchungen = (jahr: number, projektId: number) => useQuery({ queryKey: ['projekt-buchungen', jahr, projektId], queryFn: () => projekteApi.buchungen(jahr, projektId) });
