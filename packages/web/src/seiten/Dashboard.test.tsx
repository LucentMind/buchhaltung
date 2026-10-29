// @vitest-environment jsdom
import type { Buchung, Geschaeftsjahr } from '@buchhaltung/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Dashboard } from './Dashboard';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 28, 10, 0));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const gj = (jahr: number, status: Geschaeftsjahr['status']): Geschaeftsjahr => ({ id: jahr, jahr, status, abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.9' });
const schritt = (schritt: string, status: string) => ({ schritt, status, buchungen: [], soll: [], hinweis: null });
const beispielSoftware: Buchung = {
  id: 2, jahr: 2026, datum: '2026-07-15', belegnummer: '2026-07-002', text: 'Beispiel Software GmbH · R-00002', herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null, belege: [],
  zeilen: [
    { id: 1, konto: '1200', kontoName: 'Bank', seite: 'soll', betragCent: 238_000, steuerschluessel: null, erzeugtDurchSteuer: false },
    { id: 2, konto: '8400', kontoName: 'Erlöse 19 % USt', seite: 'haben', betragCent: 200_000, steuerschluessel: 'UST19', erzeugtDurchSteuer: false },
    { id: 3, konto: '1776', kontoName: 'Umsatzsteuer 19 %', seite: 'haben', betragCent: 38_000, steuerschluessel: null, erzeugtDurchSteuer: true },
  ],
};

function stubs(extra: Record<string, unknown> = {}) {
  stubApi({
    '/dashboard': { jahr: 2026, kontostaende: [{ konto: '1200', name: 'Bank', saldoCent: 479_215 }, { konto: '1000', name: 'Kasse', saldoCent: 1_462_318 }], ergebnisCent: 72_585, jahre: [gj(2025, 'abgeschlossen'), gj(2026, 'offen')], offeneKlaerungen: 0, ueberfaelligeRechnungen: { anzahl: 0, summeCent: 0 }, pruefungen: { fehler: 0, hinweise: 2 }, abschlussFehler: 1, ergebnisuebernahmeJahre: [] },
    '/fristen': [
      { jahr: 2025, art: 'kst', name: 'Körperschaftsteuererklärung', faelligAm: '2026-07-31', erledigtAm: null, notiz: '', ueberfaellig: true, hinweis: null },
      { jahr: 2025, art: 'offenlegung', name: 'Offenlegung (Unternehmensregister)', faelligAm: '2026-12-31', erledigtAm: null, notiz: '', ueberfaellig: false, hinweis: null },
    ],
    '/auswertungen/kontenblatt': { konto: '1200', name: 'Bank', typ: 'aktiv', ebCent: 402_150, schlussCent: 640_150, zeilen: [{ buchungId: 2, datum: '2026-07-15', belegnummer: '2026-07-002', text: 'Beispiel Software GmbH · R-00002', sollCent: 238_000, habenCent: 0, laufendCent: 640_150 }] },
    '/auswertungen/saldenliste': [{ konto: '4806', name: 'Wartungskosten für Hard- und Software', typ: 'aufwand', ebCent: 0, sollCent: 141_235, habenCent: 0, saldoCent: 141_235 }],
    '/auswertungen/guv?jahr=2026': { jahr: 2026, posten: [], ertraegeCent: 300_000, aufwendungenCent: 227_415, jahresergebnisCent: 72_585, nichtZugeordnet: [] },
    '/auswertungen/guv?jahr=2025': { jahr: 2025, posten: [], ertraegeCent: 128_000, aufwendungenCent: 151_918, jahresergebnisCent: -23_918, nichtZugeordnet: [] },
    '/auswertungen/ust': { zahllastCent: 48_120, umsatzsteuerCent: 87_267, vorsteuerCent: 39_147 },
    '/geschaeftsjahre/2026/abschluss': {
      jahr: 2026, status: 'offen', abschliessbar: false, gruende: [],
      schritte: [schritt('afa', 'entfaellt'), schritt('ust', 'offen'), schritt('rueckstellung', 'entfaellt'), schritt('ergebnis', 'offen'), schritt('verwendung', 'offen')],
      pruefungen: [
        { code: 'SCHRITT_OFFEN', grad: 'fehler', bereich: 'abschluss', text: 'Abschlussschritt „Umsatzsteuer-Verrechnung“ ist noch nicht erzeugt' },
        { code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung ohne Beleg', buchungId: 2 },
        { code: 'KASSE_UNVERAENDERT', grad: 'hinweis', bereich: 'laufend', text: 'Kasse 1000 hat im Jahr 2026 keine Bewegung bei Bestand 14.623,18 €' },
      ],
      bilanz: { differenzCent: 0 },
    },
    '/buchungen': [beispielSoftware],
    '/geschaeftsjahre': [gj(2025, 'abgeschlossen'), gj(2026, 'offen')],
    ...extra,
  });
}

describe('Übersicht', () => {
  it('zeigt Aufgaben, Kennzahlen, Diagramme und den Abschlussfortschritt', async () => {
    stubs();
    render(huelle(<Dashboard />, { jahr: 2026 }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Übersicht 2026' })).toBeTruthy();
    expect(await screen.findByText('Körperschaftsteuererklärung 2025, fällig 31.07.2026')).toBeTruthy();
    expect(screen.getByText('1 Buchung ohne Beleg')).toBeTruthy();
    expect(screen.getByText('4.792,15 €')).toBeTruthy();
    expect(await screen.findByText('Vorjahr −239,18 €')).toBeTruthy();
    expect(screen.getByText('481,20 €')).toBeTruthy();
    expect(screen.getByText(/keine Bewegung bei Bestand/)).toBeTruthy();
    expect(await screen.findByRole('img', { name: /Bankstand 2026/ })).toBeTruthy();
    expect(screen.getByText('Wartungskosten für Hard- und Software')).toBeTruthy();
    expect(screen.getByText('89 Tage überfällig').closest('.tabelle-rahmen')).not.toBeNull();
    expect(screen.getByRole('img', { name: /Abschluss 2026: 3 von 8/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'USt-Verrechnung' })).toBeTruthy();
  });

  it('meldet überfällige Rechnungen unter „Zu erledigen“ mit Link auf die offenen Posten', async () => {
    stubs({ '/dashboard': { jahr: 2026, kontostaende: [], ergebnisCent: 0, jahre: [gj(2026, 'offen')], offeneKlaerungen: 0, ueberfaelligeRechnungen: { anzahl: 2, summeCent: 305_000 }, pruefungen: { fehler: 0, hinweise: 0 }, abschlussFehler: 0, ergebnisuebernahmeJahre: [] } });
    render(huelle(<Dashboard />, { jahr: 2026 }));
    expect(await screen.findByText('2 Rechnungen überfällig')).toBeTruthy();
    expect(screen.getByText(/3\.050,00 €/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Zu den offenen Posten' }).getAttribute('href')).toBe('/offene-posten?ueberfaellig=1');
  });

  it('zeigt den Sicherungshinweis mit Knopf', async () => {
    stubs({ '/sicherung/status': { zielordner: 'E:\\S', zielErreichbar: true, letzteSicherung: { zeitpunkt: '2026-10-01T10:00:00.000Z', datei: 'x.zip', anlass: 'manuell', befunde: [] }, letzterFehler: null, letzteAenderung: '2026-10-27T10:00:00.000Z', laeuft: false, wartung: false, pruefung: null, wiederherstellungen: [] } });
    render(huelle(<Dashboard />, { jahr: 2026 }));
    expect(await screen.findByText('Letzte Sicherung vom 01.10.2026')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Jetzt sichern' })).toBeTruthy();
  });
});
