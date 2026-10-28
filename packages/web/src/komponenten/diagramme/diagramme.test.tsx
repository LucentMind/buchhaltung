// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Anteilsbalken } from './Anteilsbalken';
import { Linienverlauf } from './Linienverlauf';
import { Rangbalken } from './Rangbalken';
import { Segmentleiste } from './Segmentleiste';
import { Wasserfall } from './Wasserfall';
import { Zeitleiste } from './Zeitleiste';

afterEach(cleanup);

describe('Diagramme', () => {
  it('Linienverlauf zeigt jeden Punkt mit Titel und beschriftet den letzten Wert', () => {
    const { container } = render(<Linienverlauf label="Bankstand 2026" punkte={[{ x: '1.1.', cent: 402_150, titel: '01.01.: 4.021,50 €' }, { x: 'Jan', cent: 331_870, titel: 'Januar: 3.318,70 €' }, { x: 'Feb', cent: 479_215, titel: 'Februar: 4.792,15 €' }]} markierung={{ index: 2, text: '+2.380,00 Beispiel Software' }} />);
    expect(screen.getByRole('img', { name: 'Bankstand 2026' })).toBeTruthy();
    expect(container.querySelectorAll('.linie-punkt')).toHaveLength(3);
    expect(screen.getByText('Januar: 3.318,70 €')).toBeTruthy();
    expect(screen.getByText('4.792,15')).toBeTruthy();
    expect(screen.getByText('+2.380,00 Beispiel Software')).toBeTruthy();
  });

  it('Rangbalken skaliert auf den größten Wert', () => {
    const { container } = render(<Rangbalken reihe="aufwand" eintraege={[{ schluessel: '4806', konto: '4806', name: 'Wartung', cent: 141_235 }, { schluessel: '4945', konto: '4945', name: 'Fortbildung', cent: 37_400 }]} />);
    const balken = container.querySelectorAll<HTMLDivElement>('.rangbalken-wert');
    expect(balken[0]!.style.width).toBe('100%');
    expect(balken[1]!.style.width).toBe('26.5%');
    expect(screen.getByText('1.412,35')).toBeTruthy();
  });

  it('Wasserfall beschriftet Zu- und Abgänge mit Vorzeichen', () => {
    const { container } = render(<Wasserfall label="GuV 2025" schritte={[{ name: 'Umsatzerlöse', cent: 128_000, art: 'start' }, { name: 'Abschreibungen', cent: -21_745, art: 'delta' }, { name: 'Ergebnis', cent: 0, art: 'summe' }]} />);
    expect(container.querySelectorAll('rect')).toHaveLength(3);
    expect(screen.getByText('+1.280,00')).toBeTruthy();
    expect(screen.getByText('−217,45')).toBeTruthy();
    expect(screen.getByText('1.062,55')).toBeTruthy();
  });

  it('Anteilsbalken nennt kleine Anteile in der Legende', () => {
    render(<Anteilsbalken label="Bilanz" zeilen={[{ name: 'Passiva', teile: [{ name: 'Eigenkapital', cent: 1_844_103, ton: 3 }, { name: 'Verbindlichkeiten', cent: 20_365, ton: 4 }] }]} />);
    expect(screen.getByRole('img', { name: 'Bilanz' })).toBeTruthy();
    expect(screen.getByText('Eigenkapital 18.441,03')).toBeTruthy();
    expect(screen.getByText('Verbindlichkeiten 203,65')).toBeTruthy();
  });

  it('Segmentleiste zeigt nur vorkommende Zustände in der Legende', () => {
    render(<Segmentleiste label="Abschluss" segmente={[{ name: 'Prüfungen', zustand: 'fehler' }, { name: 'AfA', zustand: 'entfaellt' }, { name: 'USt', zustand: 'jetzt' }, { name: 'Ergebnis', zustand: 'offen' }]} />);
    expect(screen.getByText('Fehler')).toBeTruthy();
    expect(screen.getByText('nächster Schritt')).toBeTruthy();
    expect(screen.queryByText('erledigt')).toBeNull();
  });

  it('Zeitleiste setzt heute und die Fristen auf eine Achse', () => {
    render(<Zeitleiste label="Fristen" heute="2026-10-28" punkte={[{ datum: '2026-07-31', text: 'KSt, GewSt, E-Bilanz 2025', ton: 'fehler', anzahl: 3 }, { datum: '2026-12-31', text: 'Offenlegung 2025', ton: 'neutral', anzahl: 1 }]} />);
    expect(screen.getByText('heute')).toBeTruthy();
    expect(screen.getByText('31.07. ×3')).toBeTruthy();
    expect(screen.getByText('31.07.2026: KSt, GewSt, E-Bilanz 2025')).toBeTruthy();
  });
});
