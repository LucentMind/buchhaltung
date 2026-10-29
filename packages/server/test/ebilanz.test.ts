import type { FastifyInstance } from 'fastify';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { betriebsvermoegensvergleich, ebilanzDaten, pruefeEbilanz } from '../src/dienste/ebilanz';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { xbrlInstanz } from '../src/export/xbrl';
import { XmlWriter } from '../src/export/xml';
import { setzeMusterStammdaten, testDb } from './helfer';

let app: FastifyInstance;
let db: Db;
let ordner: string;

async function buche(datum: string, bruttoCent: number, gegenkonto: string, richtung: 'ausgabe' | 'einnahme', steuerschluessel = 'KEIN') {
  const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum, text: `Buchung ${gegenkonto}`, richtung, bruttoCent, finanzkonto: '1200', gegenkonto, steuerschluessel } });
  expect(res.statusCode).toBe(201);
}

beforeEach(async () => {
  db = testDb();
  setzeMusterStammdaten(db);
  ordner = mkdtempSync(join(tmpdir(), 'ebilanz-'));
  app = buildApp({ db, datenOrdner: ordner, jetzt: () => Date.UTC(2026, 2, 1) });
  await app.ready();
  await buche('2025-01-10', 2_500_000, '0800', 'einnahme');
  await buche('2025-03-01', 11_900, '8400', 'einnahme', 'UST19');
  await buche('2025-04-01', 3_490, '4970', 'ausgabe');
});
afterEach(async () => {
  await app.close();
  rmSync(ordner, { recursive: true, force: true });
});

describe('XmlWriter', () => {
  it('maskiert Text und Attribute und rückt ein', () => {
    const x = new XmlWriter().oeffne('a', { b: '1 & "2"' }).element('c', {}, '<x> & ü').element('d', { e: 'f' }, null).schliesse('a').toString();
    expect(x).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<a b="1 &amp; &quot;2&quot;">\n  <c>&lt;x&gt; &amp; ü</c>\n  <d e="f"/>\n</a>\n');
  });

  it('entfernt in XML unzulässige Steuerzeichen und behält Tab, LF und CR', () => {
    const x = new XmlWriter().element('a', { b: 'x\u0000y' }, 'a\u0001\u0008b\tc\nd\re\u001f').toString();
    expect(x).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<a b="xy">ab\tc\nd\re</a>\n');
  });
});

describe('E-Bilanz', () => {
  it('prüft und liefert vorläufigen Status für offene Jahre', () => {
    const p = pruefeEbilanz(db, new Geschaeftsjahre(db), 2025);
    expect(p.fehler).toEqual([]);
    expect(p.status).toBe('V');
    expect(p.version).toBe('6.9');
    expect(p.warnungen.join(' ')).toMatch(/nicht abgeschlossen/);
    expect(p.konten.find((k) => k.konto === '1776')).toMatchObject({ saldoCent: -1_900, position: 'bs.eqLiab.liab.other.theroffTax.vat' });
  });

  it('warnt bei einem nach dem Abschluss geänderten Jahr mit passendem Text', () => {
    db.prepare("UPDATE geschaeftsjahr SET status = 'geaendert_nach_abschluss' WHERE jahr = 2025").run();
    const p = pruefeEbilanz(db, new Geschaeftsjahre(db), 2025);
    expect(p.status).toBe('V');
    expect(p.warnungen).toHaveLength(1);
    expect(p.warnungen[0]).toMatch(/nach dem Abschluss geändert; Abschlussablauf erneut durchlaufen/);
    expect(p.warnungen[0]).not.toMatch(/nicht abgeschlossen/);
  });

  it('meldet Konten ohne Zuordnung und unvollständige Stammdaten', () => {
    db.prepare("UPDATE konto SET taxonomie_position = NULL WHERE nummer = '4970'").run();
    db.prepare("UPDATE stammdaten SET steuernummer = ''").run();
    const p = pruefeEbilanz(db, new Geschaeftsjahre(db), 2025);
    expect(p.fehler.map((f) => f.code).sort()).toEqual(['STAMMDATEN', 'ZUORDNUNG']);
    expect(p.fehler.find((f) => f.code === 'ZUORDNUNG')?.konto).toBe('4970');
    expect(() => ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date())).toThrow(/E-Bilanz/);
  });

  it('rechnet die Steuernummer nach dem Land der Stammdaten um', () => {
    db.prepare("UPDATE stammdaten SET bundesland = 'NW', steuernummer = '133/8150/8159'").run();
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1))));
    expect(x).toContain('>5133081508159</xbrli:identifier>');
    expect(x).toContain('>5133</de-gcd:genInfo.company.id.idNo.type.companyId.BF4>');
  });

  it('erzeugt eine XBRL-Instanz mit GCD, Werten, NIL-Mussfeldern und Kontennachweis', () => {
    const d = ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1)));
    const x = xbrlInstanz(d);
    expect(x).toContain('xlink:href="http://www.xbrl.de/taxonomies/de-gaap-ci-2025-04-01/de-gaap-ci-2025-04-01-shell-fiscal-microbilg.xsd"');
    expect(x).toContain('xlink:href="http://www.xbrl.de/taxonomies/de-gcd-2025-04-01/de-gcd-2025-04-01-shell.xsd"');
    expect(x).toContain('<xbrli:identifier scheme="http://www.rzf-nrw.de/Steuernummer">9181081508155</xbrli:identifier>');
    expect(x).toContain('<de-gcd:genInfo.company.id.idNo.type.companyId.ST13 contextRef="D-AKTJAHR">9181081508155</de-gcd:genInfo.company.id.idNo.type.companyId.ST13>');
    expect(x).toContain('<de-gcd:genInfo.company.id.idNo.type.companyId.BF4 contextRef="D-AKTJAHR">9181</de-gcd:genInfo.company.id.idNo.type.companyId.BF4>');
    expect(x).toContain('<de-gcd:genInfo.report.id.reportStatus.reportStatus.V contextRef="D-AKTJAHR">vorläufig</de-gcd:genInfo.report.id.reportStatus.reportStatus.V>');
    expect(x).toContain('<de-gaap-ci:bs.ass.currAss.cashEquiv.bank contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">25084.10</de-gaap-ci:bs.ass.currAss.cashEquiv.bank>');
    expect(x).toContain('<de-gaap-ci:bs.ass contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">25084.10</de-gaap-ci:bs.ass>');
    expect(x).toContain('<de-gaap-ci:bs.eqLiab contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">25084.10</de-gaap-ci:bs.eqLiab>');
    expect(x).toContain('<de-gaap-ci:bs.eqLiab.equity.netIncome contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">65.10</de-gaap-ci:bs.eqLiab.equity.netIncome>');
    expect(x).toContain('<de-gaap-ci:ismi.netIncome contextRef="D-AKTJAHR" unitRef="EUR" decimals="2">65.10</de-gaap-ci:ismi.netIncome>');
    expect(x).toMatch(/<de-gaap-ci:bs\.ass\.currAss\.cashEquiv\.cash contextRef="I-AKTJAHR" unitRef="EUR" xsi:nil="true"\/>/);
    expect(x).toContain('<de-gaap-ci:detailedInformation.accountbalances.positionName contextRef="D-AKTJAHR">de-gaap-ci:bs.ass.currAss.cashEquiv.bank</de-gaap-ci:detailedInformation.accountbalances.positionName>');
    expect(x).not.toContain('9990');
    // Zusatz: Anschrift aus den Stammdaten, fehlende GCD-Mussfelder als NIL, Tupelreihenfolge ST13, STID, STWID, BF4
    expect(x).toContain('<de-gcd:genInfo.company.id.location.street contextRef="D-AKTJAHR">Musterstraße</de-gcd:genInfo.company.id.location.street>');
    expect(x).toMatch(/companyId\.ST13 [^\n]*\n\s*<de-gcd:genInfo\.company\.id\.idNo\.type\.companyId\.STID contextRef="D-AKTJAHR" xsi:nil="true"\/>\n\s*<de-gcd:genInfo\.company\.id\.idNo\.type\.companyId\.STWID [^\n]*\n\s*<de-gcd:genInfo\.company\.id\.idNo\.type\.companyId\.BF4 /);
  });

  it('enthält den steuerlichen Betriebsvermögensvergleich: BV = Eigenkapital, Gewinn = GuV, Einlage aus der Kapitaländerung', () => {
    const d = ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1)));
    expect(d.bvv).toEqual({ endeCent: 2_506_510, vorjahrCent: 0, ergebnisCent: 6_510, einlagenCent: 2_500_000, entnahmenCent: 0 });
    const x = xbrlInstanz(d);
    const fakt = (name: string, wert: string) => `<de-gaap-ci:BVV.${name} contextRef="D-AKTJAHR" unitRef="EUR" decimals="2">${wert}</de-gaap-ci:BVV.${name}>`;
    expect(x).toContain('<de-gcd:genInfo.report.id.reportElement.reportElements.BVV contextRef="D-AKTJAHR">Steuerlicher Betriebsvermögensvergleich</de-gcd:genInfo.report.id.reportElement.reportElements.BVV>');
    expect(x).toContain(fakt('profitLoss', '65.10'));
    expect(x).toContain(fakt('profitLoss.assetsCurrentYear', '25065.10'));
    expect(x).toContain(fakt('profitLoss.assetsPreviousYear', '0.00'));
    expect(x).toContain(fakt('profitLoss.assetsPreviousYear.assets', '0.00'));
    expect(x).toContain(fakt('profitLoss.contribution', '25000.00'));
    expect(x).toContain(fakt('profitLoss.withdrawalDistrib', '0.00'));
  });

  it('Betriebsvermögensvergleich im Folgejahr: Vorjahres-BV aus der Vorjahresbilanz, ohne Einlage', async () => {
    for (const schritt of ['ust', 'ergebnis', 'verwendung']) {
      expect((await app.inject({ method: 'POST', url: `/api/geschaeftsjahre/2025/abschluss/${schritt}`, payload: {} })).statusCode).toBe(201);
    }
    await buche('2026-02-01', 50_000, '4970', 'ausgabe');
    expect(betriebsvermoegensvergleich(db, 2026)).toEqual({ endeCent: 2_456_510, vorjahrCent: 2_506_510, ergebnisCent: -50_000, einlagenCent: 0, entnahmenCent: 0 });
  });

  it('meldet GuV-Bestandteil und GCD-Mussfelder einer GmbH', () => {
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1))));
    const gcd = (name: string, wert: string) => `<de-gcd:${name} contextRef="D-AKTJAHR">${wert}</de-gcd:${name}>`;
    expect(x).toContain(gcd('genInfo.report.id.reportElement.reportElements.GuV', 'GuV'));
    expect(x).toContain(gcd('genInfo.report.id.reportElement.reportElements.GuVMicroBilG', 'GuV nach MicroBilG'));
    expect(x).toContain(gcd('genInfo.report.id.accountingStandard.accountingStandard.HAOE', 'deutsches Handelsrecht (sog. Einheitsbilanz)'));
    expect(x).not.toContain('accountingStandard.HGBM');
    expect(x).not.toContain('genInfo.report.id.reportType');
    expect(x).toContain(gcd('genInfo.company.id.location.country', 'Deutschland'));
    expect(x).toContain('<de-gcd:genInfo.company.id.business contextRef="D-AKTJAHR" xsi:nil="true"/>');
    expect(x).toMatch(/<de-gcd:genInfo\.company\.id\.incomeClassification>\n\s*<de-gcd:genInfo\.company\.id\.incomeClassification\.trade contextRef="D-AKTJAHR">Einkünfte aus Gewerbebetrieb</);
    expect(x).toMatch(/<de-gcd:genInfo\.company\.id\.entityWithTaxablePurposeBusiness>\n\s*<de-gcd:genInfo\.company\.id\.entityWithTaxablePurposeBusiness\.normal contextRef="D-AKTJAHR">/);
    expect(x).toContain('<de-gcd:genInfo.company.id.domesticBranchOfForeignCompany xsi:nil="true"/>');
    expect(x).toContain('<de-gcd:genInfo.company.id.shareholder xsi:nil="true"/>');
    // Nur bei Sonder-/Ergänzungsbilanzen von Personengesellschaften
    expect(x).not.toContain('genInfo.report.id.accordingTo');
  });

  it('meldet die Art des Berichts nur in Taxonomie 6.8', async () => {
    await buche('2024-06-01', 1_000_000, '0800', 'einnahme');
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2024, new Date(Date.UTC(2026, 2, 1))));
    expect(x).toContain('xlink:href="http://www.xbrl.de/taxonomies/de-gcd-2024-04-01/de-gcd-2024-04-01-shell.xsd"');
    expect(x).toContain('<de-gcd:genInfo.report.id.reportType.reportType.JA contextRef="D-AKTJAHR">Jahresabschluss</de-gcd:genInfo.report.id.reportType.reportType.JA>');
  });

  it('POST schreibt die Datei, setzt ebilanz_exportiert_am und listet sie', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/exporte/ebilanz/2025' });
    expect(res.statusCode).toBe(200);
    expect(res.json().dateien).toEqual(['ebilanz-2025.xbrl']);
    expect(readFileSync(join(ordner, 'exports', 'ebilanz-2025.xbrl'), 'utf8')).toMatch(/^<\?xml/);
    expect((db.prepare('SELECT ebilanz_exportiert_am AS t FROM geschaeftsjahr WHERE jahr = 2025').get() as { t: string | null }).t).toBe('2026-03-01T00:00:00.000Z');
    const liste = (await app.inject({ method: 'GET', url: '/api/exporte' })).json();
    expect(liste.map((d: { name: string }) => d.name)).toContain('ebilanz-2025.xbrl');
    const datei = await app.inject({ method: 'GET', url: '/api/exporte/dateien/ebilanz-2025.xbrl' });
    expect(datei.headers['content-disposition']).toBe('attachment; filename="ebilanz-2025.xbrl"');
    expect((await app.inject({ method: 'GET', url: '/api/exporte/dateien/..%2Fbuchhaltung.sqlite' })).statusCode).toBe(400);
  });

  it('kennzeichnet die Übermittlung standardmäßig als erstmalig', () => {
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1))));
    expect(x).toMatch(/<de-gcd:genInfo\.report\.id\.revisionStatus>\n\s*<de-gcd:genInfo\.report\.id\.revisionStatus\.revisionStatus\.E contextRef="D-AKTJAHR">erstmalig</);
  });

  it('POST übernimmt die gewählte Berichtigungskennung in die XBRL-Datei', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/exporte/ebilanz/2025', payload: { revisionStatus: 'B' } });
    expect(res.statusCode, res.body).toBe(200);
    const x = readFileSync(join(ordner, 'exports', 'ebilanz-2025.xbrl'), 'utf8');
    expect(x).toContain('<de-gcd:genInfo.report.id.revisionStatus.revisionStatus.B contextRef="D-AKTJAHR">berichtigt</de-gcd:genInfo.report.id.revisionStatus.revisionStatus.B>');
    expect(x).not.toContain('revisionStatus.revisionStatus.E');
    const sk = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1)), 'sK'));
    expect(sk).toContain('<de-gcd:genInfo.report.id.revisionStatus.revisionStatus.sK contextRef="D-AKTJAHR">sonstige Korrektur</de-gcd:genInfo.report.id.revisionStatus.revisionStatus.sK>');
  });

  it('POST lehnt die Kennung „Korrektur durch Finanzverwaltung“ und unbekannte Werte ab', async () => {
    for (const revisionStatus of ['K', 'X']) {
      const res = await app.inject({ method: 'POST', url: '/api/exporte/ebilanz/2025', payload: { revisionStatus } });
      expect(res.statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: '/api/exporte' })).json()).toEqual([]);
  });

  it('POST mit Prüffehlern liefert 422 und keine Datei', async () => {
    db.prepare("UPDATE konto SET taxonomie_position = NULL WHERE nummer = '4970'").run();
    const res = await app.inject({ method: 'POST', url: '/api/exporte/ebilanz/2025' });
    expect(res.statusCode).toBe(422);
    expect(res.json().fehler.code).toBe('EBILANZ_PRUEFUNG');
    expect((await app.inject({ method: 'GET', url: '/api/exporte' })).json()).toEqual([]);
  });

  it('schreibt die Kontensalden als XLSX und CSV ohne 9990', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/exporte/kontensalden/2025' });
    expect(res.json().dateien).toEqual(['ebilanz-kontensalden-2025.xlsx', 'ebilanz-kontensalden-2025.csv']);
    const csv = readFileSync(join(ordner, 'exports', 'ebilanz-kontensalden-2025.csv'), 'utf8');
    expect(csv.slice(1).split('\r\n')[0]).toBe('Kontonummer;Kontobezeichnung;Saldo;Taxonomie-Position');
    expect(csv).toContain('0800;Gezeichnetes Kapital;-25000,00;bs.eqLiab.equity.subscribed.corp');
    expect(csv).toContain('8400;Erlöse 19 % USt;-100,00;');
    const wb = XLSX.read(readFileSync(join(ordner, 'exports', 'ebilanz-kontensalden-2025.xlsx')));
    const zeilen = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]!]!, { header: 1 });
    expect(zeilen[0]).toEqual(['Kontonummer', 'Kontobezeichnung', 'Saldo', 'Taxonomie-Position']);
    expect(zeilen).toContainEqual(['1200', 'Bank', 25084.1, 'bs.ass.currAss.cashEquiv.bank']);
  });

  it('meldet Konten auf Oberpositionen, deren Unterpositionen ebenfalls ausgegeben werden', async () => {
    await buche('2025-05-01', 50_000, '1400', 'ausgabe');
    await buche('2025-05-02', 20_000, '1360', 'ausgabe');
    db.prepare("UPDATE konto SET taxonomie_position = 'bs.ass.currAss.receiv.trade' WHERE nummer = '1400'").run();
    db.prepare("UPDATE konto SET taxonomie_position = 'bs.ass.currAss.receiv.trade.other' WHERE nummer = '1360'").run();
    const text = 'Konto 1400 ist auf die Oberposition bs.ass.currAss.receiv.trade gebucht, die eBilanz-Online aus ihren Unterpositionen errechnet; Konto einer Unterposition zuordnen';
    expect(pruefeEbilanz(db, new Geschaeftsjahre(db), 2025).fehler).toEqual([{ code: 'ZUORDNUNG', konto: '1400', text }]);
    expect(() => ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date())).toThrow(/E-Bilanz/);
    // Auch allein: das Mussfeld „gegen Gesellschafter“ wird als NIL ausgegeben, eBilanz-Online setzt die Summe dann auf 0.
    db.prepare("UPDATE konto SET taxonomie_position = 'bs.ass.currAss.cashEquiv.bank' WHERE nummer = '1360'").run();
    expect(pruefeEbilanz(db, new Geschaeftsjahre(db), 2025).fehler).toEqual([{ code: 'ZUORDNUNG', konto: '1400', text }]);
    db.prepare("UPDATE konto SET taxonomie_position = 'bs.ass.currAss.receiv.trade.other' WHERE nummer = '1400'").run();
    expect(pruefeEbilanz(db, new Geschaeftsjahre(db), 2025).fehler).toEqual([]);
  });

  it('ordnet 1400 den übrigen Forderungen zu, sodass die Summe der Forderungen aus den Unterpositionen entsteht', async () => {
    await buche('2025-05-01', 50_000, '1400', 'ausgabe');
    expect((db.prepare("SELECT taxonomie_position AS p FROM konto WHERE nummer = '1400'").get() as { p: string }).p).toBe('bs.ass.currAss.receiv.trade.other');
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1))));
    expect(x).toContain('<de-gaap-ci:bs.ass.currAss.receiv.trade.other contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">500.00</de-gaap-ci:bs.ass.currAss.receiv.trade.other>');
    expect(x).toContain('<de-gaap-ci:bs.ass.currAss.receiv.trade contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">500.00</de-gaap-ci:bs.ass.currAss.receiv.trade>');
  });

  it('liefert für ein abgeschlossenes Jahr Status E ohne Sammelkonto 9990', async () => {
    for (const schritt of ['ergebnis', 'verwendung']) {
      const res = await app.inject({ method: 'POST', url: `/api/geschaeftsjahre/2025/abschluss/${schritt}` });
      expect(res.statusCode, res.body).toBe(201);
    }
    const zeilen9990 = db.prepare("SELECT COUNT(*) AS n FROM buchungszeile z JOIN konto k ON k.id = z.konto_id WHERE k.nummer = '9990'").get() as { n: number };
    expect(zeilen9990.n).toBe(2);
    // Abschließen über den Status: der Abschlussdienst verlangt zusätzlich USt-Verrechnung und Steuerrückstellungen,
    // die das Ergebnis (Rückstellungen) verändern würden.
    db.prepare("UPDATE geschaeftsjahr SET status = 'abgeschlossen', abgeschlossen_am = '2026-03-01T00:00:00.000Z' WHERE jahr = 2025").run();
    const p = pruefeEbilanz(db, new Geschaeftsjahre(db), 2025);
    expect(p.fehler).toEqual([]);
    expect(p.status).toBe('E');
    expect(p.warnungen).toEqual([]);
    expect(p.konten.map((k) => k.konto)).not.toContain('9990');
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1))));
    expect(x).not.toContain('9990');
    expect(x).toContain('<de-gcd:genInfo.report.id.reportStatus.reportStatus.E contextRef="D-AKTJAHR">endgültig</de-gcd:genInfo.report.id.reportStatus.reportStatus.E>');
    expect(x).toContain('<de-gaap-ci:bs.eqLiab.equity.netIncome contextRef="I-AKTJAHR" unitRef="EUR" decimals="2">65.10</de-gaap-ci:bs.eqLiab.equity.netIncome>');
    expect(x).toContain('<de-gaap-ci:ismi.netIncome contextRef="D-AKTJAHR" unitRef="EUR" decimals="2">65.10</de-gaap-ci:ismi.netIncome>');
    expect((await app.inject({ method: 'POST', url: '/api/exporte/kontensalden/2025' })).statusCode).toBe(200);
    const csv = readFileSync(join(ordner, 'exports', 'ebilanz-kontensalden-2025.csv'), 'utf8');
    expect(csv.split('\r\n').filter((z) => z.startsWith('9990;'))).toEqual([]);
  });

  it('setzt das Erstellungsdatum in der Zeitzone Europe/Berlin', () => {
    const x = xbrlInstanz(ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 1, 28, 23, 30))));
    expect(x).toContain('<de-gcd:genInfo.doc.id.generationDate contextRef="D-AKTJAHR">2026-03-01</de-gcd:genInfo.doc.id.generationDate>');
  });

  it('wirft im Kontennachweis bei einer Position ohne Wert', () => {
    const d = ebilanzDaten(db, new Geschaeftsjahre(db), 2025, new Date(Date.UTC(2026, 2, 1)));
    const fremd = { konto: '1234', name: 'X', typ: 'aktiv' as const, saldoCent: 1, position: 'gibt.es.nicht', teil: 'bilanz' as const };
    expect(() => xbrlInstanz({ ...d, konten: [...d.konten, fremd] })).toThrow(/gibt\.es\.nicht/);
  });

  it('Kontensalden für ein unbekanntes Jahr liefern 404', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/exporte/kontensalden/2099' })).statusCode).toBe(404);
  });
});
