/** Kennzeichen der steuerlichen Sicht: Mussfeld, Mussfeld mit erwünschtem Kontennachweis, Summenmussfeld, rechnerisch notwendig (soweit vorhanden). */
export type TaxonomieKennzeichen = 'muss' | 'mussKontennachweis' | 'summenmuss' | 'rechnerisch' | null;

export interface TaxonomiePosition {
  /** Elementname ohne Präfix, z. B. `bs.ass.currAss.cashEquiv.bank` (Präfix bs/is: de-gaap-ci, ismi: de-gaap-ci). */
  name: string;
  bezeichnung: string;
  teil: 'bilanz' | 'guv';
  /** Summenposition laut Berechnungsbeziehung; null = Wurzel oder „davon“-Position. */
  oberposition: string | null;
  /** Gewicht in der Summe der Oberposition. */
  gewicht: 1 | -1;
  saldo: 'debit' | 'credit';
  periode: 'instant' | 'duration';
  kennzeichen: TaxonomieKennzeichen;
}

export interface TaxonomieAuszug {
  version: '6.8' | '6.9';
  /** Datum im Namespace, z. B. `2025-04-01`. */
  datum: string;
  positionen: TaxonomiePosition[];
}
