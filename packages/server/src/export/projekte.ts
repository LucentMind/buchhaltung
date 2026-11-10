import type { ProjektDetail, ProjektVergleich } from '@buchhaltung/shared';
import type { Auswertung, Tabelle, TabellenZeile } from './tabellen';

export type ProjektExportTeil = 'guv' | 'kategorien' | 'monate' | 'anlagen';

const eineStelle = (x: number) => x.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const prozent = (anteil: number | null): string => (anteil === null ? '' : `${eineStelle(Math.round(anteil * 1000) / 10)} %`);
const monatText = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const UMLAUTE: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
/** Dateinamen-tauglich: Kleinbuchstaben, Umlaute umgeschrieben, nur [a-z0-9]. */
const dateiKuerzel = (kuerzel: string, id: number): string =>
  kuerzel.toLowerCase().replace(/[äöüß]/g, (c) => UMLAUTE[c]!).replace(/[^a-z0-9]/g, '') || `projekt${id}`;
const zeitraum = (v: ProjektVergleich) => (v.modus === 'jahr' ? String(v.jahr) : `${v.startjahr}–${v.jahr} kumuliert`);

function guvTabelle(v: ProjektVergleich, nurId: number | null): Tabelle {
  const projekte = nurId === null ? v.projekte : v.projekte.filter((p) => p.projektId === nurId);
  const firma = (text: string, cent: number, stil: TabellenZeile['stil']): TabellenZeile => ({ zellen: [text, null, null, null, '', null, cent, ''], stil });
  return {
    titel: 'Projekt-GuV',
    spalten: [
      { titel: 'Projekt', art: 'text' }, { titel: 'Umsatz', art: 'betrag' }, { titel: 'Direkte Kosten', art: 'betrag' }, { titel: 'Deckungsbeitrag', art: 'betrag' },
      { titel: 'Schlüssel', art: 'text' }, { titel: 'Gemeinkosten', art: 'betrag' }, { titel: 'Ergebnis', art: 'betrag' }, { titel: 'Marge', art: 'text' },
    ],
    zeilen: [
      ...projekte.map((p): TabellenZeile => ({
        zellen: [`${p.kuerzel} ${p.name}`, p.umsatzCent, p.direkteKostenCent, p.deckungsbeitragCent, prozent(p.schluessel), -p.umlageCent, p.ergebnisCent, p.margeProzent === null ? '' : `${eineStelle(p.margeProzent)} %`],
      })),
      ...(nurId === null
        ? [firma('Firma, nicht verteilt', v.nichtVerteiltCent, 'konto'), firma('Ertragsteuern', v.ertragsteuerCent, 'konto'), firma('Jahresergebnis laut GuV', v.jahresergebnisCent, 'summe')]
        : []),
    ],
    ...(v.vorlaeufig ? { vortext: 'Vorläufig: Das Geschäftsjahr ist offen; der Umlageschlüssel ergibt sich aus dem Umsatz bis heute.' } : {}),
    ...(nurId === null ? { hinweis: 'Kontrollsumme: Projektergebnisse + Firma, nicht verteilt + Ertragsteuern = Jahresergebnis laut GuV.' } : {}),
  };
}

const kategorienTabelle = (d: ProjektDetail): Tabelle => ({
  titel: `Kategorien – ${d.projekt.name}`,
  spalten: [{ titel: 'Kategorie', art: 'text' }, { titel: 'Direkt', art: 'betrag' }, { titel: 'Umgelegt', art: 'betrag' }, { titel: 'Gesamt', art: 'betrag' }, { titel: '% vom Umsatz', art: 'text' }, { titel: 'Vorjahr', art: 'betrag' }],
  zeilen: d.kategorien.map((k) => ({ zellen: [k.name, k.direktCent, k.umlageCent, k.direktCent + k.umlageCent, prozent(k.anteilUmsatz), k.vorjahrCent] })),
});

const monateTabelle = (d: ProjektDetail): Tabelle => ({
  titel: `Monatsverlauf – ${d.projekt.name}`,
  spalten: [{ titel: 'Monat', art: 'text' }, { titel: 'Einnahmen', art: 'betrag' }, { titel: 'Ausgaben', art: 'betrag' }, { titel: 'Gemeinkosten', art: 'betrag' }, { titel: 'Ergebnis', art: 'betrag' }, { titel: 'Kumuliert', art: 'betrag' }],
  zeilen: d.monate.map((m) => ({ zellen: [monatText(m.monat), m.einnahmenCent, m.ausgabenCent, -m.umlageCent, m.ergebnisCent, m.kumuliertCent] })),
});

const anlagenTabelle = (d: ProjektDetail): Tabelle => ({
  titel: `Anlagen – ${d.projekt.name}`,
  spalten: [{ titel: 'Bezeichnung', art: 'text' }, { titel: 'Anschaffung', art: 'datum' }, { titel: 'Anschaffungskosten', art: 'betrag' }, { titel: `AfA ${d.jahr}`, art: 'betrag' }, { titel: 'Buchwert 31.12.', art: 'betrag' }, { titel: 'Abgang', art: 'datum' }],
  zeilen: d.anlagen.map((a) => ({ zellen: [a.bezeichnung, a.anschaffungDatum, a.anschaffungCent, a.afaJahrCent, a.buchwertEndeCent, a.abgangDatum] })),
});

/** Bericht für ein Projekt (details mit einem Eintrag) oder alle; ohne teil alle Abschnitte. */
export function projektBericht(v: ProjektVergleich, details: ProjektDetail[], teil?: ProjektExportTeil, einzeln = details.length === 1 && v.projekte.length > 1): Auswertung {
  const nur = einzeln && details.length === 1 ? details[0]!.projekt : null;
  const mit = (t: ProjektExportTeil) => teil === undefined || teil === t;
  const tabellen: Tabelle[] = [
    ...(mit('guv') ? [guvTabelle(v, nur?.id ?? null)] : []),
    ...details.flatMap((d) => [
      ...(mit('kategorien') ? [kategorienTabelle(d)] : []),
      ...(mit('monate') ? [monateTabelle(d)] : []),
      ...(mit('anlagen') && (teil === 'anlagen' || d.anlagen.length > 0) ? [anlagenTabelle(d)] : []),
    ]),
  ];
  const name = nur ? `${dateiKuerzel(nur.kuerzel, nur.id)}-` : '';
  return {
    titel: `Projektbericht ${nur ? `${nur.name} ` : ''}${zeitraum(v)}${v.vorlaeufig ? ' (vorläufig)' : ''}`,
    jahr: v.jahr,
    dateiname: `projekte-${name}${v.jahr}${v.modus === 'kumuliert' ? '-kumuliert' : ''}${teil ? `-${teil}` : ''}`,
    querformat: true,
    tabellen,
  };
}
