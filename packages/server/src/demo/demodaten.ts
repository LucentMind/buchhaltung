import type { AbschlussSchritt, SteuerschluesselCode } from '@buchhaltung/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Db } from '../db/connect';
import { schreibeKlaerung } from '../dienste/klaerung';
import { saldoBis } from '../dienste/salden';
import { einfachePdf } from './pdf';
import { MUSTER_STAMMDATEN } from './stammdaten';

/** Fester „Heute“-Zeitpunkt des Demo-Datensatzes: 30.06.2026, 10:00 UTC. */
export const DEMO_JETZT = Date.UTC(2026, 5, 30, 10);

const SCHRITTE: AbschlussSchritt[] = ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'];

interface Buchung {
  datum: string;
  text: string;
  richtung: 'ausgabe' | 'einnahme';
  bruttoCent: number;
  gegenkonto: string;
  steuerschluessel: SteuerschluesselCode;
}

function ok(res: LightMyRequestResponse, was: string): unknown {
  if (res.statusCode >= 300) throw new Error(`${was}: ${res.statusCode} ${res.body}`);
  return res.json();
}

const monate = (jahr: number, bis = 12) => Array.from({ length: bis }, (_, i) => `${jahr}-${String(i + 1).padStart(2, '0')}-05`);
const quartale = (jahr: number, bis = 4) => ['03-31', '06-30', '09-30', '12-31'].slice(0, bis).map((t) => `${jahr}-${t}`);
const kontofuehrung = (datum: string): Buchung => ({ datum, text: 'Kontoführung', richtung: 'ausgabe', bruttoCent: 1_500, gegenkonto: '4970', steuerschluessel: 'KEIN' });
const cloudAbo = (datum: string): Buchung => ({ datum, text: 'Cloud-Software Abo', richtung: 'ausgabe', bruttoCent: 2_380, gegenkonto: '4806', steuerschluessel: 'RC19_DRITT' });

/**
 * Füllt eine frische Datenbank über die REST-Routen, wie die Oberfläche es täte: Muster GmbH (Bayern),
 * 2024 und 2025 mit vollständigem Abschluss, 2026 offen bis Ende Juni.
 */
export async function erzeugeDemo(app: FastifyInstance, db: Db): Promise<{ buchungen: number }> {
  let anzahl = 0;
  const buche = async (b: Buchung, finanzkonto = '1200') => {
    anzahl++;
    return ok(await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, finanzkonto, ...b } }), `Buchung ${b.text}`) as { id: number; zeilen: { konto: string; betragCent: number }[] };
  };
  const belegAnhaengen = async (buchungId: number, dateiname: string, zeile: string) => {
    const grenze = '----demo' + buchungId;
    const kopf = Buffer.from(`--${grenze}\r\nContent-Disposition: form-data; name="datei"; filename="${dateiname}"\r\nContent-Type: application/pdf\r\n\r\n`);
    const payload = Buffer.concat([kopf, einfachePdf(zeile), Buffer.from(`\r\n--${grenze}--\r\n`)]);
    ok(await app.inject({ method: 'POST', url: `/api/buchungen/${buchungId}/belege`, payload, headers: { 'content-type': `multipart/form-data; boundary=${grenze}` } }), `Beleg ${dateiname}`);
  };
  const schliesseJahr = async (jahr: number) => {
    for (const schritt of SCHRITTE) {
      const status = ok(await app.inject({ method: 'GET', url: `/api/geschaeftsjahre/${jahr}/abschluss` }), `Status ${jahr}`) as { schritte: { schritt: AbschlussSchritt; status: string }[] };
      const s = status.schritte.find((x) => x.schritt === schritt);
      if (s && (s.status === 'offen' || s.status === 'veraltet')) {
        ok(await app.inject({ method: 'POST', url: `/api/geschaeftsjahre/${jahr}/abschluss/${schritt}`, payload: {} }), `Schritt ${schritt} ${jahr}`);
      }
    }
    ok(await app.inject({ method: 'POST', url: `/api/geschaeftsjahre/${jahr}/abschliessen`, payload: {} }), `Abschluss ${jahr}`);
  };
  /** Zahlt im Folgejahr die Umsatzsteuer-Abschlusszahlung (1790) und die Steuerrückstellung (0955) des Vorjahres. */
  const steuernDesVorjahres = async (jahr: number, datumUst: string, datumSteuern: string | null) => {
    const ust = saldoBis(db, '1790', `${jahr}-12-31`);
    if (ust !== 0) await buche({ datum: datumUst, text: `Umsatzsteuer ${jahr}`, richtung: ust < 0 ? 'ausgabe' : 'einnahme', bruttoCent: Math.abs(ust), gegenkonto: '1790', steuerschluessel: 'KEIN' });
    const rueckstellung = saldoBis(db, '0955', `${jahr}-12-31`);
    if (datumSteuern && rueckstellung < 0) await buche({ datum: datumSteuern, text: `Körperschaft- und Gewerbesteuer ${jahr}`, richtung: 'ausgabe', bruttoCent: -rueckstellung, gegenkonto: '0955', steuerschluessel: 'KEIN' });
  };

  ok(await app.inject({ method: 'PUT', url: '/api/stammdaten', payload: MUSTER_STAMMDATEN }), 'Stammdaten');
  ok(await app.inject({ method: 'PUT', url: '/api/einstellungen', payload: { hebesatzProzent: 400, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: null } }), 'Einstellungen');

  // 2024: Gründung, Notebook als Anlage, zwei Rechnungen, Abos ab Juli
  await buche({ datum: '2024-01-15', text: 'Einzahlung Stammkapital', richtung: 'einnahme', bruttoCent: 2_500_000, gegenkonto: '0800', steuerschluessel: 'KEIN' });
  await buche({ datum: '2024-02-10', text: 'Gründungsberatung Steuerberatung', richtung: 'ausgabe', bruttoCent: 59_500, gegenkonto: '4950', steuerschluessel: 'VST19' });
  const notebook = await buche({ datum: '2024-03-05', text: 'Notebook', richtung: 'ausgabe', bruttoCent: 149_900, gegenkonto: '0490', steuerschluessel: 'VST19' });
  const netto = notebook.zeilen.find((z) => z.konto === '0490')!.betragCent;
  ok(await app.inject({ method: 'POST', url: '/api/anlagen', payload: { bezeichnung: 'Notebook', konto: '0490', afaKonto: '4830', anschaffungDatum: '2024-03-05', anschaffungCent: netto, nutzungsdauerMonate: 36, methode: 'linear', anschaffungsBuchungId: notebook.id } }), 'Anlage');
  await buche({ datum: '2024-04-20', text: 'Rechnung 2024-001 Beratung', richtung: 'einnahme', bruttoCent: 357_000, gegenkonto: '8400', steuerschluessel: 'UST19' });
  await buche({ datum: '2024-06-15', text: 'IHK-Beitrag 2024', richtung: 'ausgabe', bruttoCent: 18_000, gegenkonto: '4380', steuerschluessel: 'KEIN' });
  await buche({ datum: '2024-09-10', text: 'Rechnung 2024-002 Workshop', richtung: 'einnahme', bruttoCent: 476_000, gegenkonto: '8400', steuerschluessel: 'UST19' });
  await buche({ datum: '2024-11-15', text: 'Offenlegung Bundesanzeiger', richtung: 'ausgabe', bruttoCent: 11_900, gegenkonto: '4957', steuerschluessel: 'VST19' });
  for (const d of quartale(2024)) await buche(kontofuehrung(d));
  for (const d of monate(2024).slice(6)) await buche(cloudAbo(d));
  await schliesseJahr(2024);

  // 2025: Steuern 2024, drei Rechnungen, Fortbildung, Abos
  await steuernDesVorjahres(2024, '2025-03-10', '2025-08-20');
  await buche({ datum: '2025-02-15', text: 'Jahresabschluss 2024 Steuerberatung', richtung: 'ausgabe', bruttoCent: 95_200, gegenkonto: '4957', steuerschluessel: 'VST19' });
  await buche({ datum: '2025-03-20', text: 'Rechnung 2025-001 Beratung', richtung: 'einnahme', bruttoCent: 595_000, gegenkonto: '8400', steuerschluessel: 'UST19' });
  await buche({ datum: '2025-06-15', text: 'IHK-Beitrag 2025', richtung: 'ausgabe', bruttoCent: 18_000, gegenkonto: '4380', steuerschluessel: 'KEIN' });
  await buche({ datum: '2025-07-01', text: 'Fortbildung Buchhaltung', richtung: 'ausgabe', bruttoCent: 59_500, gegenkonto: '4945', steuerschluessel: 'VST19' });
  await buche({ datum: '2025-09-25', text: 'Rechnung 2025-002 Workshop', richtung: 'einnahme', bruttoCent: 714_000, gegenkonto: '8400', steuerschluessel: 'UST19' });
  await buche({ datum: '2025-11-15', text: 'Offenlegung Bundesanzeiger 2024', richtung: 'ausgabe', bruttoCent: 11_900, gegenkonto: '4957', steuerschluessel: 'VST19' });
  for (const d of quartale(2025)) await buche(kontofuehrung(d));
  for (const d of monate(2025)) await buche(cloudAbo(d));
  await schliesseJahr(2025);

  // 2026 bis Ende Juni: Steuern 2025, Belege, offene Klärung, Bank-Import-Profil
  await steuernDesVorjahres(2025, '2026-03-10', null);
  const abschluss = await buche({ datum: '2026-02-10', text: 'Jahresabschluss 2025 Steuerberatung', richtung: 'ausgabe', bruttoCent: 107_100, gegenkonto: '4957', steuerschluessel: 'VST19' });
  await belegAnhaengen(abschluss.id, 'steuerberatung-2026-02.pdf', 'Muster Steuerberatung: Rechnung Jahresabschluss 2025, 1071,00 EUR');
  const rechnung = await buche({ datum: '2026-04-15', text: 'Rechnung 2026-001 Beratung', richtung: 'einnahme', bruttoCent: 476_000, gegenkonto: '8400', steuerschluessel: 'UST19' });
  await belegAnhaengen(rechnung.id, 'rechnung-2026-001.pdf', 'Muster GmbH: Rechnung 2026-001, 4760,00 EUR');
  const ihk = await buche({ datum: '2026-06-15', text: 'IHK-Beitrag 2026', richtung: 'ausgabe', bruttoCent: 18_000, gegenkonto: '4380', steuerschluessel: 'KEIN' });
  await belegAnhaengen(ihk.id, 'ihk-2026.pdf', 'IHK Beitragsbescheid 2026, 180,00 EUR');
  for (const d of quartale(2026, 2)) await buche(kontofuehrung(d));
  for (const d of monate(2026, 6)) await buche(cloudAbo(d));
  schreibeKlaerung(db, { quelle: 'bankimport', quelleReferenz: 'Demo', datum: '2026-05-20', betragCent: 4_990, text: 'Kartenzahlung ohne Beleg', hinweis: 'Beleg anfordern und zuordnen' });
  ok(await app.inject({
    method: 'POST', url: '/api/bankimport/profile',
    payload: {
      name: 'Commerzbank', finanzkonto: '1200', trennzeichen: ';', kodierung: 'utf-8', kopfzeilenUeberspringen: 0,
      spalteDatum: 'Buchungstag', spalteBetrag: 'Betrag', spalteText: 'Buchungstext', spalteEmpfaenger: 'Empfänger', spalteSender: 'Sender', spalteZweck: 'Verwendungszweck',
      spalteSaldo: null, datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',',
    },
  }), 'Bank-Import-Profil');
  return { buchungen: anzahl };
}
