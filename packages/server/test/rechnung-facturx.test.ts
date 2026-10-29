import { describe, expect, it } from 'vitest';
import { erzeugeCii } from '../src/export/cii';
import { rechnungPdf } from '../src/export/rechnungPdf';
import { beispielDaten } from './rechnungDaten';

describe('Factur-X', () => {
  it('bettet factur-x.xml als Alternative ein und ergänzt die XMP-Metadaten', async () => {
    const d = beispielDaten();
    const pdf = (await rechnungPdf(d, { erstellt: new Date('2026-11-02T10:00:00Z'), xml: erzeugeCii(d) })).toString('latin1');
    expect(pdf).toContain('/AFRelationship /Alternative');
    expect(pdf).toContain('(factur-x.xml)');
    expect(pdf).toContain('/EmbeddedFiles');
    expect(pdf).toMatch(/\/AF \[\d+ 0 R\]/);
    expect(pdf).toContain('<fx:DocumentType>INVOICE</fx:DocumentType>');
    expect(pdf).toContain('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>');
    expect(pdf).toContain('<fx:Version>1.0</fx:Version>');
    expect(pdf).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>');
    expect(pdf).toContain('<pdfaSchema:prefix>fx</pdfaSchema:prefix>');
    expect(pdf).toContain('<pdfaid:part>3</pdfaid:part>');
  });

  it('ohne XML kein Anhang', async () => {
    const pdf = (await rechnungPdf(beispielDaten(), { erstellt: new Date() })).toString('latin1');
    expect(pdf).not.toContain('factur-x.xml');
  });
});
