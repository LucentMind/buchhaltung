import type {
  AltpostenEingabe, Artikel, ArtikelEingabe, AusbuchenEingabe, Buchung, Kunde, KundeEingabe, MahnungEingabe, MahnungInfo, OffenerPosten, RechnungBerechnung, RechnungDetail,
  RechnungEinstellung, RechnungEntwurf, RechnungKopf, VerrechnenEingabe, ZahlungEingabe,
} from '@buchhaltung/shared';
import { useQuery } from '@tanstack/react-query';
import { api, apiUpload } from './client';

export const RECHNUNGS_KEYS = ['rechnungen', 'rechnung', 'kunden', 'artikel', 'rechnung-einstellungen', 'offene-posten', 'rechnungsbezug'] as const;

export interface MahnVorschlag { stufe: 1 | 2 | 3; datum: string; frist: string; text: string; offenCent: number; warnung: string | null }

export const rechnungenApi = {
  liste: (status?: string) => api<RechnungKopf[]>(`/rechnungen${status ? `?status=${status}` : ''}`),
  hole: (id: number) => api<RechnungDetail>(`/rechnungen/${id}`),
  anlegen: (e: RechnungEntwurf) => api<RechnungDetail>('/rechnungen', { method: 'POST', json: e }),
  ersetzen: (id: number, e: RechnungEntwurf) => api<RechnungDetail>(`/rechnungen/${id}`, { method: 'PUT', json: e }),
  loeschen: (id: number) => api<void>(`/rechnungen/${id}`, { method: 'DELETE' }),
  berechnen: (id: number) => api<RechnungBerechnung>(`/rechnungen/${id}/berechnen`, { method: 'POST', json: {} }),
  festschreiben: (id: number) => api<RechnungDetail>(`/rechnungen/${id}/festschreiben`, { method: 'POST', json: {} }),
  korrektur: (id: number) => api<RechnungDetail>(`/rechnungen/${id}/korrektur`, { method: 'POST', json: {} }),
  storno: (id: number, datum?: string) => api<RechnungDetail>(`/rechnungen/${id}/storno`, { method: 'POST', json: datum ? { datum } : {} }),
  altposten: (e: AltpostenEingabe) => api<RechnungDetail>('/rechnungen/altposten', { method: 'POST', json: e }),
  zahlung: (id: number, e: ZahlungEingabe) => api<RechnungDetail>(`/rechnungen/${id}/zahlungen`, { method: 'POST', json: e }),
  loesen: (zuordnungId: number, datum?: string) => api<void>(`/zuordnungen/${zuordnungId}/loesen`, { method: 'POST', json: datum ? { datum } : {} }),
  ausbuchen: (id: number, e: AusbuchenEingabe) => api<void>(`/rechnungen/${id}/ausbuchen`, { method: 'POST', json: e }),
  mahnVorschlag: (id: number) => api<MahnVorschlag>(`/rechnungen/${id}/mahnungen/vorschlag`),
  mahnen: (id: number, e: MahnungEingabe) => api<MahnungInfo>(`/rechnungen/${id}/mahnungen`, { method: 'POST', json: e }),
  kunden: () => api<Kunde[]>('/kunden'),
  kundeAnlegen: (e: KundeEingabe) => api<Kunde>('/kunden', { method: 'POST', json: e }),
  kundeAendern: (id: number, e: KundeEingabe) => api<Kunde>(`/kunden/${id}`, { method: 'PUT', json: e }),
  kundeLoeschen: (id: number) => api<void>(`/kunden/${id}`, { method: 'DELETE' }),
  guthaben: (id: number) => api<{ guthabenCent: number }>(`/kunden/${id}/guthaben`),
  guthabenVerrechnen: (kundeId: number, e: VerrechnenEingabe) => api<void>(`/kunden/${kundeId}/guthaben/verrechnen`, { method: 'POST', json: e }),
  guthabenErstatten: (kundeId: number, e: { finanzkonto: '1200' | '1000' | '1360'; datum: string; betragCent: number }) => api<void>(`/kunden/${kundeId}/guthaben/erstatten`, { method: 'POST', json: e }),
  offeneDesKunden: (kundeId: number) => api<RechnungKopf[]>(`/rechnungen?status=offen&kunde=${kundeId}`),
  /** Buchungen der Jahre mit einer Zeile auf 1400; Kandidaten für „Zahlung zuordnen“. */
  forderungsbuchungen: async (jahre: number[]) => (await Promise.all(jahre.map((j) => api<Buchung[]>(`/buchungen?jahr=${j}&konto=1400`)))).flat(),
  artikel: () => api<Artikel[]>('/artikel'),
  artikelAnlegen: (e: ArtikelEingabe) => api<Artikel>('/artikel', { method: 'POST', json: e }),
  artikelAendern: (id: number, e: ArtikelEingabe) => api<Artikel>(`/artikel/${id}`, { method: 'PUT', json: e }),
  artikelLoeschen: (id: number) => api<void>(`/artikel/${id}`, { method: 'DELETE' }),
  einstellungen: () => api<RechnungEinstellung>('/rechnung-einstellungen'),
  einstellungenSpeichern: (e: RechnungEinstellung) => api<RechnungEinstellung>('/rechnung-einstellungen', { method: 'PUT', json: e }),
  letzteNummer: (kreis: 'rechnung' | 'kunde', letzte: number) => api<void>('/rechnung-einstellungen/letzte-nummer', { method: 'PUT', json: { kreis, letzte } }),
  logoHochladen: (datei: File) => { const f = new FormData(); f.append('datei', datei); return apiUpload<void>('/rechnung-einstellungen/logo', f, 'PUT'); },
  logoEntfernen: () => api<void>('/rechnung-einstellungen/logo', { method: 'DELETE' }),
  buchungsbezug: (jahr: number) => api<{ buchungId: number; rechnungId: number | null; nummer: string | null }[]>(`/rechnungen/buchungsbezug?jahr=${jahr}`),
  offenePosten: (stichtag?: string, nurUeberfaellig = false) => api<OffenerPosten[]>(`/offene-posten?${new URLSearchParams({ ...(stichtag ? { stichtag } : {}), ...(nurUeberfaellig ? { ueberfaellig: '1' } : {}) })}`),
};

export const useRechnungen = (status?: string) => useQuery({ queryKey: ['rechnungen', status ?? 'alle'], queryFn: () => rechnungenApi.liste(status) });
export const useRechnung = (id: number | null) => useQuery({ queryKey: ['rechnung', id], queryFn: () => rechnungenApi.hole(id!), enabled: id !== null });
export const useKunden = () => useQuery({ queryKey: ['kunden'], queryFn: rechnungenApi.kunden });
export const useArtikel = () => useQuery({ queryKey: ['artikel'], queryFn: rechnungenApi.artikel });
export const useRechnungEinstellungen = () => useQuery({ queryKey: ['rechnung-einstellungen'], queryFn: rechnungenApi.einstellungen });
export const useOffenePosten = (stichtag?: string, nurUeberfaellig = false) => useQuery({ queryKey: ['offene-posten', stichtag ?? 'heute', nurUeberfaellig], queryFn: () => rechnungenApi.offenePosten(stichtag, nurUeberfaellig) });
export const useRechnungsbezug = (jahr: number) => useQuery({ queryKey: ['rechnungsbezug', jahr], queryFn: () => rechnungenApi.buchungsbezug(jahr) });
export const useGuthaben = (kundeId: number) => useQuery({ queryKey: ['kunden', kundeId, 'guthaben'], queryFn: () => rechnungenApi.guthaben(kundeId) });
export const useOffeneDesKunden = (kundeId: number, aktiv: boolean) => useQuery({ queryKey: ['rechnungen', 'offen', 'kunde', kundeId], queryFn: () => rechnungenApi.offeneDesKunden(kundeId), enabled: aktiv });
export const useForderungsbuchungen = (jahre: number[], aktiv: boolean) => useQuery({ queryKey: ['buchungen', '1400', ...jahre], queryFn: () => rechnungenApi.forderungsbuchungen(jahre), enabled: aktiv });
