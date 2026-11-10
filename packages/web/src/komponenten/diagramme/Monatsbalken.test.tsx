// packages/web/src/komponenten/diagramme/Monatsbalken.test.tsx
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Monatsbalken } from './Monatsbalken';

afterEach(cleanup);

describe('Monatsbalken', () => {
  it('zeichnet je Monat Einnahmen und Ausgaben und die kumulierte Linie', () => {
    const monate = [
      { monat: '2026-01', einnahmenCent: 10_000, ausgabenCent: 4_000, umlageCent: -1_000, ergebnisCent: 5_000, kumuliertCent: 5_000 },
      { monat: '2026-02', einnahmenCent: 0, ausgabenCent: 2_000, umlageCent: -500, ergebnisCent: -2_500, kumuliertCent: 2_500 },
    ];
    const { container } = render(<Monatsbalken monate={monate} label="Verlauf" />);
    expect(screen.getByRole('img', { name: 'Verlauf' })).toBeTruthy();
    expect(container.querySelectorAll('.reihe-ertrag')).toHaveLength(2);
    expect(container.querySelectorAll('.reihe-aufwand')).toHaveLength(2);
    expect(container.querySelector('polyline.linie')?.getAttribute('points')?.split(' ')).toHaveLength(2);
    expect(container.querySelector('title')?.textContent).toContain('Jan');
  });
});
