import { formatEuro, type Kategorie, type KontoEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useKontenblatt, useKonten, useKontoauszugSalden, useSaldenliste, type Kontenblatt, type SaldenlisteZeile } from '../api/hooks';
import { PROJEKT_AUSWERTUNG_KEYS, projekteApi, useKontoKategorien } from '../api/projekte';
import { datumDe, datumKurz, saldoSH, zahl } from '../komponenten/anzeige';
import { Sparkline } from '../komponenten/diagramme/Sparkline';
import { ExportKnoepfe } from '../komponenten/ExportKnoepfe';
import { KontenVerwaltung } from '../komponenten/KontenVerwaltung';
import { useAgent } from '../kontext/AgentKontext';
import { auszugAbgleich, saldenGruppen, type SaldenFilter, type SaldenGruppe } from '../komponenten/saldenGruppen';
import { Icon } from '../komponenten/shell/Icon';
import { StatusText } from '../komponenten/ui/Chip';
import { Reiter } from '../komponenten/ui/Reiter';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

const FILTER: [SaldenFilter, string][] = [['bewegung', 'mit Saldo oder Bewegung'], ['bilanz', 'Bilanzkonten'], ['guv', 'GuV-Konten']];
const wert = (cent: number, f: (c: number) => string) => (cent === 0 ? <span className="leerer-wert">–</span> : f(cent));

/** Summen- und Saldenliste; das gewählte Konto klappt direkt darunter sein Kontenblatt auf (`detail`). */
function SaldenTabelle({ gruppen, liste, gewaehlt, onWahl, detail }: { gruppen: SaldenGruppe[]; liste: SaldenlisteZeile[]; gewaehlt: string | null; onWahl: (konto: string) => void; detail: ReactNode }) {
  const summe = (f: 'ebCent' | 'sollCent' | 'habenCent' | 'saldoCent') => liste.reduce((s, z) => s + z[f], 0);
  return (
    <table className="salden">
      <thead>
        <tr>
          <th scope="col">Konto</th><th scope="col" className="zahl">EB 1.1.</th><th scope="col" className="zahl">Soll</th><th scope="col" className="zahl">Haben</th>
          <th scope="col" className="anteil-spalte" title="Saldo im Verhältnis zum größten Saldo der Gruppe">Anteil</th><th scope="col" className="zahl">Saldo</th>
        </tr>
      </thead>
      {gruppen.map((g) => (
        <tbody key={g.schluessel}>
          <tr className="gruppenzeile"><th scope="rowgroup" colSpan={5}>{g.name}</th><td className="zahl">{saldoSH(g.saldoCent)}</td></tr>
          {g.zeilen.map((z) => {
            const anteil = g.maxCent ? Math.round((Math.abs(z.saldoCent) / g.maxCent) * 100) : 0;
            const offen = gewaehlt === z.konto;
            return (
              <Fragment key={z.konto}>
                <tr className={offen ? 'gewaehlt' : undefined}>
                  <td><button type="button" className="zeilen-knopf" aria-expanded={offen} onClick={() => onWahl(z.konto)}><span className="konto-nr">{z.konto}</span> {z.name}</button></td>
                  <td className="zahl">{wert(z.ebCent, saldoSH)}</td>
                  <td className="zahl">{wert(z.sollCent, zahl)}</td>
                  <td className="zahl">{wert(z.habenCent, zahl)}</td>
                  <td className="anteil-spalte">
                    {z.saldoCent !== 0 && (
                      <span className="mini-spur" title={`${anteil} % des größten Saldos in „${g.name}“`}>
                        <span className={g.schluessel === 'aufwand' ? 'mini-wert aufwand' : 'mini-wert'} style={{ width: `${Math.max(anteil, 2)}%` }} />
                      </span>
                    )}
                  </td>
                  <td className="zahl"><strong>{saldoSH(z.saldoCent)}</strong></td>
                </tr>
                {offen && <tr className="kontenblatt-zeile"><td colSpan={6}>{detail ?? <p className="leise">Lade Kontenblatt …</p>}</td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      ))}
      <tfoot>
        <tr><th scope="row">Summe</th><td className="zahl">{saldoSH(summe('ebCent'))}</td><td className="zahl">{zahl(summe('sollCent'))}</td><td className="zahl">{zahl(summe('habenCent'))}</td><td className="anteil-spalte" /><td className="zahl">{saldoSH(summe('saldoCent'))}</td></tr>
      </tfoot>
    </table>
  );
}

function KontenblattPanel({ blatt, jahr, auszug, onSchliessen }: { blatt: Kontenblatt; jahr: number; auszug: ReturnType<typeof auszugAbgleich>; onSchliessen: () => void }) {
  const soll = blatt.zeilen.reduce((s, z) => s + z.sollCent, 0);
  const haben = blatt.zeilen.reduce((s, z) => s + z.habenCent, 0);
  return (
    <div className="kontenblatt" role="region" aria-label={`Kontenblatt ${blatt.konto} ${blatt.name}`}>
      <div className="kontenblatt-uebersicht">
        <div className="kontenblatt-kopf">
          <h3>Kontenblatt {jahr}</h3>
          <ExportKnoepfe art="kontenblatt" jahr={jahr} konto={blatt.konto} />
          <button type="button" className="icon" aria-label="Kontenblatt schließen" onClick={onSchliessen}><Icon name="schliessen" /></button>
        </div>
        <div className="kontenblatt-summen"><span>EB {saldoSH(blatt.ebCent)}</span><span>Soll {zahl(soll)}</span><span>Haben {zahl(haben)}</span><strong>Schluss {saldoSH(blatt.schlussCent)}</strong></div>
        <Sparkline werte={[blatt.ebCent, ...blatt.zeilen.map((z) => z.laufendCent)]} label={`Saldoverlauf ${blatt.konto} im Jahr ${jahr}`} />
        {auszug && (auszug.bankCent === auszug.buchCent
          ? <StatusText ton="ok">Kontoauszug {datumDe(auszug.datum)}: {formatEuro(auszug.bankCent)} stimmt mit dem Buchsaldo überein</StatusText>
          : <StatusText ton="warnung">Kontoauszug {datumDe(auszug.datum)}: {formatEuro(auszug.bankCent)}, Buchsaldo {formatEuro(auszug.buchCent)}, Differenz {formatEuro(auszug.bankCent - auszug.buchCent)}</StatusText>)}
      </div>
      {blatt.zeilen.length === 0 ? <p className="leise">Keine Bewegungen in {jahr}.</p> : (
        <div className="kontenblatt-liste">
          <table className="liste">
            <tbody>
              {[...blatt.zeilen].reverse().map((z, i) => (
                <tr key={`${z.buchungId}-${i}`}>
                  <td className="zahl links">{datumKurz(z.datum)}</td>
                  <td><Link to={`/buchen?beleg=${z.buchungId}`}>{z.text}</Link></td>
                  <td className="zahl">{z.sollCent ? `${zahl(z.sollCent)} S` : `${zahl(z.habenCent)} H`}</td>
                  <td className="zahl leise">{saldoSH(z.laufendCent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Konten() {
  const { jahr } = useJahr();
  const [params, setParams] = useSearchParams();
  const ansicht = params.get('ansicht') === 'plan' ? 'plan' : 'salden';
  const konto = params.get('konto');
  const setze = (aenderung: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(aenderung)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    setParams(p, { replace: true });
  };
  const { data: liste = [], isLoading } = useSaldenliste(jahr);
  const { data: blatt } = useKontenblatt(jahr, ansicht === 'salden' ? konto : null);
  const { data: auszuege = [] } = useKontoauszugSalden(jahr);
  const { setAuswahl } = useAgent();
  useEffect(() => { setAuswahl(konto ? { konto } : null); return () => setAuswahl(null); }, [konto, setAuswahl]);
  const { data: alleKonten = [] } = useKonten(false);
  const { data: kategorien = [] } = useKontoKategorien();
  const [kategorieFehler, setKategorieFehler] = useState<string | null>(null);
  const [filter, setFilter] = useState<SaldenFilter>('bewegung');
  const queryClient = useQueryClient();

  const kontoSpeichern = async (neu: boolean, e: KontoEingabe) => {
    await (neu ? api('/konten', { method: 'POST', json: e }) : api(`/konten/${e.nummer}`, { method: 'PUT', json: e }));
    await Promise.all(['konten', 'saldenliste', 'kontenblatt'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  };

  const kategorieSetzen = async (konto: string, kategorie: Kategorie | null) => {
    setKategorieFehler(null);
    try {
      await projekteApi.kategorieSetzen(konto, kategorie);
      await Promise.all(['konto-kategorien', ...PROJEKT_AUSWERTUNG_KEYS].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    } catch (e) {
      setKategorieFehler(e instanceof Error ? e.message : 'Kategorie konnte nicht gespeichert werden');
      await queryClient.invalidateQueries({ queryKey: ['konto-kategorien'] });
    }
  };

  return (
    <section>
      <Seitenkopf bereich="Bücher" titel={`Konten ${jahr}`}>{ansicht === 'salden' && <ExportKnoepfe art="saldenliste" jahr={jahr} />}</Seitenkopf>
      <Reiter label="Ansicht" reiter={[{ wert: 'salden', name: 'Summen und Salden' }, { wert: 'plan', name: 'Kontenplan', anzahl: alleKonten.length }]} aktiv={ansicht} onWahl={(w) => setze({ ansicht: w === 'plan' ? 'plan' : null, konto: null })} />
      {ansicht === 'plan' && kategorieFehler && <StatusText ton="fehler">{kategorieFehler}</StatusText>}
      {ansicht === 'plan' ? <KontenVerwaltung konten={alleKonten} onSpeichern={kontoSpeichern} kategorien={kategorien} onKategorie={kategorieSetzen} /> : (
        <>
          <div className="filterleiste">
            {FILTER.map(([w, name]) => <button key={w} type="button" className="filter-chip" aria-pressed={filter === w} onClick={() => setFilter(w)}>{name}</button>)}
            <span className="leise">S = Soll, H = Haben · Klick auf ein Konto klappt das Kontenblatt auf und wieder zu</span>
          </div>
          <section className="karte ohne-rand-innen tabelle-rahmen">
            {isLoading ? <p>Lade …</p> : (
              <SaldenTabelle
                gruppen={saldenGruppen(liste, filter)} liste={liste} gewaehlt={konto} onWahl={(k) => setze({ konto: k === konto ? null : k })}
                detail={blatt && blatt.konto === konto ? <KontenblattPanel blatt={blatt} jahr={jahr} auszug={auszugAbgleich(blatt, auszuege)} onSchliessen={() => setze({ konto: null })} /> : null}
              />
            )}
          </section>
        </>
      )}
    </section>
  );
}
