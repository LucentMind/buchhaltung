// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Konto, Vorlage, VorlageEingabe } from '@buchhaltung/shared';
import { VorlagenVerwaltung } from './VorlagenVerwaltung';

afterEach(cleanup);

const konten: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4970', name: 'Nebenkosten des Geldverkehrs', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
];
const vorlagen: Vorlage[] = [{ id: 1, name: 'Bankgebühren', textMuster: 'Bankgebühren', gegenkonto: '4970', gegenkontoName: 'Nebenkosten des Geldverkehrs', finanzkonto: '1200', finanzkontoName: 'Bank', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'bankgeb', projektId: null }];

describe('VorlagenVerwaltung', () => {
  it('listet, legt an und löscht', async () => {
    const onSpeichern = vi.fn(async (_id: number | null, _e: VorlageEingabe) => {});
    const onLoeschen = vi.fn(async (_id: number) => {});
    render(<VorlagenVerwaltung konten={konten} vorlagen={vorlagen} onSpeichern={onSpeichern} onLoeschen={onLoeschen} />);
    expect(screen.getAllByText('Bankgebühren').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Hosting' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    fireEvent.change(screen.getByLabelText('Import-Regex'), { target: { value: 'hetzner' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Vorlage speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]).toEqual([null, { name: 'Hosting', textMuster: '', gegenkonto: '4970', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'hetzner', projektId: null }]);
    fireEvent.click(screen.getByRole('button', { name: 'Bankgebühren löschen' }));
    expect(onLoeschen).toHaveBeenCalledWith(1);
  });

  it('Bearbeiten füllt das Formular und speichert mit Id', async () => {
    const onSpeichern = vi.fn(async (_id: number | null, _e: VorlageEingabe) => {});
    render(<VorlagenVerwaltung konten={konten} vorlagen={vorlagen} onSpeichern={onSpeichern} onLoeschen={async () => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bankgebühren bearbeiten' }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Bankgebühren');
    fireEvent.change(screen.getByLabelText('Textvorschlag'), { target: { value: 'Kontoführung' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Vorlage speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toBe(1);
    expect(onSpeichern.mock.calls[0]![1]).toMatchObject({ textMuster: 'Kontoführung', importRegex: 'bankgeb' });
  });

  it('speichert das Projekt der Vorlage', async () => {
    const onSpeichern = vi.fn(async (_id: number | null, _e: VorlageEingabe) => {});
    const projekte = [{ id: 3, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv' as const, startDatum: '2025-01-01', endeDatum: null }];
    render(<VorlagenVerwaltung konten={konten} vorlagen={vorlagen} projekte={projekte} onSpeichern={onSpeichern} onLoeschen={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Hosting' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    fireEvent.change(screen.getByLabelText('Projekt'), { target: { value: '3' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Vorlage speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![1]).toMatchObject({ projektId: 3 });
  });
});
