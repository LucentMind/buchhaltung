// @vitest-environment jsdom
import type { ArchivInfo, SicherungStatus, WiederherstellungVorschau } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../../test/attrappen';
import { Datensicherung } from './Datensicherung';
import { WiederherstellenDialog } from './WiederherstellenDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const status: SicherungStatus = {
  zielordner: 'E:\\Sicherung', zielErreichbar: true, letzteAenderung: null, laeuft: false, wartung: false, wiederherstellungen: [], letzterFehler: null,
  letzteSicherung: { zeitpunkt: '2026-10-28T17:03:11.000Z', datei: 'buchhaltung-2026-10-28T180311.zip', anlass: 'manuell', befunde: [] },
  pruefung: { zeitpunkt: '2026-10-28T17:00:00.000Z', art: 'start', befunde: [] },
};
const archiv: ArchivInfo = { name: 'buchhaltung-2026-10-28T180311.zip', bytes: 5_000, lesbar: true, erstellt: '2026-10-28T17:03:11.000Z', anlass: 'manuell', jahre: [{ jahr: 2026, status: 'offen', buchungen: 1 }], belege: 1, pruefungOk: true };
const vorschau: WiederherstellungVorschau = {
  id: '0123456789abcdef', quelle: archiv.name, erstellt: archiv.erstellt!, erstelltDatum: '2026-10-28', anlass: 'manuell',
  archiv: { firma: 'Muster GmbH', jahre: [{ jahr: 2026, status: 'offen', buchungen: 1 }], belege: 1, letzteAenderung: null },
  aktuell: { firma: 'Muster GmbH', jahre: [{ jahr: 2026, status: 'offen', buchungen: 2 }, { jahr: 2027, status: 'offen', buchungen: 1 }], belege: 2, letzteAenderung: null },
  befunde: [], warnungen: ['Änderungen seit 28.10.2026 gehen verloren.'], sperrgrund: null,
};

describe('Datensicherung', () => {
  it('zeigt Ziel, letzte Sicherung und die Archive', async () => {
    stubApi({ '/sicherung/status': status, '/sicherung/archive': [archiv] });
    render(huelle(<Datensicherung />, { pfad: '/einstellungen?bereich=sicherung' }));
    expect(await screen.findByDisplayValue('E:\\Sicherung')).toBeTruthy();
    expect(screen.getByText(/Letzte Sicherung 28\.10\.2026, 18:03/)).toBeTruthy();
    expect(await screen.findByText('2026 · 1 Buchung')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Jetzt sichern' })).toBeTruthy();
  });

  it('öffnet die Vorschau und gibt den Knopf erst mit richtigem Datum frei', async () => {
    stubApi({ '/sicherung/status': status, '/sicherung/archive': [archiv], '/sicherung/wiederherstellung': vorschau });
    render(huelle(<Datensicherung />, { pfad: '/einstellungen?bereich=sicherung' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Wiederherstellen …' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Änderungen seit 28.10.2026 gehen verloren.')).toBeTruthy();
    expect(screen.getByText('nicht enthalten')).toBeTruthy();
    const knopf = screen.getByRole('button', { name: 'Wiederherstellen' }) as HTMLButtonElement;
    expect(knopf.disabled).toBe(true);
    const feld = screen.getByLabelText(/Datum der Sicherung/);
    fireEvent.change(feld, { target: { value: '27.10.2026' } });
    expect(knopf.disabled).toBe(true);
    fireEvent.change(feld, { target: { value: '28.10.2026' } });
    expect(knopf.disabled).toBe(false);
  });

  it('zeigt bei Sperrgrund kein Eingabefeld', () => {
    render(huelle(<WiederherstellenDialog vorschau={{ ...vorschau, sperrgrund: 'Die Datenbank in der Sicherung ist beschädigt.' }} onSchliessen={() => undefined} onFertig={() => undefined} />));
    expect(screen.getByText('Die Datenbank in der Sicherung ist beschädigt.')).toBeTruthy();
    expect(screen.queryByLabelText(/Datum der Sicherung/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Wiederherstellen' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('zeigt den Fehler der Archivabfrage statt „Keine Sicherungen gefunden.“', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/sicherung/status') return new Response(JSON.stringify(status), { status: 200 });
      return new Response(JSON.stringify({ fehler: { code: 'ZIEL', nachricht: 'Zielordner nicht lesbar' } }), { status: 500 });
    }));
    render(huelle(<Datensicherung />, { pfad: '/einstellungen?bereich=sicherung' }));
    expect(await screen.findByText('Zielordner nicht lesbar')).toBeTruthy();
    expect(screen.queryByText('Keine Sicherungen gefunden.')).toBeNull();
  });

  it('sperrt nach 404 beim Ausführen den Knopf und weist auf erneutes Öffnen hin', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: 'Vorbereitung unbekannt' } }), { status: 404 })));
    render(huelle(<WiederherstellenDialog vorschau={vorschau} onSchliessen={() => undefined} onFertig={() => undefined} />));
    fireEvent.change(screen.getByLabelText(/Datum der Sicherung/), { target: { value: '28.10.2026' } });
    const knopf = screen.getByRole('button', { name: 'Wiederherstellen' }) as HTMLButtonElement;
    expect(knopf.disabled).toBe(false);
    fireEvent.click(knopf);
    expect(await screen.findByText('Die Vorbereitung ist nicht mehr gültig. Bitte den Dialog schließen und neu öffnen.')).toBeTruthy();
    expect(knopf.disabled).toBe(true);
  });
});
