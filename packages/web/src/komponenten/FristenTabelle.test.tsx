// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FristEintrag } from '../api/hooks';
import { FristenTabelle } from './FristenTabelle';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const frist = (f: Partial<FristEintrag>): FristEintrag => ({ jahr: 2025, art: 'ust', name: 'Umsatzsteuererklärung', faelligAm: '2026-07-31', erledigtAm: null, notiz: '', ueberfaellig: false, hinweis: null, ...f });
const haken = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;

describe('FristenTabelle', () => {
  it('zeigt Überfälliges in Tagen und setzt erledigt mit heutigem Datum', async () => {
    const onSetzen = vi.fn().mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-27T10:00:00Z'));
    render(<FristenTabelle fristen={[frist({ ueberfaellig: true }), frist({ art: 'kst', name: 'Körperschaftsteuererklärung', erledigtAm: '2026-07-01' })]} onSetzen={onSetzen} />);
    expect(screen.getByText('88 Tage überfällig')).toBeTruthy();
    expect(screen.getByText('erledigt 01.07.2026')).toBeTruthy();
    fireEvent.click(haken('Umsatzsteuererklärung 2025 erledigt'));
    await waitFor(() => expect(onSetzen).toHaveBeenCalledWith(2025, 'ust', '2026-10-27'));
    await waitFor(() => expect(haken('Körperschaftsteuererklärung 2025 erledigt').disabled).toBe(false));
    fireEvent.click(haken('Körperschaftsteuererklärung 2025 erledigt'));
    await waitFor(() => expect(onSetzen).toHaveBeenCalledWith(2025, 'kst', null));
  });

  it('legt die Fristentabelle in einen scrollbaren Rahmen, damit der Status bei schmaler Breite nicht abgeschnitten wird', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-27T10:00:00Z'));
    const { container } = render(<FristenTabelle fristen={[frist({ ueberfaellig: true })]} onSetzen={vi.fn()} />);
    expect(container.querySelector('table.liste')?.closest('.tabelle-rahmen')).not.toBeNull();
  });

  it('nimmt als „heute“ das lokale Datum, nicht das UTC-Datum', async () => {
    const onSetzen = vi.fn().mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    // 27.10.2026, 00:30 Ortszeit: in Zeitzonen östlich von UTC ist es nach UTC noch der 26.10.
    vi.setSystemTime(new Date(2026, 9, 27, 0, 30));
    render(<FristenTabelle fristen={[frist({})]} onSetzen={onSetzen} />);
    fireEvent.click(haken('Umsatzsteuererklärung 2025 erledigt'));
    await waitFor(() => expect(onSetzen).toHaveBeenCalledWith(2025, 'ust', '2026-10-27'));
  });

  it('zeigt einen Fehler an, statt die Zusage unbehandelt abzulehnen, und gibt die Haken wieder frei', async () => {
    const onSetzen = vi.fn().mockRejectedValue(new Error('Server nicht erreichbar'));
    render(<FristenTabelle fristen={[frist({})]} onSetzen={onSetzen} />);
    fireEvent.click(haken('Umsatzsteuererklärung 2025 erledigt'));
    expect(await screen.findByText(/Server nicht erreichbar/)).toBeTruthy();
    await waitFor(() => expect(haken('Umsatzsteuererklärung 2025 erledigt').disabled).toBe(false));
  });

  it('sperrt die Haken, solange ein Aufruf läuft', async () => {
    let fertig!: () => void;
    const onSetzen = vi.fn().mockImplementation(() => new Promise<void>((r) => { fertig = r; }));
    render(<FristenTabelle fristen={[frist({}), frist({ art: 'kst', name: 'Körperschaftsteuererklärung' })]} onSetzen={onSetzen} />);
    const alle = () => screen.getAllByRole('checkbox') as HTMLInputElement[];
    fireEvent.click(alle()[0]!);
    await waitFor(() => expect(alle().every((k) => k.disabled)).toBe(true));
    fireEvent.click(alle()[1]!);
    expect(onSetzen).toHaveBeenCalledTimes(1);
    fertig();
    await waitFor(() => expect(alle().every((k) => !k.disabled)).toBe(true));
  });

  it('klappt Steuerjahre ohne anstehende Fristen ein', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 28, 10, 0));
    render(<FristenTabelle fristen={[frist({ jahr: 2024, faelligAm: '2025-07-31', erledigtAm: '2026-10-28' }), frist({ ueberfaellig: true })]} onSetzen={vi.fn()} />);
    const kopf2024 = screen.getByRole('button', { name: /Steuerjahr 2024/ });
    expect(kopf2024.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /Steuerjahr 2024.*alle 1 erledigt/ })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Umsatzsteuererklärung 2024 erledigt' })).toBeNull();
    fireEvent.click(kopf2024);
    expect(haken('Umsatzsteuererklärung 2024 erledigt').checked).toBe(true);
  });

  it('Voranmeldungen ohne Haken, mit Verweis auf die Seite und eindeutigen Zeilen', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-20T10:00:00Z'));
    render(
      <MemoryRouter>
        <FristenTabelle onSetzen={vi.fn()} fristen={[
          frist({ jahr: 2026, art: 'ustva', zeitraum: '02', name: 'USt-Voranmeldung Februar', faelligAm: '2026-03-10', erledigtAm: '2026-03-09', ziel: '/voranmeldung?jahr=2026&zeitraum=02' }),
          frist({ jahr: 2026, art: 'ustva', zeitraum: '03', name: 'USt-Voranmeldung März', faelligAm: '2026-04-10', ueberfaellig: true, ziel: '/voranmeldung?jahr=2026&zeitraum=03' }),
        ]} />
      </MemoryRouter>,
    );
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getAllByRole('link', { name: 'Zur Voranmeldung' }).map((a) => a.getAttribute('href'))).toEqual(['/voranmeldung?jahr=2026&zeitraum=03', '/voranmeldung?jahr=2026&zeitraum=02']);
    expect(screen.getByText('10 Tage überfällig')).toBeTruthy();
  });
});
