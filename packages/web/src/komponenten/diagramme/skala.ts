/** Lineare Abbildung eines Wertebereichs auf Pixel. */
export function linear(domain: [number, number], range: [number, number]): (wert: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const spanne = d1 - d0;
  // Erst teilen, dann multiplizieren: die Endpunkte treffen r0 und r1 damit exakt (ohne Gleitkomma-Rest).
  return (wert) => (spanne === 0 ? r0 : r0 + ((wert - d0) / spanne) * (r1 - r0));
}

/** Runde Achsenwerte (1, 2, 2,5, 5 × 10ⁿ) für etwa `anzahl` Abschnitte, die min und max einschließen. */
export function achsenwerte(min: number, max: number, anzahl = 4): number[] {
  const unten = Math.min(min, max);
  let oben = Math.max(min, max);
  if (oben === unten) oben = unten + 1;
  const roh = (oben - unten) / anzahl;
  const zehner = 10 ** Math.floor(Math.log10(roh));
  const schritt = [1, 2, 2.5, 5, 10].map((f) => f * zehner).find((s) => s >= roh - 1e-9) ?? 10 * zehner;
  const start = Math.floor(unten / schritt) * schritt;
  const ende = Math.ceil(oben / schritt) * schritt;
  const werte: number[] = [];
  for (let v = start; v <= ende + schritt / 2; v += schritt) werte.push(Math.round(v * 1e6) / 1e6);
  return werte;
}

/** Achsenbeschriftung in vollen Euro mit typografischem Minus. */
export const achsenText = (cent: number): string => Math.round(cent / 100).toLocaleString('de-DE').replace('-', '−');

export interface WasserfallSchritt { name: string; cent: number; art: 'start' | 'delta' | 'summe' }
export type WasserfallBalken = WasserfallSchritt & { von: number; bis: number };

/** Start beginnt bei 0, Deltas setzen am Stand an, Summen zeigen den Stand von 0 aus. */
export function wasserfallBalken(schritte: WasserfallSchritt[]): WasserfallBalken[] {
  let stand = 0;
  return schritte.map((s) => {
    if (s.art === 'summe') return { ...s, cent: stand, von: 0, bis: stand };
    const von = s.art === 'start' ? 0 : stand;
    stand = von + s.cent;
    return { ...s, von, bis: stand };
  });
}
