import { formatEuro } from '@buchhaltung/shared';

const BEZEICHNUNGEN: Record<string, string> = {
  id: 'ID', nummer: 'Nummer', name: 'Name', typ: 'Typ', aktiv: 'Aktiv', taxonomiePosition: 'E-Bilanz-Position', textMuster: 'Textmuster', gegenkonto: 'Gegenkonto', finanzkonto: 'Finanzkonto',
  richtung: 'Richtung', steuerschluessel: 'Steuerschlüssel', importRegex: 'Import-Regex', bezeichnung: 'Bezeichnung', konto: 'Konto', afaKonto: 'AfA-Konto', anschaffungDatum: 'Anschaffung',
  anschaffungCent: 'Anschaffungskosten', nutzungsdauerMonate: 'Nutzungsdauer (Monate)', methode: 'Methode', restwertCent: 'Restwert', abgangDatum: 'Abgang', buchwertStartCent: 'Startbuchwert',
  buchwertStartJahr: 'Startjahr', jahr: 'Jahr', schritt: 'Schritt', kstCent: 'Körperschaftsteuer', solzCent: 'Solidaritätszuschlag', gewstCent: 'Gewerbesteuer', art: 'Art', erledigt: 'Erledigt',
  erledigtAm: 'Erledigt am', notiz: 'Notiz', buchungId: 'Buchung', anhangId: 'Datei', sha256: 'Beleg', datum: 'Datum', hebesatzProzent: 'Hebesatz (%)', verlustvortragKstCent: 'Verlustvortrag KSt',
  verlustvortragGewstCent: 'Verlustvortrag GewSt', verlustvortragStandJahr: 'Stand Verlustvortrag', firma: 'Firma', strasse: 'Straße', hausnummer: 'Hausnummer', plz: 'PLZ', ort: 'Ort',
  registergericht: 'Registergericht', handelsregisternummer: 'HRB', bundesland: 'Bundesland', steuernummer: 'Steuernummer', finanzamt: 'Finanzamt', ustId: 'USt-IdNr.', wirtschaftsId: 'W-IdNr.', geschaeftsfuehrer: 'Geschäftsführung',
  gesellschafter: 'Gesellschafter', steuerlicheBeratung: 'Steuerliche Beratung', angabenUnterBilanz: 'Angaben unter der Bilanz', versteuerung: 'Versteuerung', text: 'Text', belegnummer: 'Belegnummer', bruttoCent: 'Betrag brutto', entgeltCent: 'Entgelt',
};

function wert(schluessel: string, v: unknown, anhangName?: (id: number) => string | undefined): string {
  if (v === null || v === undefined || v === '') return '–';
  if (schluessel === 'anhangId' && typeof v === 'number') return anhangName?.(v) ?? `#${v}`;
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  if (typeof v === 'number' && schluessel.endsWith('Cent')) return formatEuro(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Flache Feldliste einer Tool-Eingabe; ein inneres `eingabe`-Objekt wird aufgelöst. */
export function FreigabeFelder({ eingabe, anhangName }: { eingabe: Record<string, unknown>; anhangName?: (id: number) => string | undefined }) {
  const flach: [string, unknown][] = [];
  for (const [k, v] of Object.entries(eingabe)) {
    if (k === 'eingabe' && v && typeof v === 'object') for (const [ik, iv] of Object.entries(v as Record<string, unknown>)) flach.push([ik, iv]);
    else flach.push([k, v]);
  }
  return (
    <dl className="agent-felder">
      {flach.map(([k, v]) => (<div key={k}><dt>{BEZEICHNUNGEN[k] ?? k}</dt><dd>{wert(k, v, anhangName)}</dd></div>))}
    </dl>
  );
}
