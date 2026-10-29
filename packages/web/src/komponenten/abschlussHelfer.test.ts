import { describe, expect, it } from 'vitest';
import type { AbschlussStatus, Pruefung, SchrittInfo } from '../api/hooks';
import { erledigteSchritte, naechsterBuchungsschritt, pruefungsGruppen, pruefungsZiel, schrittleiste, segmentZustand, verlustvortragTeile } from './abschlussHelfer';

const schritt = (s: SchrittInfo['schritt'], status: SchrittInfo['status']): SchrittInfo => ({ schritt: s, status, buchungen: [], soll: [], hinweis: null });
const status = (teil: Partial<AbschlussStatus>): AbschlussStatus => ({
  jahr: 2026, status: 'offen', abschliessbar: false, gruende: [], pruefungen: [],
  schritte: [schritt('afa', 'entfaellt'), schritt('ust', 'offen'), schritt('rueckstellung', 'entfaellt'), schritt('ergebnis', 'offen'), schritt('verwendung', 'offen')],
  bilanz: { differenzCent: 0 } as AbschlussStatus['bilanz'], guv: {} as AbschlussStatus['guv'], steuern: {} as AbschlussStatus['steuern'],
  ...teil,
});

describe('schrittleiste', () => {
  it('leitet acht Schritte ab und markiert den nächsten offenen', () => {
    const l = schrittleiste(status({ pruefungen: [{ code: 'SCHRITT_OFFEN', grad: 'fehler', bereich: 'abschluss', text: 'x' }, { code: 'SCHRITT_OFFEN', grad: 'fehler', bereich: 'abschluss', text: 'y' }] }));
    expect(l.map((s) => [s.nr, s.name, s.zustand, s.text])).toEqual([
      [1, 'Prüfungen', 'fehler', '2 Fehler'], [2, 'AfA', 'entfaellt', 'entfällt'], [3, 'USt-Verrechnung', 'offen', 'offen'], [4, 'Rückstellungen', 'entfaellt', 'entfällt'],
      [5, 'Ergebnisbuchung', 'offen', 'offen'], [6, 'Ergebnisverwendung', 'offen', 'offen'], [7, 'Bilanz prüfen', 'erledigt', 'geht auf'], [8, 'Abschließen', 'gesperrt', 'gesperrt'],
    ]);
    expect(l.filter((s) => s.naechster).map((s) => s.nr)).toEqual([3]);
    expect(segmentZustand(l[2]!)).toBe('jetzt');
    expect(segmentZustand(l[7]!)).toBe('offen');
    expect(erledigteSchritte(l)).toBe(3);
  });

  it('zeigt ein abgeschlossenes Jahr vollständig erledigt', () => {
    const fertig = (['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'] as const).map((s) => schritt(s, 'aktuell'));
    const l = schrittleiste(status({ status: 'abgeschlossen', schritte: fertig }));
    expect(l.every((s) => s.zustand === 'erledigt')).toBe(true);
    expect(l.some((s) => s.naechster)).toBe(false);
  });

  it('zeigt eine Bilanzdifferenz als Fehler und „bereit“ für abschließbare Jahre', () => {
    const l = schrittleiste(status({ abschliessbar: true, bilanz: { differenzCent: -641_257 } as AbschlussStatus['bilanz'] }));
    expect(l[6]).toMatchObject({ zustand: 'fehler', text: 'Differenz −6.412,57' });
    expect(l[7]).toMatchObject({ zustand: 'offen', text: 'bereit' });
  });
});

describe('Prüfungen und Steuern', () => {
  const p = (code: string, grad: Pruefung['grad'], text: string, extra: Partial<Pruefung> = {}): Pruefung => ({ code, grad, bereich: ['SCHRITT_OFFEN', 'SCHRITT_VERALTET', 'STEUERKONTEN_OFFEN'].includes(code) ? 'abschluss' : 'laufend', text, ...extra });

  it('trennt Fehler, Hinweise und fehlende Belege', () => {
    const g = pruefungsGruppen([
      p('SCHRITT_OFFEN', 'fehler', 'Abschlussschritt „Ergebnisbuchung“ ist noch nicht erzeugt'),
      p('KASSE_HOCH', 'hinweis', 'Kassenbestand 14.623,18 € liegt über 1.000,00 €', { konto: '1000' }),
      p('BELEG_FEHLT', 'hinweis', 'Buchung 2026-07-002 hat keinen Beleg', { buchungId: 7 }),
    ]);
    expect([g.fehler.length, g.hinweise.length, g.belegFehlt.length]).toEqual([1, 1, 1]);
  });

  it('verweist auf Schritt, Buchung oder Konto', () => {
    expect(pruefungsZiel(p('SCHRITT_OFFEN', 'fehler', 'Abschlussschritt „Umsatzsteuer-Verrechnung“ ist noch nicht erzeugt'))).toEqual({ href: '#schritt-ust', text: 'Schritt 3', anker: true });
    expect(pruefungsZiel(p('STEUERKONTEN_OFFEN', 'hinweis', 'Steuerkonten zum 31.12. nicht verrechnet'))).toEqual({ href: '#schritt-ust', text: 'Schritt 3', anker: true });
    expect(pruefungsZiel(p('BELEG_FEHLT', 'hinweis', 'x', { buchungId: 7 }))).toEqual({ href: '/buchen?beleg=7', text: 'Buchung öffnen', anker: false });
    expect(pruefungsZiel(p('KASSE_HOCH', 'hinweis', 'x', { konto: '1000' }))).toEqual({ href: '/konten?konto=1000', text: 'Konto öffnen', anker: false });
    expect(pruefungsZiel(p('BELEGNUMMER_LUECKE', 'hinweis', 'x'))).toBeNull();
  });

  it('zeigt genutzten und neu entstandenen Verlustvortrag', () => {
    expect(verlustvortragTeile(796_942, 768_321)).toEqual([{ name: 'verbleibt', cent: 768_321, ton: 3 }, { name: 'genutzt', cent: 28_621, ton: 4 }]);
    expect(verlustvortragTeile(773_024, 796_942)).toEqual([{ name: 'bisher', cent: 773_024, ton: 3 }, { name: 'neu hinzu', cent: 23_918, ton: 2 }]);
  });

  it('nennt den nächsten Buchungsschritt', () => {
    expect(naechsterBuchungsschritt(schrittleiste(status({})))).toBe('ust');
    const fertig = (['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'] as const).map((s) => schritt(s, 'aktuell'));
    expect(naechsterBuchungsschritt(schrittleiste(status({ schritte: fertig, abschliessbar: true })))).toBeNull();
  });
});
