import { describe, expect, it } from 'vitest';
import { gleicheAb, namePasst, type AbgleichPosten } from '../src/dienste/rechnung/abgleich';
import { entwurf, rechnungsApp } from './rechnungHelfer';

const P = (x: Partial<AbgleichPosten>): AbgleichPosten => ({ rechnungId: 1, kundeId: 1, kundeName: 'Kundenfirma GmbH', nummer: 'R-00012', offenCent: 154_700, rechnungsdatum: '2026-11-02', ...x });

describe('gleicheAb', () => {
  it('sicher: Nummer und Betrag', () => {
    expect(gleicheAb({ betragCent: 154_700, text: 'Kundenfirma GmbH · RE R 00012', gegenpartei: 'KUNDENFIRMA GMBH' }, [P({})])).toEqual({
      stufe: 'sicher', kundeId: 1, teile: [{ rechnungId: 1, nummer: 'R-00012', betragCent: 154_700 }], gruende: ['Rechnungsnummer im Verwendungszweck', 'Betrag gleich', 'Name passt'],
    });
  });

  it('Sammelzahlung in der Reihenfolge des Textes', () => {
    const v = gleicheAb({ betragCent: 309_400, text: 'Kundenfirma · R-00013, R-00012', gegenpartei: 'Kundenfirma GmbH' }, [P({}), P({ rechnungId: 2, nummer: 'R-00013' })]);
    expect(v).toMatchObject({ stufe: 'sicher', teile: [{ nummer: 'R-00013', betragCent: 154_700 }, { nummer: 'R-00012', betragCent: 154_700 }] });
  });

  it('wahrscheinlich: Nummer und Name, Betrag kleiner', () => {
    expect(gleicheAb({ betragCent: 100_000, text: 'R-00012', gegenpartei: 'Kundenfirma' }, [P({})])).toMatchObject({ stufe: 'wahrscheinlich', teile: [{ betragCent: 100_000 }] });
  });

  it('wahrscheinlich: Betrag und Name ohne Nummer; kein Vorschlag bei nur einem Signal', () => {
    expect(gleicheAb({ betragCent: 154_700, text: 'Oktober', gegenpartei: 'Kundenfirma GmbH' }, [P({})])).toMatchObject({ stufe: 'wahrscheinlich' });
    expect(gleicheAb({ betragCent: 154_700, text: 'Oktober', gegenpartei: 'Andere AG' }, [P({})])).toBeNull();
    expect(gleicheAb({ betragCent: 154_700, text: 'R-000120', gegenpartei: 'Andere AG' }, [P({})])).toBeNull();
  });

  it('Nummer mit führender Ziffer matcht nicht mitten in einer längeren Nummer', () => {
    const p = P({ nummer: '2024-001' });
    expect(gleicheAb({ betragCent: 154_700, text: 'Rechnung 12024001', gegenpartei: 'Andere AG' }, [p])).toBeNull();
    expect(gleicheAb({ betragCent: 154_700, text: 'Rechnung 2024-001', gegenpartei: 'Kundenfirma GmbH' }, [p])).toMatchObject({ stufe: 'sicher' });
  });

  it('Sammelzahlung über mehrere Kunden ist nie sicher', () => {
    const posten = [P({}), P({ rechnungId: 2, kundeId: 2, kundeName: 'Zweitfirma GmbH', nummer: 'R-00013' })];
    const mitName = gleicheAb({ betragCent: 154_700, text: 'Kundenfirma · R-00012, R-00013', gegenpartei: 'Kundenfirma GmbH' }, posten);
    expect(mitName).toMatchObject({ stufe: 'wahrscheinlich', kundeId: 1, teile: [{ rechnungId: 1, betragCent: 154_700 }] });
    expect(gleicheAb({ betragCent: 154_700, text: 'R-00012, R-00013', gegenpartei: 'Andere AG' }, posten)).toBeNull();
  });

  it('Namensvergleich ohne Rechtsform und kurze Wörter', () => {
    expect(namePasst('Kundenfirma GmbH', 'KUNDENFIRMA GMBH & CO KG')).toBe(true);
    expect(namePasst('Muster Software GmbH', 'Muster Holding')).toBe(false);
  });
});

describe('Bank-Import mit Rechnungszahlung', () => {
  it('Vorschau schlägt die Rechnung vor, Übernehmen bucht und ordnet zu', async () => {
    const ctx = await rechnungsApp();
    try {
      const r = (await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben` })).json();
      const profil = (await ctx.app.inject({ method: 'POST', url: '/api/bankimport/profile', payload: { name: 'Test', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0, spalteDatum: 'Datum', spalteBetrag: 'Betrag', spalteText: 'Text', spalteEmpfaenger: null, spalteSender: null, spalteZweck: null, spalteSaldo: null, datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',' } })).json();
      const csv = 'Datum;Betrag;Text\n10.11.2026;1547,00;KUNDENFIRMA GMBH R-00012\n';
      const g = '----bank';
      const vorschau = await ctx.app.inject({
        method: 'POST', url: `/api/bankimport/vorschau?profilId=${profil.id}`,
        payload: Buffer.concat([Buffer.from(`--${g}\r\nContent-Disposition: form-data; name="datei"; filename="k.csv"\r\nContent-Type: text/csv\r\n\r\n`), Buffer.from(csv), Buffer.from(`\r\n--${g}--\r\n`)]),
        headers: { 'content-type': `multipart/form-data; boundary=${g}` },
      });
      const zeile = vorschau.json()[0];
      expect(zeile.vorschlag).toMatchObject({ quelle: 'rechnung', gegenkonto: '1400', rechnung: { stufe: 'sicher', teile: [{ rechnungId: r.id }] } });
      const ueb = await ctx.app.inject({ method: 'POST', url: '/api/bankimport/uebernehmen', payload: { profilId: profil.id, zeilen: [{ datum: '2026-11-10', betragCent: 154_700, text: zeile.text, gegenkonto: '1400', steuerschluessel: 'KEIN', aktion: 'buchen', kundeId: 1, rechnungen: [{ rechnungId: r.id, betragCent: 154_700 }] }] } });
      expect(ueb.statusCode, ueb.body).toBe(200);
      expect((await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}` })).json()).toMatchObject({ offenCent: 0, zahlstatus: 'bezahlt' });

      const zweite = await ctx.app.inject({
        method: 'POST', url: `/api/bankimport/vorschau?profilId=${profil.id}`,
        payload: Buffer.concat([Buffer.from(`--${g}\r\nContent-Disposition: form-data; name="datei"; filename="k.csv"\r\nContent-Type: text/csv\r\n\r\n`), Buffer.from(csv), Buffer.from(`\r\n--${g}--\r\n`)]),
        headers: { 'content-type': `multipart/form-data; boundary=${g}` },
      });
      const erneut = zweite.json()[0];
      expect(erneut.duplikat).toBe(true);
      expect(erneut.vorschlag?.rechnung).toBeUndefined();
    } finally {
      await ctx.aufraeumen();
    }
  });
});

describe('Bank-Import: Kundenzahlungen ohne Rechnungsbezug', () => {
  const g = '----bank';
  async function vorbereiten() {
    const ctx = await rechnungsApp();
    const profil = (await ctx.app.inject({ method: 'POST', url: '/api/bankimport/profile', payload: { name: 'Test', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0, spalteDatum: 'Datum', spalteBetrag: 'Betrag', spalteText: 'Text', spalteEmpfaenger: null, spalteSender: null, spalteZweck: null, spalteSaldo: null, datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',' } })).json();
    const vorschau = async (zeile: string) => {
      const res = await ctx.app.inject({
        method: 'POST', url: `/api/bankimport/vorschau?profilId=${profil.id}`,
        payload: Buffer.concat([Buffer.from(`--${g}\r\nContent-Disposition: form-data; name="datei"; filename="k.csv"\r\nContent-Type: text/csv\r\n\r\n`), Buffer.from(`Datum;Betrag;Text\n${zeile}\n`), Buffer.from(`\r\n--${g}--\r\n`)]),
        headers: { 'content-type': `multipart/form-data; boundary=${g}` },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json()[0];
    };
    const uebernehmen = (zeile: object) => ctx.app.inject({ method: 'POST', url: '/api/bankimport/uebernehmen', payload: { profilId: profil.id, zeilen: [{ steuerschluessel: 'KEIN', vorlageId: null, entgeltCent: 0, ...zeile }] } });
    const festschreiben = async () => (await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben` })).json();
    return { ctx, vorschau, uebernehmen, festschreiben };
  }

  it('nutzt keine frühere Rechnungszahlung (1400) als Historien-Vorschlag', async () => {
    const { ctx, vorschau, uebernehmen, festschreiben } = await vorbereiten();
    try {
      const r = await festschreiben();
      const z = await vorschau('10.11.2026;1547,00;KUNDENFIRMA GMBH R-00012');
      expect((await uebernehmen({ datum: '2026-11-10', betragCent: 154_700, text: z.text, gegenkonto: '1400', aktion: 'buchen', kundeId: 1, rechnungen: [{ rechnungId: r.id, betragCent: 154_700 }] })).statusCode).toBe(200);
      expect((await vorschau('20.11.2026;100,00;KUNDENFIRMA GMBH Bonus')).vorschlag).toBeNull();
    } finally {
      await ctx.aufraeumen();
    }
  });

  it('Kunde mit offenen Rechnungen: Hinweis statt alter 8400-Kontierung', async () => {
    const { ctx, vorschau, uebernehmen, festschreiben } = await vorbereiten();
    try {
      const alt = await vorschau('01.10.2026;500,00;KUNDENFIRMA GMBH Anzahlung');
      expect((await uebernehmen({ datum: '2026-10-01', betragCent: 50_000, text: alt.text, gegenkonto: '8400', steuerschluessel: 'UST19', aktion: 'buchen' })).statusCode).toBe(200);
      expect((await vorschau('05.10.2026;500,00;KUNDENFIRMA GMBH Anzahlung 2')).vorschlag).toMatchObject({ quelle: 'historie', gegenkonto: '8400' });
      await festschreiben();
      expect((await vorschau('20.11.2026;500,00;KUNDENFIRMA GMBH Teilzahlung')).vorschlag).toEqual({
        quelle: 'kunde', vorlageId: null, name: 'Kunde mit offenen Rechnungen – Zahlung zuordnen', gegenkonto: null, steuerschluessel: 'KEIN', kundeId: 1,
      });
      expect((await vorschau('20.11.2026;500,00;Andere AG Zahlung')).vorschlag).toBeNull();
    } finally {
      await ctx.aufraeumen();
    }
  });

  it('schlägt keine Rechnung vor, die nach dem Zahlungstag datiert ist', async () => {
    const { ctx, vorschau, festschreiben } = await vorbereiten();
    try {
      await festschreiben();
      expect((await vorschau('01.11.2026;1547,00;KUNDENFIRMA GMBH R-00012')).vorschlag).toMatchObject({ quelle: 'kunde' });
      expect((await vorschau('02.11.2026;1547,00;KUNDENFIRMA GMBH R-00012')).vorschlag).toMatchObject({ quelle: 'rechnung', rechnung: { stufe: 'sicher' } });
    } finally {
      await ctx.aufraeumen();
    }
  });

  it('lehnt eine gebuchte Zeile auf 1400 ohne Rechnungszuordnung ab', async () => {
    const { ctx, uebernehmen } = await vorbereiten();
    try {
      const res = await uebernehmen({ datum: '2026-11-10', betragCent: 50_000, text: 'Kundenfirma', gegenkonto: '1400', aktion: 'buchen' });
      expect(res.statusCode).toBe(400);
      expect(res.body).toContain('Forderungen (1400) nur mit Rechnungszuordnung');
      expect((await uebernehmen({ datum: '2026-11-10', betragCent: 50_000, text: 'Kundenfirma', gegenkonto: '1400', aktion: 'klaerung' })).statusCode).toBe(200);
    } finally {
      await ctx.aufraeumen();
    }
  });
});
