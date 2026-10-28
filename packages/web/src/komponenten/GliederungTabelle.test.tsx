// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { GliederungPosten } from '@buchhaltung/shared';
import { GliederungTabelle } from './GliederungTabelle';

afterEach(cleanup);

const aktiva: GliederungPosten[] = [
  { schluessel: 'AV', bezeichnung: 'A. Anlagevermögen', betragCent: 0, konten: [] },
  { schluessel: 'UV', bezeichnung: 'B. Umlaufvermögen', betragCent: 1_864_468, konten: [{ konto: '1000', name: 'Kasse', typ: 'aktiv', saldoCent: 1_462_318 }, { konto: '1200', name: 'Bank', typ: 'aktiv', saldoCent: 402_150 }] },
];
const aktivaVorjahr: GliederungPosten[] = [
  { schluessel: 'AV', bezeichnung: 'A. Anlagevermögen', betragCent: 0, konten: [] },
  { schluessel: 'UV', bezeichnung: 'B. Umlaufvermögen', betragCent: 1_870_130, konten: [{ konto: '1000', name: 'Kasse', typ: 'aktiv', saldoCent: 1_462_318 }, { konto: '1200', name: 'Bank', typ: 'aktiv', saldoCent: 407_812 }] },
];

describe('GliederungTabelle', () => {
  it('zeigt Posten, Konten und Summe in einer Spalte', () => {
    render(<GliederungTabelle posten={aktiva} titel="Aktiva" jahr={2025} summeLabel="Summe Aktiva" summeCent={1_864_468} />);
    expect(screen.getByRole('columnheader', { name: 'Aktiva' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: '2025' })).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'B. Umlaufvermögen' })).toBeTruthy();
    expect(screen.getAllByText('18.644,68')).toHaveLength(2);
    expect(screen.getByText('Bank')).toBeTruthy();
    expect(screen.getByText('Summe Aktiva')).toBeTruthy();
  });

  it('zeigt das Vorjahr je Posten und Konto', () => {
    render(<GliederungTabelle posten={aktiva} jahr={2025} vorjahr={{ jahr: 2024, posten: aktivaVorjahr, summeCent: 1_870_130 }} summeLabel="Summe Aktiva" summeCent={1_864_468} />);
    const bank = screen.getByText('Bank').closest('tr')!;
    expect(within(bank).getByText('4.021,50')).toBeTruthy();
    expect(within(bank).getByText('4.078,12')).toBeTruthy();
    expect(screen.getAllByText('18.701,30')).toHaveLength(2);
  });

  it('blendet Nullposten aus und nennt sie darunter', () => {
    render(<GliederungTabelle posten={aktiva} nullAusblenden />);
    expect(screen.queryByRole('rowheader', { name: 'A. Anlagevermögen' })).toBeNull();
    expect(screen.getByText('ausgeblendet: A. Anlagevermögen (0,00)')).toBeTruthy();
  });

  it('zeigt Passiva-Konten mit Vorzeichen relativ zum Posten', () => {
    const posten: GliederungPosten[] = [{
      schluessel: 'EK', bezeichnung: 'A. Eigenkapital', betragCent: 1_928_766,
      konten: [
        { konto: '0800', name: 'Gezeichnetes Kapital', typ: 'passiv', saldoCent: -2_500_000 },
        { konto: '0860/0868', name: 'Gewinn-/Verlustvortrag', typ: 'eigenkapital_ergebnis', saldoCent: 571_234 },
        { konto: '----', name: 'Jahresfehlbetrag', typ: 'eigenkapital_ergebnis', saldoCent: 0 },
      ],
    }];
    render(<GliederungTabelle posten={posten} vorzeichen={-1} />);
    expect(screen.getByText('25.000,00')).toBeTruthy();
    expect(screen.getByText('−5.712,34')).toBeTruthy();
    expect(screen.getByText('19.287,66')).toBeTruthy();
    expect(screen.queryByText('----')).toBeNull();
  });

  it('leitet das Vorzeichen in der GuV je Posten ab', () => {
    const posten: GliederungPosten[] = [
      { schluessel: 'UMSATZ', bezeichnung: '1. Umsatzerlöse', betragCent: 90_000, konten: [{ konto: '8400', name: 'Erlöse 19 %', typ: 'ertrag', saldoCent: -100_000 }, { konto: '8736', name: 'Gewährte Skonti', typ: 'ertrag', saldoCent: 10_000 }] },
      { schluessel: 'SONST_AUFWAND', bezeichnung: '6. Sonstige Aufwendungen', betragCent: 4_000, konten: [{ konto: '4970', name: 'Nebenkosten des Geldverkehrs', typ: 'aufwand', saldoCent: 5_000 }, { konto: '4980', name: 'Erstattung', typ: 'aufwand', saldoCent: -1_000 }] },
    ];
    render(<GliederungTabelle posten={posten} />);
    expect(screen.getByText('1.000,00')).toBeTruthy();
    expect(screen.getByText('−100,00')).toBeTruthy();
    expect(screen.getByText('50,00')).toBeTruthy();
    expect(screen.getByText('−10,00')).toBeTruthy();
  });
});
