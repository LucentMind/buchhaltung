// @vitest-environment jsdom
import type { AltpostenEingabe, Anlage, BelegEingang, Konto, Kunde, RechnungDetail, UstvaJahresuebersicht } from '@buchhaltung/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SchrittInfo, SteuerHerleitung } from '../api/hooks';
import { huelle, stubApi } from '../test/attrappen';
import { FreigabeKarte } from './agent/FreigabeKarte';
import { AssistentEinstellungen } from './agent/AssistentEinstellungen';
import { AnlageFormular } from './AnlageFormular';
import { BelegeingangEinstellungen } from './belegeingang/BelegeingangEinstellungen';
import { BelegZeile } from './belegeingang/BelegZeile';
import { BuchungsMaske } from './BuchungsMaske';
import { KontenVerwaltung } from './KontenVerwaltung';
import { AltpostenFormular } from './rechnung/AltpostenFormular';
import { RechnungAnsicht } from './rechnung/RechnungAnsicht';
import { RechnungEditor } from './rechnung/RechnungEditor';
import { RechnungEinstellungKarte } from './rechnung/RechnungEinstellungKarte';
import { leererEntwurf } from './rechnung/rechnungHelfer';
import { SchrittListe } from './SchrittListe';
import { UstvaEinstellungKarte } from './UstvaEinstellungKarte';
import { VorlagenVerwaltung } from './VorlagenVerwaltung';
import { BankImport } from '../seiten/BankImport';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Text des Hinweises, den das Feld über aria-describedby nennt. */
const hinweis = (label: string) => {
  const feld = screen.getByLabelText(label);
  const id = feld.getAttribute('aria-describedby');
  return id ? document.getElementById(id)?.textContent : null;
};
const tippe = (label: string, wert: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: wert } });
const klicke = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const nachVerlassen = (label: string, wert: string) => { tippe(label, wert); fireEvent.blur(screen.getByLabelText(label)); };

const konten: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4970', name: 'Nebenkosten', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
];
const kunden = [{ id: 1, nummer: 'K-00001', name: 'Kundenfirma GmbH', aktiv: true }] as Kunde[];

describe('RechnungEditor', () => {
  const zeige = (speichern = vi.fn(async () => ({}) as RechnungDetail), festschreiben = vi.fn()) => {
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={kunden} artikel={[]} onSpeichern={speichern} onFestschreiben={festschreiben} />);
    klicke('Position hinzufügen');
    return { speichern, festschreiben };
  };

  it('nennt Fehler der Position in der Zeile und speichert nicht', () => {
    const { speichern } = zeige();
    tippe('Erlöskonto 1', '84');
    tippe('Menge 1', '0');
    klicke('Speichern');
    expect(hinweis('Text 1')).toBe('Text der Position fehlt');
    expect(hinweis('Erlöskonto 1')).toBe('Kontonummer muss vierstellig sein');
    expect(hinweis('Menge 1')).toBe('Menge muss größer als null sein');
    expect(document.activeElement).toBe(screen.getByLabelText('Text 1'));
    expect(speichern).not.toHaveBeenCalled();
  });

  it('meldet unlesbare Zahlen, statt sie stillschweigend zu verwerfen', () => {
    const { speichern } = zeige();
    tippe('Text 1', 'Beratung');
    nachVerlassen('Preis 1', 'abc');
    expect(hinweis('Preis 1')).toBe('Bitte eine Zahl eingeben');
    expect((screen.getByLabelText('Preis 1') as HTMLInputElement).value).toBe('abc');
    klicke('Speichern');
    expect(speichern).not.toHaveBeenCalled();
  });

  it('meldet einen Leistungszeitraum, der vor dem Beginn endet, am Feld Leistung bis', () => {
    zeige();
    nachVerlassen('Leistung von', '2026-11-10');
    nachVerlassen('Leistung bis', '2026-11-01');
    expect(hinweis('Leistung bis')).toBe('Leistungszeitraum endet vor dem Beginn');
  });

  it('Festschreiben bleibt bei ungültigen Feldern aus', () => {
    const { speichern, festschreiben } = zeige();
    klicke('Festschreiben …');
    expect(hinweis('Text 1')).toBe('Text der Position fehlt');
    expect(speichern).not.toHaveBeenCalled();
    expect(festschreiben).not.toHaveBeenCalled();
  });

  it('öffnet zugeklappte Texte, wenn dort der Fehler steckt', () => {
    zeige();
    tippe('Text 1', 'Beratung');
    tippe('Kopftext', 'x'.repeat(2001));
    klicke('Speichern');
    expect(hinweis('Kopftext')).toBe('Höchstens 2000 Zeichen');
    expect((screen.getByLabelText('Kopftext').closest('details') as HTMLDetailsElement).open).toBe(true);
  });
});

describe('AltpostenFormular', () => {
  const zeige = () => {
    const onSpeichern = vi.fn(async (_e: AltpostenEingabe) => {});
    render(<AltpostenFormular kunden={kunden} onSpeichern={onSpeichern} onAbbrechen={() => undefined} />);
    return onSpeichern;
  };

  it('nennt fehlende Angaben am jeweiligen Feld', () => {
    const onSpeichern = zeige();
    klicke('Altposten speichern');
    expect(hinweis('Rechnungsnummer')).toBe('Nummer fehlt');
    expect(hinweis('Rechnungsdatum')).toBe('Datum fehlt');
    expect(hinweis('Fällig am')).toBe('Datum fehlt');
    expect(hinweis('Netto 19 %')).toBe('Netto-Betrag fehlt');
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('ordnet Fehler dem richtigen Steuersatz zu, auch wenn nur der zweite gefüllt ist', () => {
    zeige();
    klicke('7 %-Anteil hinzufügen');
    tippe('Netto 7 %', '100');
    const konto = screen.getAllByLabelText('Erlöskonto')[1]!;
    fireEvent.change(konto, { target: { value: '83' } });
    klicke('Altposten speichern');
    expect(document.getElementById(konto.getAttribute('aria-describedby')!)?.textContent).toBe('Kontonummer muss vierstellig sein');
    expect(screen.getAllByLabelText('Erlöskonto')[0]!.getAttribute('aria-invalid')).toBeNull();
  });
});

describe('RechnungAnsicht', () => {
  const rechnung = {
    id: 1, art: 'rechnung', nummer: 'R-00012', status: 'festgeschrieben', zahlstatus: 'offen', kundeId: 1, kundeName: 'Kundenfirma GmbH', rechnungsdatum: '2026-11-02', bruttoCent: 100_00, offenCent: 100_00, ueberfaelligTage: 0, versteuerung: 'ist', buchungId: 5, zuordnungen: [], mahnungen: [], dateiSha256: null, sichtkopieSha256: null,
  } as unknown as RechnungDetail;

  it('nennt bei der Zahlung Betrag und Datum am Feld und bucht nichts', () => {
    stubApi({ '/kunden/1/guthaben': { guthabenCent: 0 }, '/buchungen': [] });
    const aktion = vi.fn(async () => true);
    render(<QueryClientProvider client={new QueryClient()}><RechnungAnsicht r={rechnung} kunde={undefined} firma="Muster GmbH" heute="2026-11-20" onAktion={aktion} /></QueryClientProvider>);
    klicke('Zahlung erfassen');
    tippe('Betrag', 'abc');
    tippe('Datum', '');
    klicke('Buchen');
    expect(hinweis('Betrag')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(hinweis('Datum')).toBe('Datum fehlt');
    expect(aktion).not.toHaveBeenCalled();
  });
});

describe('BuchungsMaske', () => {
  const zeige = () => {
    const onSpeichern = vi.fn(async () => {});
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={onSpeichern} />);
    return onSpeichern;
  };

  it('nennt Fehler am Feld und übernimmt die Prüfung des Browsers', () => {
    const onSpeichern = zeige();
    tippe('Betrag brutto', 'abc');
    expect(screen.getByRole('button', { name: 'Buchen' }).closest('form')!.noValidate).toBe(true);
    klicke('Buchen');
    expect(hinweis('Text')).toBe('Buchungstext fehlt');
    expect(hinweis('Betrag brutto')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(hinweis('Gegenkonto')).toBe('Gegenkonto wählen');
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('zeigt nach erfolgreichem Buchen keine Hinweise für die geleerten Felder', async () => {
    const onSpeichern = zeige();
    nachVerlassen('Text', 'Kontogebühr');
    nachVerlassen('Betrag brutto', '10,00');
    tippe('Gegenkonto', '4970');
    klicke('Buchen');
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((screen.getByLabelText('Text') as HTMLInputElement).value).toBe(''));
    expect(screen.queryByText('Buchungstext fehlt')).toBeNull();
    expect(screen.queryByText('Betrag fehlt')).toBeNull();
  });

  it('nennt im Mehrzeilen-Modus Konto und Betrag in der Zeile, die Differenz in der Fußleiste', async () => {
    const onSpeichern = zeige();
    tippe('Text', 'Umbuchung');
    fireEvent.click(screen.getByRole('radio', { name: 'Mehrzeilig' }));
    tippe('Soll Zeile 1', 'abc');
    klicke('Buchen');
    expect(hinweis('Konto Zeile 1')).toBe('Konto wählen');
    expect(hinweis('Soll Zeile 1')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(hinweis('Haben Zeile 2')).toBe('Betrag fehlt');
    tippe('Konto Zeile 1', '4970');
    tippe('Konto Zeile 2', '1200');
    tippe('Soll Zeile 1', '10');
    tippe('Haben Zeile 2', '9');
    klicke('Buchen');
    expect(await screen.findByText(/Soll und Haben weichen um/)).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
  });
});

describe('AnlageFormular', () => {
  it('nennt jede ungültige Angabe am Feld', () => {
    const onSpeichern = vi.fn(async () => {});
    render(<AnlageFormular konten={konten} jahr={2025} vorlage={undefined as Anlage | undefined} onSpeichern={onSpeichern} />);
    tippe('Anschaffungskosten netto', 'abc');
    tippe('Nutzungsdauer (Monate)', '1,5');
    tippe('Restwert', '-1');
    tippe('Altanlage: Buchwert zum 01.01.', '5');
    klicke('Anlage speichern');
    expect(hinweis('Bezeichnung')).toBe('Bezeichnung fehlt');
    expect(hinweis('Anschaffungskosten netto')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(hinweis('Nutzungsdauer (Monate)')).toBe('Nutzungsdauer in ganzen Monaten angeben');
    expect(hinweis('Restwert')).toBe('Betrag darf nicht negativ sein');
    expect(hinweis('Altanlage: Jahr')).toBe('Altanlage: Buchwert und Jahr nur zusammen angeben');
    expect(onSpeichern).not.toHaveBeenCalled();
  });
});

describe('KontenVerwaltung', () => {
  it('nennt Nummer und Bezeichnung am Feld und beginnt beim nächsten Öffnen ohne Hinweise', () => {
    render(<KontenVerwaltung konten={konten} onSpeichern={vi.fn(async () => {})} />);
    klicke('Neues Konto');
    nachVerlassen('Kontonummer', '1200');
    expect(hinweis('Kontonummer')).toBe('Konto 1200 existiert bereits');
    klicke('Konto anlegen');
    expect(hinweis('Bezeichnung')).toBe('Bezeichnung fehlt');
    klicke('Abbrechen');
    klicke('Neues Konto');
    expect(hinweis('Kontonummer')).toBeNull();
    expect(hinweis('Bezeichnung')).toBeNull();
  });
});

describe('VorlagenVerwaltung', () => {
  it('nennt einen ungültigen regulären Ausdruck am Feld', () => {
    const onSpeichern = vi.fn(async () => {});
    render(<VorlagenVerwaltung konten={konten} vorlagen={[]} onSpeichern={onSpeichern} onLoeschen={vi.fn(async () => {})} />);
    tippe('Import-Regex', '(');
    klicke('Vorlage speichern');
    expect(hinweis('Import-Regex')).toBe('Ungültiger regulärer Ausdruck');
    expect(hinweis('Name')).toBe('Name fehlt');
    expect(hinweis('Gegenkonto')).toBe('Gegenkonto wählen');
    expect(onSpeichern).not.toHaveBeenCalled();
  });
});

describe('Bank-Import', () => {
  it('nennt beim Kontoauszugssaldo Datum und Betrag am Feld', async () => {
    const f = stubApi({ '/bankimport/profile': [], '/kontoauszug-saldo': [], '/konten': konten, '/klaerung': [] });
    render(huelle(<BankImport />, { pfad: '/bank-import' }));
    await screen.findByText('Kontoauszugssaldo von Hand erfassen');
    nachVerlassen('Saldo laut Bank', 'abc');
    expect(hinweis('Saldo laut Bank')).toBe('Betrag ungültig, z. B. 1.234,56');
    tippe('Datum', '');
    klicke('Saldo speichern');
    expect(hinweis('Datum')).toBe('Datum fehlt');
    expect(f.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'POST')).toBe(false);
  });
});

describe('Einzelne Felder', () => {
  it('Rechnungseinstellungen: erklärt, warum der Nummernkreis nicht übernommen wird', async () => {
    stubApi({ '/rechnung-einstellungen': { iban: '', bic: '', bank: '', kontaktName: '', email: '', telefon: '', website: '', zahlungszielTage: 14, bagatellCent: 500, mahnfristTage: 10, formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}', textZahlung: '', textFussUnternehmen: '', textFussPrivat: '', textMahnung1: '', textMahnung2: '', textMahnung3: '', logo: false, letzteRechnung: 11, letzteKunde: 0 } });
    render(huelle(<RechnungEinstellungKarte />));
    await screen.findByLabelText('Letzte vergebene Nummer');
    tippe('Letzte vergebene Nummer', '5');
    expect(hinweis('Letzte vergebene Nummer')).toBe('Der Wert lässt sich nur erhöhen, mindestens 11');
  });

  it('Voranmeldung: nennt die unlesbare Sondervorauszahlung am Feld', () => {
    const onSpeichern = vi.fn(async () => {});
    const uebersicht = { jahr: 2026, einstellung: { zeitraum: 'monat', dauerfrist: true, svzCent: null }, vorgabe: { zeitraum: 'monat', dauerfrist: true, svzCent: null }, zeitraeume: [], vorschlag: { art: 'monat', begruendung: '' }, warnungen: [], svzVorschlagCent: null } as unknown as UstvaJahresuebersicht;
    render(<UstvaEinstellungKarte uebersicht={uebersicht} onSpeichern={onSpeichern} />);
    tippe('Sondervorauszahlung (festgesetzt)', 'abc');
    klicke('Speichern');
    expect(hinweis('Sondervorauszahlung (festgesetzt)')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('Belegeingang: nennt den Monatsdeckel am Feld', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url === '/api/belegeingang/einstellungen' ? { modus: 'manuell', deckelUsd: 7, modell: 'claude-sonnet-5-5' } : { modus: 'manuell', deckelUsd: 7, modell: 'claude-sonnet-5-5', kostenMonatUsd: 0, anmeldungFehlt: false, eintraege: [] }))));
    render(huelle(<BelegeingangEinstellungen />));
    await waitFor(() => expect((screen.getByLabelText('Monatsdeckel (USD)') as HTMLInputElement).value).toBe('7'));
    nachVerlassen('Monatsdeckel (USD)', 'abc');
    expect(hinweis('Monatsdeckel (USD)')).toBe('Monatsdeckel als Zahl in USD angeben');
  });

  it('Assistent: nennt das Budget am Feld und sendet nichts', async () => {
    const f = vi.fn(async (url: string, _i?: RequestInit) => new Response(JSON.stringify(url === '/api/agent/einstellungen' ? { modell: 'claude-opus-5-5', budgetUsd: 7 } : { anmeldequelle: 'claude_login', laufendeSitzungen: 0, arbeitsordnerBytes: 0, unterhaltungen: 0 })));
    vi.stubGlobal('fetch', f);
    render(<QueryClientProvider client={new QueryClient()}><AssistentEinstellungen /></QueryClientProvider>);
    await waitFor(() => expect((screen.getByLabelText('Budget je Unterhaltung (USD)') as HTMLInputElement).value).toBe('7'));
    tippe('Budget je Unterhaltung (USD)', 'abc');
    klicke('Speichern');
    expect(hinweis('Budget je Unterhaltung (USD)')).toBe('Budget als Zahl größer als null in USD angeben');
    expect(f.mock.calls.some(([, i]) => i?.method === 'PUT' || i?.method === 'POST')).toBe(false);
  });

  it('Abschluss: nennt unlesbare Rückstellungsbeträge am Feld', () => {
    const onRueckstellung = vi.fn();
    const schritte = [{ schritt: 'rueckstellung', status: 'offen', buchungen: [], soll: [], hinweis: null }] as SchrittInfo[];
    const steuern = { gueltig: true, steuern: { kst: { steuerCent: 100, solzCent: 5 }, gewst: { steuerCent: 80 } } } as unknown as SteuerHerleitung;
    render(<SchrittListe schritte={schritte} laeuft={false} steuern={steuern} onAusfuehren={vi.fn()} onRueckstellung={onRueckstellung} />);
    tippe('SolZ', 'abc');
    klicke('Beträge überschreiben');
    expect(hinweis('SolZ')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(onRueckstellung).not.toHaveBeenCalled();
  });

  it('Belegeingang-Zeile: meldet den Betrag am Feld und speichert ihn nicht', () => {
    const onAendern = vi.fn(async () => undefined);
    const eintrag = { id: 1, sha256: 'a'.repeat(64), dateiname: 'rechnung.pdf', status: 'erkannt', hinweis: null, datum: '2025-03-03', betragCent: 11_900, aussteller: null, rechnungsnummer: null, erkanntDurch: 'text', quelle: 'ablage', stufe: 'kein_treffer', moeglichDoppeltMit: null, kandidaten: [] } as unknown as BelegEingang;
    render(<BelegZeile eintrag={eintrag} anmeldungFehlt={false} onAendern={onAendern} onZuordnen={vi.fn(async () => undefined)} onWaehlen={vi.fn()} onLesen={vi.fn(async () => undefined)} onVerwerfen={vi.fn(async () => undefined)} />);
    const betrag = screen.getByLabelText('Betrag') as HTMLInputElement;
    fireEvent.change(betrag, { target: { value: 'abc' } });
    fireEvent.blur(betrag);
    expect(hinweis('Betrag')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(onAendern).not.toHaveBeenCalled();
    fireEvent.change(betrag, { target: { value: '5,00' } });
    expect(hinweis('Betrag')).toBeNull();
    fireEvent.blur(betrag);
    expect(onAendern).toHaveBeenCalledWith({ betragCent: 500 });
  });

  it('Freigabekarte: nennt Fehler der bearbeiteten Buchung am Feld', () => {
    const eingabe = { eingabe: { art: 'einfach', datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'KEIN' } };
    const antworten: unknown[] = [];
    render(<MemoryRouter><FreigabeKarte eintrag={{ typ: 'freigabe', anfrageId: 'a1', tool: 'buchung_erstellen', stufe: 'buchung', eingabe, vorschau: null, ergebnis: null } as never} onAntwort={(a) => { antworten.push(a); }} /></MemoryRouter>);
    klicke('Bearbeiten');
    tippe('Betrag brutto (€)', 'abc');
    tippe('Gegenkonto', '49');
    klicke('Geändert freigeben');
    expect(hinweis('Betrag brutto (€)')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(hinweis('Gegenkonto')).toBe('Das Gegenkonto muss vierstellig sein.');
    expect(antworten).toEqual([]);
  });
});
