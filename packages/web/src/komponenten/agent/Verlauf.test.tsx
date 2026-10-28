// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Verlauf } from './Verlauf';

afterEach(cleanup);

describe('Verlauf Markdown', () => {
  it('verlinkt nur interne Pfade, lässt HTML und Bilder weg', () => {
    const text = '[Konto 1200](/konten?konto=1200) und [extern](https://example.com) <script>alert(1)</script> ![bild](https://example.com/x.png) **fett**';
    const { container } = render(
      <MemoryRouter><Verlauf eintraege={[{ typ: 'assistent', id: 'n1', text, fertig: true }]} onAntwort={() => undefined} /></MemoryRouter>,
    );
    const links = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/konten?konto=1200']);
    expect(screen.getByText('extern').closest('a')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('strong')?.textContent).toBe('fett');
  });

  it('macht protokollrelative und javascript:-Links nicht anklickbar', () => {
    const text = '[a](//evil.com/x) [c](javascript:alert(1)) [d](JAVASCRIPT:alert(1)) [e](data:text/html,x) [f](mailto:a@b.de)';
    const { container } = render(
      <MemoryRouter><Verlauf eintraege={[{ typ: 'assistent', id: 'n1', text, fertig: true }]} onAntwort={() => undefined} /></MemoryRouter>,
    );
    expect(container.querySelectorAll('a')).toHaveLength(0);
    for (const t of ['a', 'c', 'd', 'e', 'f']) expect(screen.getByText(t)).toBeTruthy();
  });

  it('wandelt Verweise des Assistenten in interne Links um', () => {
    const text = 'Siehe [Buchung 123] auf [Konto 1200] und [Seite Abschluss].';
    const { container } = render(
      <MemoryRouter><Verlauf eintraege={[{ typ: 'assistent', id: 'n1', text, fertig: true }]} onAntwort={() => undefined} /></MemoryRouter>,
    );
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/buchen?beleg=123', '/konten?konto=1200', '/abschluss']);
  });

  it('zeigt bei Nutzernachrichten die Zahl der Anhänge', () => {
    render(
      <MemoryRouter><Verlauf eintraege={[{ typ: 'nutzer', text: 'Eins', anhangIds: [1] }, { typ: 'nutzer', text: 'Zwei', anhangIds: [2, 3] }, { typ: 'nutzer', text: 'Keiner', anhangIds: [] }]} onAntwort={() => undefined} /></MemoryRouter>,
    );
    expect(screen.getByText('1 Anhang', { exact: false }).textContent).toBe('1 Anhang');
    expect(screen.getByText('2 Anhänge', { exact: false }).textContent).toBe('2 Anhänge');
    expect(document.querySelectorAll('.agent-anhang-zeile')).toHaveLength(2);
  });

  it('bietet bei erreichtem Budget eine Erhöhung an, aber nur für den letzten Fehler ohne spätere Nutzernachricht', () => {
    const budget = { typ: 'fehler' as const, code: 'ERROR_MAX_BUDGET_USD', text: 'Budget erreicht' };
    const erhoehen = vi.fn();
    const { rerender } = render(<MemoryRouter><Verlauf eintraege={[budget]} onAntwort={() => undefined} onBudgetErhoehen={erhoehen} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Budget um 5 $ erhöhen' }));
    expect(erhoehen).toHaveBeenCalledTimes(1);
    rerender(<MemoryRouter><Verlauf eintraege={[budget, { typ: 'nutzer', text: 'weiter', anhangIds: [] }]} onAntwort={() => undefined} onBudgetErhoehen={erhoehen} /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Budget um 5 $ erhöhen' })).toBeNull();
    rerender(<MemoryRouter><Verlauf eintraege={[{ typ: 'fehler', code: 'INTERN', text: 'x' }]} onAntwort={() => undefined} onBudgetErhoehen={erhoehen} /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Budget um 5 $ erhöhen' })).toBeNull();
  });

  it('richtet Beträge in Tabellen rechts aus, Datum und Text nicht', () => {
    const text = ['| Was | Datum | Betrag |', '|---|---|---|', '| Adobe | 12.10.2026 | 59,99 € |'].join('\n');
    const { container } = render(<MemoryRouter><Verlauf eintraege={[{ typ: 'assistent', id: 'n1', text, fertig: true }]} onAntwort={() => undefined} /></MemoryRouter>);
    const zellen = [...container.querySelectorAll('.agent-tabelle td')].map((td) => td.className);
    expect(zellen).toEqual(['', '', 'zahl']);
  });

  it('fasst Tool-Aufrufe zu einer Zeile zusammen und zeigt laufende Arbeit an', () => {
    const w = (id: string, tool: string, ok: boolean | null) => ({ typ: 'werkzeug' as const, toolUseId: id, tool, eingabe: {}, ok, ergebnisKurz: null, dauerMs: ok === null ? null : 10 });
    const { container, rerender } = render(<MemoryRouter><Verlauf eintraege={[w('t1', 'dashboard', true), w('t2', 'pruefungen', false)]} onAntwort={() => undefined} /></MemoryRouter>);
    expect(container.querySelectorAll('.agent-schritte')).toHaveLength(1);
    expect(container.querySelector('.agent-schritte > summary')?.textContent).toContain('2 Schritte · Übersicht, Prüfungen');
    expect(screen.getByText('1 Fehler')).toBeTruthy();
    rerender(<MemoryRouter><Verlauf eintraege={[w('t1', 'dashboard', true), w('t3', 'buchung_erstellen', null)]} onAntwort={() => undefined} denkt /></MemoryRouter>);
    expect(container.querySelector('.agent-schritte > summary')?.textContent).toContain('Buchung anlegen …');
    expect(screen.getByRole('status', { name: 'Assistent arbeitet' })).toBeTruthy();
  });

  it('übersetzt den Abschluss einer abgebrochenen Runde', () => {
    render(<MemoryRouter><Verlauf eintraege={[{ typ: 'runde', kostenUsd: 0.04, tokens: { eingabe: 10, ausgabe: 5, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 9700, subtype: 'error_during_execution' }]} onAntwort={() => undefined} /></MemoryRouter>);
    expect(screen.getByText(/abgebrochen/).textContent).toBe('0,04 $ · 9,7 s · abgebrochen');
  });
});

