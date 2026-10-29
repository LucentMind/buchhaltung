/** UN/ECE Recommendation 20; `C62` steht für „Einheit“ und wird ohne Text angezeigt. */
export const EINHEITEN = [
  { code: 'C62', name: '' },
  { code: 'H87', name: 'Stück' },
  { code: 'HUR', name: 'Stunde' },
  { code: 'DAY', name: 'Tag' },
  { code: 'MON', name: 'Monat' },
  { code: 'LS', name: 'Pauschale' },
  { code: 'KGM', name: 'kg' },
  { code: 'MTR', name: 'm' },
  { code: 'LTR', name: 'l' },
] as const;
export type EinheitCode = (typeof EINHEITEN)[number]['code'];
export const EINHEIT_CODES = EINHEITEN.map((e) => e.code) as [EinheitCode, ...EinheitCode[]];
export const einheitName = (code: EinheitCode): string => EINHEITEN.find((e) => e.code === code)!.name;
