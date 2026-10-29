import type { Cent, Rechnungsdaten } from '@buchhaltung/shared';
import { XmlWriter } from './xml';

export const PROFIL_EN16931 = 'urn:cen.eu:en16931:2017';
export const PROFIL_XRECHNUNG = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';

const betrag = (c: Cent) => (c / 100).toFixed(2);
const datum = (iso: string) => iso.replaceAll('-', '');
const kategorie = (satz: number) => (satz === 0 ? 'E' : 'S');

function datumZeit(w: XmlWriter, element: string, iso: string, qdt = false): void {
  w.oeffne(element).element(qdt ? 'qdt:DateTimeString' : 'udt:DateTimeString', { format: '102' }, datum(iso)).schliesse(element);
}

function anschrift(w: XmlWriter, a: { strasse: string; hausnummer: string; plz: string; ort: string }): void {
  w.oeffne('ram:PostalTradeAddress');
  if (a.plz) w.element('ram:PostcodeCode', {}, a.plz);
  const strasse = `${a.strasse} ${a.hausnummer}`.trim();
  if (strasse) w.element('ram:LineOne', {}, strasse);
  if (a.ort) w.element('ram:CityName', {}, a.ort);
  w.element('ram:CountryID', {}, 'DE').schliesse('ram:PostalTradeAddress');
}

/** UN/CEFACT CII D16B nach EN 16931; Elementreihenfolge nach dem XSD. */
export function erzeugeCii(d: Rechnungsdaten): string {
  const w = new XmlWriter();
  const a = d.absender;
  const k = d.kunde;
  w.oeffne('rsm:CrossIndustryInvoice', {
    'xmlns:rsm': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
    'xmlns:ram': 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    'xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
    'xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
  });

  w.oeffne('rsm:ExchangedDocumentContext')
    .oeffne('ram:GuidelineSpecifiedDocumentContextParameter').element('ram:ID', {}, d.format === 'xrechnung' ? PROFIL_XRECHNUNG : PROFIL_EN16931).schliesse('ram:GuidelineSpecifiedDocumentContextParameter')
    .schliesse('rsm:ExchangedDocumentContext');

  w.oeffne('rsm:ExchangedDocument').element('ram:ID', {}, d.nummer).element('ram:TypeCode', {}, d.art === 'rechnung' ? '380' : '381');
  datumZeit(w, 'ram:IssueDateTime', d.rechnungsdatum);
  if (d.betreff) w.oeffne('ram:IncludedNote').element('ram:Content', {}, d.betreff).schliesse('ram:IncludedNote');
  w.oeffne('ram:IncludedNote')
    .element('ram:Content', {}, `${a.firma}, Sitz ${a.ort}, ${a.registergericht} ${a.handelsregisternummer}, Geschäftsführer: ${a.geschaeftsfuehrer}`)
    .element('ram:SubjectCode', {}, 'REG')
    .schliesse('ram:IncludedNote');
  if (d.fusstext) w.oeffne('ram:IncludedNote').element('ram:Content', {}, d.fusstext).schliesse('ram:IncludedNote');
  w.schliesse('rsm:ExchangedDocument');

  w.oeffne('rsm:SupplyChainTradeTransaction');
  for (const p of d.positionen) {
    w.oeffne('ram:IncludedSupplyChainTradeLineItem')
      .oeffne('ram:AssociatedDocumentLineDocument').element('ram:LineID', {}, String(p.pos)).schliesse('ram:AssociatedDocumentLineDocument')
      .oeffne('ram:SpecifiedTradeProduct').element('ram:Name', {}, p.text).schliesse('ram:SpecifiedTradeProduct')
      .oeffne('ram:SpecifiedLineTradeAgreement').oeffne('ram:NetPriceProductTradePrice').element('ram:ChargeAmount', {}, betrag(p.nettoPreisCent)).schliesse('ram:NetPriceProductTradePrice').schliesse('ram:SpecifiedLineTradeAgreement')
      .oeffne('ram:SpecifiedLineTradeDelivery').element('ram:BilledQuantity', { unitCode: p.einheit }, (p.mengeMilli / 1000).toFixed(4)).schliesse('ram:SpecifiedLineTradeDelivery')
      .oeffne('ram:SpecifiedLineTradeSettlement')
      .oeffne('ram:ApplicableTradeTax').element('ram:TypeCode', {}, 'VAT').element('ram:CategoryCode', {}, kategorie(p.steuersatz)).element('ram:RateApplicablePercent', {}, p.steuersatz.toFixed(2)).schliesse('ram:ApplicableTradeTax')
      .oeffne('ram:SpecifiedTradeSettlementLineMonetarySummation').element('ram:LineTotalAmount', {}, betrag(p.nettoCent)).schliesse('ram:SpecifiedTradeSettlementLineMonetarySummation')
      .schliesse('ram:SpecifiedLineTradeSettlement')
      .schliesse('ram:IncludedSupplyChainTradeLineItem');
  }

  w.oeffne('ram:ApplicableHeaderTradeAgreement');
  if (d.kaeuferreferenz) w.element('ram:BuyerReference', {}, d.kaeuferreferenz);
  w.oeffne('ram:SellerTradeParty').element('ram:Name', {}, a.firma);
  // BT-30 erfüllt BR-CO-26 auch ohne USt-IdNr. (BT-32 allein genügt nicht).
  if (a.handelsregisternummer) w.oeffne('ram:SpecifiedLegalOrganization').element('ram:ID', {}, a.handelsregisternummer).schliesse('ram:SpecifiedLegalOrganization');
  if (a.kontaktName || a.telefon || a.email) {
    w.oeffne('ram:DefinedTradeContact');
    if (a.kontaktName) w.element('ram:PersonName', {}, a.kontaktName);
    if (a.telefon) w.oeffne('ram:TelephoneUniversalCommunication').element('ram:CompleteNumber', {}, a.telefon).schliesse('ram:TelephoneUniversalCommunication');
    if (a.email) w.oeffne('ram:EmailURIUniversalCommunication').element('ram:URIID', {}, a.email).schliesse('ram:EmailURIUniversalCommunication');
    w.schliesse('ram:DefinedTradeContact');
  }
  anschrift(w, a);
  if (a.email) w.oeffne('ram:URIUniversalCommunication').element('ram:URIID', { schemeID: 'EM' }, a.email).schliesse('ram:URIUniversalCommunication');
  if (a.ustId) w.oeffne('ram:SpecifiedTaxRegistration').element('ram:ID', { schemeID: 'VA' }, a.ustId).schliesse('ram:SpecifiedTaxRegistration');
  if (a.steuernummer) w.oeffne('ram:SpecifiedTaxRegistration').element('ram:ID', { schemeID: 'FC' }, a.steuernummer).schliesse('ram:SpecifiedTaxRegistration');
  w.schliesse('ram:SellerTradeParty');
  w.oeffne('ram:BuyerTradeParty').element('ram:Name', {}, k.name);
  anschrift(w, k);
  if (k.email) w.oeffne('ram:URIUniversalCommunication').element('ram:URIID', { schemeID: 'EM' }, k.email).schliesse('ram:URIUniversalCommunication');
  if (k.ustId && k.typ === 'unternehmen') w.oeffne('ram:SpecifiedTaxRegistration').element('ram:ID', { schemeID: 'VA' }, k.ustId).schliesse('ram:SpecifiedTaxRegistration');
  w.schliesse('ram:BuyerTradeParty').schliesse('ram:ApplicableHeaderTradeAgreement');

  w.oeffne('ram:ApplicableHeaderTradeDelivery');
  if (!d.leistungBis || d.leistungBis === d.leistungVon) {
    w.oeffne('ram:ActualDeliverySupplyChainEvent');
    datumZeit(w, 'ram:OccurrenceDateTime', d.leistungVon);
    w.schliesse('ram:ActualDeliverySupplyChainEvent');
  }
  w.schliesse('ram:ApplicableHeaderTradeDelivery');

  w.oeffne('ram:ApplicableHeaderTradeSettlement').element('ram:PaymentReference', {}, d.nummer).element('ram:InvoiceCurrencyCode', {}, 'EUR');
  w.oeffne('ram:SpecifiedTradeSettlementPaymentMeans').element('ram:TypeCode', {}, '58')
    .oeffne('ram:PayeePartyCreditorFinancialAccount').element('ram:IBANID', {}, a.iban).schliesse('ram:PayeePartyCreditorFinancialAccount');
  if (a.bic) w.oeffne('ram:PayeeSpecifiedCreditorFinancialInstitution').element('ram:BICID', {}, a.bic).schliesse('ram:PayeeSpecifiedCreditorFinancialInstitution');
  w.schliesse('ram:SpecifiedTradeSettlementPaymentMeans');
  for (const s of d.steuer) {
    w.oeffne('ram:ApplicableTradeTax').element('ram:CalculatedAmount', {}, betrag(s.steuerCent)).element('ram:TypeCode', {}, 'VAT');
    if (s.satz === 0) w.element('ram:ExemptionReason', {}, s.befreiungsgrund);
    w.element('ram:BasisAmount', {}, betrag(s.nettoCent)).element('ram:CategoryCode', {}, kategorie(s.satz)).element('ram:RateApplicablePercent', {}, s.satz.toFixed(2)).schliesse('ram:ApplicableTradeTax');
  }
  if (d.leistungBis && d.leistungBis !== d.leistungVon) {
    w.oeffne('ram:BillingSpecifiedPeriod');
    datumZeit(w, 'ram:StartDateTime', d.leistungVon);
    datumZeit(w, 'ram:EndDateTime', d.leistungBis);
    w.schliesse('ram:BillingSpecifiedPeriod');
  }
  if (d.zahlungstext || d.art === 'rechnung') {
    w.oeffne('ram:SpecifiedTradePaymentTerms');
    if (d.zahlungstext) w.element('ram:Description', {}, d.zahlungstext);
    if (d.art === 'rechnung') datumZeit(w, 'ram:DueDateDateTime', d.faelligAm);
    w.schliesse('ram:SpecifiedTradePaymentTerms');
  }
  w.oeffne('ram:SpecifiedTradeSettlementHeaderMonetarySummation')
    .element('ram:LineTotalAmount', {}, betrag(d.nettoCent))
    .element('ram:TaxBasisTotalAmount', {}, betrag(d.nettoCent))
    .element('ram:TaxTotalAmount', { currencyID: 'EUR' }, betrag(d.steuerCent))
    .element('ram:GrandTotalAmount', {}, betrag(d.bruttoCent))
    .element('ram:DuePayableAmount', {}, betrag(d.bruttoCent))
    .schliesse('ram:SpecifiedTradeSettlementHeaderMonetarySummation');
  if (d.bezugNummer) {
    w.oeffne('ram:InvoiceReferencedDocument').element('ram:IssuerAssignedID', {}, d.bezugNummer);
    if (d.bezugDatum) datumZeit(w, 'ram:FormattedIssueDateTime', d.bezugDatum, true);
    w.schliesse('ram:InvoiceReferencedDocument');
  }
  w.schliesse('ram:ApplicableHeaderTradeSettlement').schliesse('rsm:SupplyChainTradeTransaction').schliesse('rsm:CrossIndustryInvoice');
  return w.toString();
}
