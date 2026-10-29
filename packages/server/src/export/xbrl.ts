import { REVISIONS_STATUS_NAMEN, bundesfinanzamtsnummer, steuernummer13, type Cent } from '@buchhaltung/shared';
import type { EbilanzDaten } from '../dienste/ebilanz';
import { datumBerlin } from '../zeit';
import { XmlWriter } from './xml';

const D = 'D-AKTJAHR';
const I = 'I-AKTJAHR';
const GCD = 'de-gcd';
const GAAP = 'de-gaap-ci';

/** Betrag in Euro mit Punkt und zwei Nachkommastellen (xs:decimal), ohne Tausendertrennzeichen. */
const betrag = (cent: Cent) => `${cent < 0 ? '-' : ''}${Math.floor(Math.abs(cent) / 100)}.${String(Math.abs(cent) % 100).padStart(2, '0')}`;

/**
 * Berichtsbestandteile der GuV. „GuV“ ist laut GCD-Shell das Mussfeld, mit dem der GuV-Berichtsteil des GAAP-Moduls
 * angekündigt wird. „GuVMicroBilG“ ist für Körperschaften zulässig, aber kein Mussfeld; wir melden es zusätzlich, weil die
 * GuV-Positionen aus der MicroBilG-Sicht (ismi.*) stammen. Das Tupel erlaubt Mehrfachauswahl (xs:choice, maxOccurs unbounded),
 * und die Shell nennt als Ausschluss nur „Eröffnungsbilanz ohne GuV“ neben „Bilanz“/„GuV“.
 */
const GUV_BESTANDTEILE: [string, string][] = [
  ['genInfo.report.id.reportElement.reportElements.GuV', 'GuV'],
  ['genInfo.report.id.reportElement.reportElements.GuVMicroBilG', 'GuV nach MicroBilG'],
];

/** XBRL-Instanz der E-Bilanz: GCD-Stammdaten, Werte der Kerntaxonomie (steuerlich, MicroBilG) und Kontennachweis. */
export function xbrlInstanz(d: EbilanzDaten): string {
  const s = d.stammdaten;
  const st13 = steuernummer13(s.steuernummer, s.bundesland);
  const j = d.jahr;
  const x = new XmlWriter();
  x.oeffne('xbrli:xbrl', {
    'xmlns:xbrli': 'http://www.xbrl.org/2003/instance',
    'xmlns:link': 'http://www.xbrl.org/2003/linkbase',
    'xmlns:xlink': 'http://www.w3.org/1999/xlink',
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    'xmlns:iso4217': 'http://www.xbrl.org/2003/iso4217',
    'xmlns:de-gcd': `http://www.xbrl.de/taxonomies/de-gcd-${d.datum}`,
    'xmlns:de-gaap-ci': `http://www.xbrl.de/taxonomies/de-gaap-ci-${d.datum}`,
  });
  x.element('link:schemaRef', { 'xlink:type': 'simple', 'xlink:href': `http://www.xbrl.de/taxonomies/de-gcd-${d.datum}/de-gcd-${d.datum}-shell.xsd` }, null);
  x.element(
    'link:schemaRef',
    { 'xlink:type': 'simple', 'xlink:href': `http://www.xbrl.de/taxonomies/de-gaap-ci-${d.datum}/de-gaap-ci-${d.datum}-shell-fiscal-microbilg.xsd` },
    null,
  );

  const kontext = (id: string, periode: () => void) => {
    x.oeffne('xbrli:context', { id }).oeffne('xbrli:entity').element('xbrli:identifier', { scheme: 'http://www.rzf-nrw.de/Steuernummer' }, st13).schliesse('xbrli:entity');
    x.oeffne('xbrli:period');
    periode();
    x.schliesse('xbrli:period').schliesse('xbrli:context');
  };
  kontext(D, () => x.element('xbrli:startDate', {}, `${j}-01-01`).element('xbrli:endDate', {}, `${j}-12-31`));
  kontext(I, () => x.element('xbrli:instant', {}, `${j}-12-31`));
  x.oeffne('xbrli:unit', { id: 'EUR' }).element('xbrli:measure', {}, 'iso4217:EUR').schliesse('xbrli:unit');

  // ---- GCD (Stammdaten-Modul) ----
  const text = (name: string, wert: string) => x.element(`${GCD}:${name}`, { contextRef: D }, wert);
  /** GCD-Mussfeld: Wert oder NIL, wenn die Angabe fehlt. */
  const muss = (name: string, wert: string) => (wert ? text(name, wert) : x.element(`${GCD}:${name}`, { contextRef: D, 'xsi:nil': 'true' }, null));
  const auswahl = (tupel: string, eintraege: [string, string][]) => {
    x.oeffne(`${GCD}:${tupel}`);
    for (const [element, wert] of eintraege) text(element, wert);
    x.schliesse(`${GCD}:${tupel}`);
  };
  /** Mussfeld-Tupel ohne passende Angabe: NIL (Tupel tragen keinen contextRef). */
  const nilTupel = (tupel: string) => x.element(`${GCD}:${tupel}`, { 'xsi:nil': 'true' }, null);
  text('genInfo.doc.id.generationDate', datumBerlin(d.erstelltAm));
  // Art des Berichts: in Taxonomie 6.8 Mussfeld, ab 6.9 laut GCD-Shell „nicht zulässig für Einreichung an Finanzverwaltung“.
  if (d.version === '6.8') auswahl('genInfo.report.id.reportType', [['genInfo.report.id.reportType.reportType.JA', 'Jahresabschluss']]);
  auswahl('genInfo.report.id.reportStatus', [[`genInfo.report.id.reportStatus.reportStatus.${d.status}`, d.status === 'E' ? 'endgültig' : 'vorläufig']]);
  auswahl('genInfo.report.id.revisionStatus', [[`genInfo.report.id.revisionStatus.revisionStatus.${d.revisionStatus}`, REVISIONS_STATUS_NAMEN[d.revisionStatus]]]);
  auswahl('genInfo.report.id.reportElement', [
    ['genInfo.report.id.reportElement.reportElements.B', 'Bilanz'],
    ...GUV_BESTANDTEILE,
    ['genInfo.report.id.reportElement.reportElements.KS', 'Kontensalden zu einer oder mehreren Positionen'],
    ['genInfo.report.id.reportElement.reportElements.BVV', 'Steuerlicher Betriebsvermögensvergleich'],
  ]);
  auswahl('genInfo.report.id.statementType', [['genInfo.report.id.statementType.statementType.E', 'Jahresabschluss']]);
  x.element(`${GCD}:genInfo.report.id.incomeStatementendswithBalProfit`, { contextRef: D }, 'false');
  // Handelsbilanz = Steuerbilanz ohne Überleitungsrechnung; bei „HGBM“ erwartet die Finanzverwaltung zwingend Überleitungswerte.
  auswahl('genInfo.report.id.accountingStandard', [
    ['genInfo.report.id.accountingStandard.accountingStandard.HAOE', 'deutsches Handelsrecht (sog. Einheitsbilanz)'],
  ]);
  auswahl('genInfo.report.id.specialAccountingStandard', [['genInfo.report.id.specialAccountingStandard.K', 'Kerntaxonomie']]);
  auswahl('genInfo.report.id.incomeStatementFormat', [['genInfo.report.id.incomeStatementFormat.incomeStatementFormat.GKV', 'Gesamtkostenverfahren']]);
  auswahl('genInfo.report.id.consolidationRange', [['genInfo.report.id.consolidationRange.consolidationRange.EA', 'Einzelabschluss']]);
  const perioden: [string, string][] = [
    ['reportPeriodBegin', `${j}-01-01`],
    ['reportPeriodEnd', `${j}-12-31`],
    ['fiscalYearBegin', `${j}-01-01`],
    ['fiscalYearEnd', `${j}-12-31`],
    ['balSheetClosingDate', `${j}-12-31`],
    ['fiscalPreviousYearBegin', `${j - 1}-01-01`],
    ['fiscalPreviousYearEnd', `${j - 1}-12-31`],
    ['balSheetClosingDatePreviousYear', `${j - 1}-12-31`],
  ];
  for (const [element, datum] of perioden) text(`genInfo.report.period.${element}`, datum);
  text('genInfo.company.id.name', s.firma);
  auswahl('genInfo.company.id.legalStatus', [['genInfo.company.id.legalStatus.legalStatus.GMBH', 'Gesellschaft mit beschränkter Haftung']]);
  muss('genInfo.company.id.location.street', s.strasse);
  muss('genInfo.company.id.location.houseNo', s.hausnummer);
  muss('genInfo.company.id.location.zipCode', s.plz);
  text('genInfo.company.id.location.city', s.ort);
  text('genInfo.company.id.location.country', 'Deutschland');
  text('genInfo.company.id.location.country.isoCode', 'DE');
  // Reihenfolge laut xs:sequence des Tupels: HRN, UID, ST13, STID, STWID, …, BF4.
  x.oeffne(`${GCD}:genInfo.company.id.idNo`);
  if (s.handelsregisternummer) text('genInfo.company.id.idNo.type.companyId.HRN', s.handelsregisternummer);
  if (s.ustId) text('genInfo.company.id.idNo.type.companyId.UID', s.ustId);
  text('genInfo.company.id.idNo.type.companyId.ST13', st13);
  // Steuer-IdNr. gibt es nur für natürliche Personen; als Mussfeld NIL.
  muss('genInfo.company.id.idNo.type.companyId.STID', '');
  muss('genInfo.company.id.idNo.type.companyId.STWID', s.wirtschaftsId);
  text('genInfo.company.id.idNo.type.companyId.BF4', bundesfinanzamtsnummer(s.steuernummer, s.bundesland));
  x.schliesse(`${GCD}:genInfo.company.id.idNo`);
  auswahl('genInfo.company.id.sizeClass', [['genInfo.company.id.sizeClass.sizeClass.KstK', 'Kleinstkapitalgesellschaft']]);
  // Geschäftstätigkeit (Art des Unternehmens) ist nirgends erfasst.
  muss('genInfo.company.id.business', '');
  auswahl('genInfo.company.id.incomeClassification', [['genInfo.company.id.incomeClassification.trade', 'Einkünfte aus Gewerbebetrieb']]);
  auswahl('genInfo.company.id.entityWithTaxablePurposeBusiness', [
    ['genInfo.company.id.entityWithTaxablePurposeBusiness.normal', 'nicht steuerbegünstigte Körperschaft mit wirtschaftlichen Geschäftsbetrieb/en'],
  ]);
  // Keine inländische Betriebsstätte eines ausländischen Unternehmens: die Auswahl kennt nur Zweigniederlassung/übrige Art.
  nilTupel('genInfo.company.id.domesticBranchOfForeignCompany');
  // Gesellschafter nur als Freitext in den Stammdaten; Name, Rechtsform und Beteiligungsschlüssel lassen sich nicht sauber füllen.
  nilTupel('genInfo.company.id.shareholder');

  // ---- GAAP (Bilanz und GuV) ----
  // NIL-Fakten tragen nach XBRL 2.1 kein decimals; unitRef bleibt für Geldwerte Pflicht.
  for (const w of d.werte) {
    const ctx = w.position.periode === 'instant' ? I : D;
    if (w.wertCent === null) x.element(`${GAAP}:${w.position.name}`, { contextRef: ctx, unitRef: 'EUR', 'xsi:nil': 'true' }, null);
    else x.element(`${GAAP}:${w.position.name}`, { contextRef: ctx, unitRef: 'EUR', decimals: '2' }, betrag(w.wertCent));
  }

  // ---- Steuerlicher Betriebsvermögensvergleich ----
  // Rechenregel: profitLoss = assetsCurrentYear − assetsPreviousYear + withdrawalDistrib − contribution − EStG6b; assetsPreviousYear = assets + capAdjustments.
  const bvv = (name: string, cent: Cent) => x.element(`${GAAP}:BVV.${name}`, { contextRef: D, unitRef: 'EUR', decimals: '2' }, betrag(cent));
  bvv('profitLoss', d.bvv.ergebnisCent);
  bvv('profitLoss.assetsCurrentYear', d.bvv.endeCent);
  bvv('profitLoss.assetsPreviousYear', d.bvv.vorjahrCent);
  bvv('profitLoss.assetsPreviousYear.assets', d.bvv.vorjahrCent);
  bvv('profitLoss.assetsPreviousYear.capAdjustments', 0);
  bvv('profitLoss.withdrawalDistrib', d.bvv.entnahmenCent);
  bvv('profitLoss.contribution', d.bvv.einlagenCent);
  bvv('profitLoss.EStG6b', 0);

  // ---- Kontennachweis ----
  const positionen = new Map(d.werte.map((w) => [w.position.name, w.position]));
  for (const k of d.konten) {
    if (!k.position) continue;
    const p = positionen.get(k.position);
    if (!p) throw new Error(`Kontennachweis: Position ${k.position} von Konto ${k.konto} fehlt in den XBRL-Werten`);
    const wert = p.saldo === 'credit' ? -k.saldoCent : k.saldoCent;
    x.oeffne(`${GAAP}:detailedInformation.accountBalances`);
    x.element(`${GAAP}:detailedInformation.accountbalances.positionName`, { contextRef: D }, `${GAAP}:${k.position}`);
    x.element(`${GAAP}:detailedInformation.accountbalances.accountNumber`, { contextRef: D }, k.konto);
    x.element(`${GAAP}:detailedInformation.accountbalances.accountDescription`, { contextRef: D }, k.name);
    x.element(`${GAAP}:detailedInformation.accountbalances.amount`, { contextRef: D, unitRef: 'EUR', decimals: '2' }, betrag(wert));
    x.schliesse(`${GAAP}:detailedInformation.accountBalances`);
  }
  x.schliesse('xbrli:xbrl');
  return x.toString();
}
