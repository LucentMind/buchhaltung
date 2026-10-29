import type { PdfKitDok } from './rechnungPdf';

export const FACTURX_DATEINAME = 'factur-x.xml';

const eigenschaft = (name: string, beschreibung: string) =>
  `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${beschreibung}</pdfaProperty:description></rdf:li>`;

/** XMP für Factur-X 1.0 / ZUGFeRD 2.x, Profil EN 16931; PDF/A verlangt die Beschreibung des fx-Schemas. */
export function facturXmp(): string {
  return `
<rdf:Description xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#" rdf:about="">
  <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
    <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
    <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
    <pdfaSchema:prefix>fx</pdfaSchema:prefix>
    <pdfaSchema:property><rdf:Seq>
      ${eigenschaft('DocumentFileName', 'Name of the embedded XML invoice file')}
      ${eigenschaft('DocumentType', 'INVOICE')}
      ${eigenschaft('Version', 'Version of the Factur-X XML schema')}
      ${eigenschaft('ConformanceLevel', 'Conformance level of the embedded XML invoice')}
    </rdf:Seq></pdfaSchema:property>
  </rdf:li></rdf:Bag></pdfaExtension:schemas>
</rdf:Description>
<rdf:Description xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#" rdf:about="">
  <fx:DocumentType>INVOICE</fx:DocumentType>
  <fx:DocumentFileName>${FACTURX_DATEINAME}</fx:DocumentFileName>
  <fx:Version>1.0</fx:Version>
  <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
</rdf:Description>`;
}

export function betteFacturXEin(doc: PdfKitDok, xml: string, erstellt: Date): void {
  doc.file(Buffer.from(xml, 'utf8'), { name: FACTURX_DATEINAME, type: 'text/xml', description: 'Rechnungsdaten (Factur-X/ZUGFeRD, EN 16931)', relationship: 'Alternative', creationDate: erstellt, modifiedDate: erstellt });
  doc.appendXML(facturXmp());
}
