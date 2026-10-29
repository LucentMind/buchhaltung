import type { AufnahmeErgebnis, BelegEingang, BelegStufe } from '@buchhaltung/shared';
import type { Ton } from '../anzeige';

export type BelegFilter = 'alle' | 'sicher' | 'unsicher' | 'kein_treffer' | 'nicht_erkannt';
export const FILTER: [BelegFilter, string][] = [['alle', 'alle'], ['sicher', 'sicher'], ['unsicher', 'möglich/mehrdeutig'], ['kein_treffer', 'kein Treffer'], ['nicht_erkannt', 'nicht erkannt']];

export function passt(e: BelegEingang, f: BelegFilter): boolean {
  switch (f) {
    case 'alle': return true;
    case 'sicher': return e.stufe === 'sicher';
    case 'unsicher': return e.stufe === 'moeglich' || e.stufe === 'mehrdeutig';
    case 'kein_treffer': return e.stufe === 'kein_treffer';
    case 'nicht_erkannt': return e.stufe === null;
  }
}

export const STUFE_TEXT: Record<BelegStufe, string> = { sicher: 'sicher', moeglich: 'möglich', mehrdeutig: 'mehrdeutig', kein_treffer: 'kein Treffer' };
export const STUFE_TON: Record<BelegStufe, Ton> = { sicher: 'ok', moeglich: 'warnung', mehrdeutig: 'warnung', kein_treffer: 'neutral' };

export const usd = (v: number): string => `${v.toFixed(2).replace('.', ',')} $`;
export const centAlsEingabe = (cent: number): string => (cent / 100).toFixed(2).replace('.', ',');

/** Status oder Hinweis als kurzer Text; null bei erkannten Belegen ohne Hinweis. */
export function statusText(e: BelegEingang): string | null {
  if (e.status === 'wird_gelesen') return 'wird gelesen …';
  if (e.status === 'fehler') return e.hinweis ?? 'Fehler beim Lesen';
  if (e.status === 'nicht_erkannt') return e.hinweis ?? 'nicht erkannt';
  return e.hinweis;
}

export function erkanntText(e: BelegEingang): string {
  if (e.erkanntDurch === 'claude') return `Claude · ${usd(e.kostenUsd)}`;
  if (e.erkanntDurch === 'text') return 'Text';
  if (e.erkanntDurch === 'hand') return 'Hand';
  return '–';
}

export function aufnahmeMeldung(name: string, r: AufnahmeErgebnis): string {
  if (r.art === 'aufgenommen') return `${name}: aufgenommen`;
  if (r.ort === 'eingang') return `${name}: liegt schon im Eingang`;
  return `${name}: hängt schon an Buchung ${r.belegnummer}`;
}
