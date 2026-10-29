import { describe, expect, it } from 'vitest';
import { erzeugeCii, PROFIL_EN16931, PROFIL_XRECHNUNG } from '../src/export/cii';
import { beispielDaten } from './rechnungDaten';

const wert = (xml: string, element: string) => xml.match(new RegExp(`<${element}(?: [^>]*)?>([^<]*)</${element}>`))?.[1];
const alle = (xml: string, element: string) => [...xml.matchAll(new RegExp(`<${element}(?: [^>]*)?>([^<]*)</${element}>`, 'g'))].map((m) => m[1]);

describe('CII', () => {
  it('ZUGFeRD EN 16931: Kennung, Summen, Zahlungsart', async () => {
    const xml = erzeugeCii(beispielDaten());
    expect(wert(xml, 'ram:ID')).toBe(PROFIL_EN16931);
    expect(wert(xml, 'ram:TypeCode')).toBe('380');
    expect(wert(xml, 'ram:LineTotalAmount')).toBe('1300.00');
    expect(wert(xml, 'ram:TaxBasisTotalAmount')).toBe('1300.00');
    expect(wert(xml, 'ram:TaxTotalAmount')).toBe('247.00');
    expect(wert(xml, 'ram:GrandTotalAmount')).toBe('1547.00');
    expect(wert(xml, 'ram:DuePayableAmount')).toBe('1547.00');
    expect(xml).toContain('<ram:TaxTotalAmount currencyID="EUR">247.00</ram:TaxTotalAmount>');
    expect(xml).toContain('<ram:IBANID>DE89370400440532013000</ram:IBANID>');
    expect(xml).toContain('<ram:ID schemeID="VA">DE999999999</ram:ID>');
    expect(xml).toContain('<ram:ID schemeID="FC">143/123/45678</ram:ID>');
    expect(xml).toContain('<udt:DateTimeString format="102">20261102</udt:DateTimeString>');
    expect(xml).toContain('<ram:BilledQuantity unitCode="C62">1.0000</ram:BilledQuantity>');
    // Reihenfolge nach Schema: Positionen vor Agreement, Agreement vor Delivery vor Settlement.
    const i = (s: string) => xml.indexOf(s);
    expect(i('<ram:IncludedSupplyChainTradeLineItem>')).toBeLessThan(i('<ram:ApplicableHeaderTradeAgreement>'));
    expect(i('<ram:ApplicableHeaderTradeAgreement>')).toBeLessThan(i('<ram:ApplicableHeaderTradeDelivery>'));
    expect(i('<ram:ApplicableHeaderTradeDelivery>')).toBeLessThan(i('<ram:ApplicableHeaderTradeSettlement>'));
    expect(i('<ram:SpecifiedTradeSettlementPaymentMeans>')).toBeLessThan(xml.lastIndexOf('<ram:ApplicableTradeTax>'));
    await expect(xml).toMatchFileSnapshot('__snapshots__/cii-zugferd.xml');
  });

  it('XRechnung: Kennung, Käuferreferenz, elektronische Adressen, Kontakt', async () => {
    const xml = erzeugeCii(beispielDaten({ format: 'xrechnung', kaeuferreferenz: '04011000-12345-67' }));
    expect(xml).toContain(`<ram:ID>${PROFIL_XRECHNUNG}</ram:ID>`);
    expect(wert(xml, 'ram:BuyerReference')).toBe('04011000-12345-67');
    expect(alle(xml, 'ram:URIID')).toEqual(['rechnung@muster-gmbh.de', 'rechnung@muster-gmbh.de', 'buchhaltung@kundenfirma.de']);
    expect(wert(xml, 'ram:PersonName')).toBe('Max Muster');
    expect(wert(xml, 'ram:CompleteNumber')).toBe('089 123456');
    await expect(xml).toMatchFileSnapshot('__snapshots__/cii-xrechnung.xml');
  });

  it('Rechnungskorrektur: 381 mit Verweis, positive Beträge; Leistungsdatum ohne Zeitraum', async () => {
    const xml = erzeugeCii(beispielDaten({ art: 'korrektur', nummer: 'R-00013', bezugNummer: 'R-00012', bezugDatum: '2026-11-02', leistungBis: null }));
    expect(wert(xml, 'ram:TypeCode')).toBe('381');
    expect(xml).toMatch(/<ram:InvoiceReferencedDocument>\s*<ram:IssuerAssignedID>R-00012<\/ram:IssuerAssignedID>/);
    expect(xml).toContain('<ram:ActualDeliverySupplyChainEvent>');
    expect(xml).not.toContain('<ram:BillingSpecifiedPeriod>');
    expect(wert(xml, 'ram:GrandTotalAmount')).toBe('1547.00');
    await expect(xml).toMatchFileSnapshot('__snapshots__/cii-korrektur.xml');
  });

  it('BR-CO-26: Handelsregisternummer als BT-30, auch ohne USt-IdNr.', () => {
    const d = beispielDaten();
    d.absender = { ...d.absender, ustId: '' };
    const xml = erzeugeCii(d);
    expect(xml).toMatch(/<ram:Name>[^<]*<\/ram:Name>\s*<ram:SpecifiedLegalOrganization>\s*<ram:ID>[^<]+<\/ram:ID>\s*<\/ram:SpecifiedLegalOrganization>\s*<ram:DefinedTradeContact>/);
    expect(xml).toContain(`<ram:ID>${d.absender.handelsregisternummer}</ram:ID>`);
    expect(xml).not.toContain('schemeID="VA">DE999999999');
    expect(xml).toContain('schemeID="FC"');
  });

  it('Zahlungsbedingungen nur mit Inhalt', () => {
    const korrektur = erzeugeCii(beispielDaten({ art: 'korrektur', nummer: 'R-00013', bezugNummer: 'R-00012', bezugDatum: '2026-11-02', leistungBis: null, zahlungstext: '' }));
    expect(korrektur).not.toContain('<ram:SpecifiedTradePaymentTerms');
    expect(erzeugeCii(beispielDaten({ zahlungstext: '' }))).toContain('<ram:DueDateDateTime>');
  });

  it('0 %: Kategorie E mit Befreiungsgrund; Sonderzeichen maskiert', () => {
    const d = beispielDaten({ betreff: 'A & B <Test>' });
    d.positionen = [{ ...d.positionen[0]!, steuersatz: 0, befreiungsgrund: 'Steuerfrei nach § 4 Nr. 8 UStG' }];
    d.steuer = [{ satz: 0, nettoCent: 130_000, steuerCent: 0, befreiungsgrund: 'Steuerfrei nach § 4 Nr. 8 UStG' }];
    d.steuerCent = 0;
    d.bruttoCent = 130_000;
    const xml = erzeugeCii(d);
    expect(alle(xml, 'ram:CategoryCode')).toEqual(['E', 'E']);
    expect(wert(xml, 'ram:ExemptionReason')).toBe('Steuerfrei nach § 4 Nr. 8 UStG');
    expect(xml).toContain('A &amp; B &lt;Test&gt;');
  });
});
