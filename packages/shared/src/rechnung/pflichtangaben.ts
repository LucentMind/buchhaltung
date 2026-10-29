import type { Cent } from '../geld';
import type { Stammdaten } from '../schemas';
import type { PositionEingabe } from './rechnen';
import type { Befund, Kunde, RechnungEinstellung, RechnungFormat } from './schemas';

export const KLEINBETRAG_CENT: Cent = 25_000;
export const STEUERFREI_GESPERRT = 'Steuerfreie Positionen (0 %) werden noch nicht unterstützt';

export interface PflichtangabenEingabe {
  stammdaten: Pick<Stammdaten, 'firma' | 'strasse' | 'hausnummer' | 'plz' | 'ort' | 'steuernummer' | 'ustId' | 'registergericht' | 'handelsregisternummer' | 'geschaeftsfuehrer'>;
  einstellung: Pick<RechnungEinstellung, 'iban' | 'kontaktName' | 'telefon' | 'email'>;
  kunde: Pick<Kunde, 'typ' | 'name' | 'strasse' | 'plz' | 'ort' | 'email'>;
  format: RechnungFormat;
  kaeuferreferenz: string | null;
  leistungVon: string | null;
  positionen: PositionEingabe[];
  bruttoCent: Cent;
}

/** §14 Abs. 4 UStG, §33 UStDV, §35a GmbHG, XRechnung 3.0; Reihenfolge fest für Anzeige und Tests. */
export function pruefePflichtangaben(e: PflichtangabenEingabe): Befund[] {
  const b: Befund[] = [];
  const s = e.stammdaten;
  const leer = (x: string | null | undefined) => (x ?? '').trim() === '';
  if (leer(s.firma) || leer(s.strasse) || leer(s.plz) || leer(s.ort)) b.push({ feld: 'absenderAnschrift', text: 'Firma und vollständige Anschrift fehlen in den Stammdaten', ziel: 'stammdaten' });
  if (leer(s.steuernummer) && leer(s.ustId)) b.push({ feld: 'steuernummer', text: 'Steuernummer oder USt-IdNr. fehlt', ziel: 'stammdaten' });
  if (leer(s.registergericht)) b.push({ feld: 'registergericht', text: 'Registergericht fehlt (§ 35a GmbHG)', ziel: 'stammdaten' });
  if (leer(s.handelsregisternummer)) b.push({ feld: 'handelsregisternummer', text: 'Handelsregisternummer fehlt (§ 35a GmbHG)', ziel: 'stammdaten' });
  if (leer(s.geschaeftsfuehrer)) b.push({ feld: 'geschaeftsfuehrer', text: 'Geschäftsführer fehlen (§ 35a GmbHG)', ziel: 'stammdaten' });
  if (leer(e.einstellung.iban)) b.push({ feld: 'iban', text: 'IBAN fehlt in den Rechnungseinstellungen', ziel: 'rechnungseinstellungen' });
  if (leer(e.kunde.name)) b.push({ feld: 'kundeName', text: 'Name des Kunden fehlt', ziel: 'kunde' });
  if (e.bruttoCent > KLEINBETRAG_CENT && (leer(e.kunde.strasse) || leer(e.kunde.plz) || leer(e.kunde.ort))) b.push({ feld: 'kundeAnschrift', text: 'Anschrift des Kunden fehlt (Pflicht über 250 €)', ziel: 'kunde' });
  if (leer(e.leistungVon)) b.push({ feld: 'leistungVon', text: 'Leistungsdatum fehlt', ziel: 'rechnung' });
  if (e.positionen.length === 0) b.push({ feld: 'positionen', text: 'Die Rechnung hat keine Position', ziel: 'rechnung' });
  const nullSatz = e.positionen.filter((p) => p.steuersatz === 0);
  // Inländische steuerfreie Umsätze sind in der UStVA noch nicht abgebildet (FREI landete in Kz 41).
  if (nullSatz.length > 0) b.push({ feld: 'steuerfrei', text: STEUERFREI_GESPERRT, ziel: 'rechnung' });
  if (nullSatz.some((p) => leer(p.befreiungsgrund)) || new Set(nullSatz.map((p) => p.befreiungsgrund.trim())).size > 1) {
    b.push({ feld: 'befreiungsgrund', text: 'Positionen mit 0 % brauchen denselben Befreiungsgrund', ziel: 'rechnung' });
  }
  if (e.positionen.length > 0 && e.bruttoCent <= 0) b.push({ feld: 'summe', text: 'Der Rechnungsbetrag muss größer als null sein', ziel: 'rechnung' });
  if (e.format === 'xrechnung') {
    if (leer(e.kaeuferreferenz)) b.push({ feld: 'kaeuferreferenz', text: 'Käuferreferenz (Leitweg-ID) fehlt', ziel: 'rechnung' });
    if (leer(e.einstellung.kontaktName)) b.push({ feld: 'kontaktName', text: 'Kontaktname für XRechnung fehlt', ziel: 'rechnungseinstellungen' });
    if (leer(e.einstellung.telefon)) b.push({ feld: 'telefon', text: 'Telefon für XRechnung fehlt', ziel: 'rechnungseinstellungen' });
    if (leer(e.einstellung.email)) b.push({ feld: 'email', text: 'E-Mail für XRechnung fehlt', ziel: 'rechnungseinstellungen' });
    // BR-DE-8/BR-DE-9: PLZ und Ort des Käufers unabhängig vom Betrag.
    if ((leer(e.kunde.plz) || leer(e.kunde.ort)) && !b.some((x) => x.feld === 'kundeAnschrift')) b.push({ feld: 'kundeAnschrift', text: 'PLZ und Ort des Kunden fehlen (XRechnung)', ziel: 'kunde' });
    if (leer(e.kunde.email)) b.push({ feld: 'kundeEmail', text: 'E-Mail-Adresse des Kunden fehlt (XRechnung)', ziel: 'kunde' });
  }
  return b;
}
