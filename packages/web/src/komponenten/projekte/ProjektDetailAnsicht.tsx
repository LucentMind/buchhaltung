// packages/web/src/komponenten/projekte/ProjektDetailAnsicht.tsx
import type { AuswertungModus, ProjektDetail, ProjektZeile } from '@buchhaltung/shared';
import { formatEuro } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useKonten } from '../../api/hooks';
import { projekteApi, useProjektBuchungen, useProjektDetail, useProjekte } from '../../api/projekte';
import { datumDe, zahl } from '../anzeige';
import { Monatsbalken } from '../diagramme/Monatsbalken';
import { Rangbalken } from '../diagramme/Rangbalken';
import type { WasserfallSchritt } from '../diagramme/skala';
import { Wasserfall } from '../diagramme/Wasserfall';
import { Kennzahl } from '../ui/Kennzahl';
import { StatusText } from '../ui/Chip';
import { ProjektOptionen, projektWert } from './ProjektWahl';
import { guvKontoMenge, hatGuvZeile, prozentText } from './projektHelfer';

/** Umsatz → direkte Kosten je Kategorie → Deckungsbeitrag → Gemeinkosten → Ergebnis. */
export function wasserfallSchritte(d: ProjektDetail): WasserfallSchritt[] {
  const z = d.modus === 'kumuliert' ? d.kumuliertZeile : d.jahrZeile;
  const deltas = d.kategorien.filter((k) => k.kategorie !== 'umsatz' && k.direktCent !== 0).map((k) => ({ name: k.name, cent: k.direktCent, art: 'delta' as const }));
  // Kategorie-Überschreibungen können vom Umsatz-Posten abweichen; der Rest hält die Summen stimmig.
  const rest = z.deckungsbeitragCent - z.umsatzCent - deltas.reduce((s, x) => s + x.cent, 0);
  return [
    { name: 'Umsatz', cent: z.umsatzCent, art: 'start' },
    ...deltas,
    ...(rest !== 0 ? [{ name: 'Sonstige Zuordnung', cent: rest, art: 'delta' as const }] : []),
    { name: 'Deckungsbeitrag', cent: z.deckungsbeitragCent, art: 'summe' },
    { name: 'Gemeinkosten', cent: z.umlageCent, art: 'delta' },
    { name: 'Ergebnis', cent: z.ergebnisCent, art: 'summe' },
  ];
}

function Kacheln({ titel, z }: { titel: string; z: ProjektZeile }) {
  return (
    <div className="kennzahlen">
      <Kennzahl titel={`Umsatz ${titel}`} wert={formatEuro(z.umsatzCent)} />
      <Kennzahl titel={`Deckungsbeitrag ${titel}`} wert={formatEuro(z.deckungsbeitragCent)} unter={`direkte Kosten ${formatEuro(z.direkteKostenCent)}`} />
      <Kennzahl titel={`Ergebnis ${titel}`} wert={formatEuro(z.ergebnisCent)} unter={`Gemeinkosten ${formatEuro(z.umlageCent)} · Schlüssel ${prozentText(z.schluessel)}`} />
    </div>
  );
}

export function ProjektDetailAnsicht({ projektId, jahr, modus }: { projektId: number; jahr: number; modus: AuswertungModus }) {
  const { data: d, error } = useProjektDetail(projektId, jahr, modus);
  const { data: buchungen = [] } = useProjektBuchungen(jahr, projektId);
  const { data: projekte = [] } = useProjekte();
  const { data: konten = [] } = useKonten(false);
  const guv = useMemo(() => guvKontoMenge(konten), [konten]);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const aktualisieren = () => Promise.all(['projektauswertung', 'projektdetail', 'projekt-buchungen', 'buchungen'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  if (error) return <StatusText ton="fehler">{error instanceof Error ? error.message : 'Laden fehlgeschlagen'}</StatusText>;
  if (!d) return <p>Lade …</p>;

  const afaUmhaengen = async () => {
    setFehler(null);
    try {
      const e = await projekteApi.afaUmhaengen(projektId, jahr);
      setMeldung(`${e.umgehaengt} AfA-Buchung${e.umgehaengt === 1 ? '' : 'en'} umgehängt${e.ohneTreffer.length > 0 ? `; ohne eindeutigen Treffer: ${e.ohneTreffer.join(', ')}` : ''}`);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Umhängen fehlgeschlagen');
    }
    await aktualisieren();
  };
  const umhaengen = async (buchungId: number, ziel: number | null) => {
    setFehler(null);
    try {
      await projekteApi.umhaengen(buchungId, ziel);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Umhängen fehlgeschlagen');
    }
    await aktualisieren();
  };

  return (
    <section className="seite-stapel">
      <p><Link to="/projekte">← alle Projekte</Link></p>
      <h1><span className={`projekt-punkt ton-${d.projekt.ton}`} aria-hidden="true" /> {d.projekt.name}</h1>
      {d.projekt.beschreibung && <p className="leise">{d.projekt.beschreibung}</p>}
      {d.vorlaeufig && <StatusText ton="neutral">{jahr} ist nicht abgeschlossen; die Zahlen sind vorläufig.</StatusText>}
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      <Kacheln titel={String(jahr)} z={d.jahrZeile} />
      <Kacheln titel="kumuliert" z={d.kumuliertZeile} />
      <div className="karte">
        <h2>Vom Umsatz zum Ergebnis</h2>
        <Wasserfall schritte={wasserfallSchritte(d)} label={`Vom Umsatz zum Ergebnis ${d.projekt.name}`} />
      </div>
      <div className="karte">
        <h2>Monatsverlauf</h2>
        <Monatsbalken monate={d.monate} label={`Einnahmen und Ausgaben je Monat ${d.projekt.name}`} />
      </div>
      <div className="karte">
        <h2>Kosten nach Kategorie</h2>
        <Rangbalken reihe="aufwand" eintraege={d.kategorien.filter((k) => k.direktCent + k.umlageCent < 0).map((k) => ({ schluessel: k.kategorie, name: `${k.name} · ${prozentText(k.anteilUmsatz === null ? null : Math.abs(k.anteilUmsatz))} vom Umsatz`, cent: -(k.direktCent + k.umlageCent) }))} />
      </div>
      <div className="karte ohne-rand-innen tabelle-rahmen">
        <table aria-label={`Kategorien ${d.projekt.name} ${jahr}`}>
          <thead><tr><th scope="col">Kategorie</th><th scope="col" className="zahl">Direkt</th><th scope="col" className="zahl">Umlage</th><th scope="col" className="zahl">Summe</th><th scope="col" className="zahl">Vorjahr</th><th scope="col" className="zahl">Anteil am Umsatz</th></tr></thead>
          <tbody>
            {d.kategorien.map((k) => (
              <tr key={k.kategorie}>
                <td>{k.name}</td>
                <td className="zahl">{zahl(k.direktCent)}</td>
                <td className="zahl">{zahl(k.umlageCent)}</td>
                <td className="zahl">{zahl(k.direktCent + k.umlageCent)}</td>
                <td className="zahl">{k.vorjahrCent === null ? '–' : zahl(k.vorjahrCent)}</td>
                <td className="zahl">{prozentText(k.anteilUmsatz)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="karte">
        <h2>Anlagen und Abschreibung</h2>
        {d.hinweise.filter((h) => h.art === 'afa_abweichung').map((h, i) => (
          <StatusText key={i} ton="warnung">
            {h.art === 'afa_abweichung' && <>AfA {h.jahr}: beim Projekt gebucht {formatEuro(h.gebuchtCent)}, laut Anlagen {formatEuro(h.sollCent)}. </>}
            <button type="button" className="text" onClick={() => void afaUmhaengen()}>AfA-Buchungen umhängen</button>
          </StatusText>
        ))}
        {meldung && <p role="status">{meldung}</p>}
        {d.anlagen.length === 0 ? <p className="leise">Keine Anlagen bei diesem Projekt. Zuordnen unter <Link to="/anlagen">Anlagen</Link>.</p> : (
          <table aria-label={`Anlagen ${d.projekt.name}`}>
            <thead><tr><th scope="col">Anlage</th><th scope="col">Anschaffung</th><th scope="col" className="zahl">AK</th><th scope="col" className="zahl">AfA {jahr}</th><th scope="col" className="zahl">Buchwert 31.12.</th></tr></thead>
            <tbody>
              {d.anlagen.map((a) => (
                <tr key={a.anlageId}><td>{a.bezeichnung}{a.abgangDatum && <span className="leise"> (Abgang {datumDe(a.abgangDatum)})</span>}</td><td>{datumDe(a.anschaffungDatum)}</td><td className="zahl">{zahl(a.anschaffungCent)}</td><td className="zahl">{zahl(a.afaJahrCent)}</td><td className="zahl">{zahl(a.buchwertEndeCent)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="karte">
        <h2>Warenbestand</h2>
        <p className="leise">Folgt mit Teil 2 (Inventur und Bestandsbewertung).</p>
      </div>
      <div className="karte ohne-rand-innen tabelle-rahmen">
        <table aria-label={`Buchungen ${d.projekt.name} ${jahr}`}>
          <thead><tr><th scope="col">Datum</th><th scope="col">Beleg</th><th scope="col">Text</th><th scope="col">Projekt</th></tr></thead>
          <tbody>
            {buchungen.map((b) => (
              <tr key={b.id}>
                <td>{datumDe(b.datum)}</td>
                <td><Link to={`/buchen?beleg=${b.id}`}>{b.belegnummer}</Link></td>
                <td>{b.text}</td>
                <td>
                  {hatGuvZeile(b, guv) && b.abschlussSchritt !== 'ergebnis' && (
                    <select aria-label={`Projekt ${b.belegnummer}`} value={b.projektId ?? ''} onChange={(e) => void umhaengen(b.id, projektWert(e.target.value))}>
                      <ProjektOptionen projekte={projekte} aktuell={b.projektId ?? null} />
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
