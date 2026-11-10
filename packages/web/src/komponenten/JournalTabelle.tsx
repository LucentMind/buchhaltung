import { SCHRITT_NAMEN, formatEuro, istAbschlussSchritt, type Buchung, type Projekt } from '@buchhaltung/shared';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { datumKurz, HERKUNFT_NAMEN, STEUER_KURZ } from './anzeige';
import { BuchungsVorschau } from './BuchungsVorschau';
import { buchungsBetrag, istAbschlussbuchung, istEinfach } from './buchungHelfer';
import { fehltBeleg, nachMonat, type Monatsgruppe } from './journalFilter';
import { ProjektChip, ProjektOptionen, projektWert } from './projekte/ProjektWahl';
import { hatGuvZeile } from './projekte/projektHelfer';
import { Icon } from './shell/Icon';
import { Chip } from './ui/Chip';

/** `nummer` null: Buchung gehört nur zu einem Kundenguthaben. */
export interface Rechnungsbezug { buchungId: number; rechnungId: number | null; nummer: string | null }

export { istEinfach };

interface Props {
  buchungen: Buchung[];
  /** Alle Buchungen des Jahres für Storno-Bezüge, wenn `buchungen` gefiltert ist. */
  alle?: Buchung[];
  gesperrt: boolean;
  onBearbeiten: (b: Buchung) => void;
  onStorno: (b: Buchung) => void;
  onLoeschen: (b: Buchung) => void;
  /** Inhalt des Belegbereichs in der Aufklappzeile; ohne Angabe gibt es keinen. */
  renderBelege?: (b: Buchung) => ReactNode;
  /** Diese Buchung ist aufgeklappt und hervorgehoben (aus Suche oder Link). */
  markiertId?: number | null;
  neuesteZuerst?: boolean;
  /** Diese Buchung wird in ihrer Aufklappzeile bearbeitet; dort steht dann `renderBearbeitung` statt der Details. */
  bearbeitetId?: number | null;
  renderBearbeitung?: (b: Buchung) => ReactNode;
  /** Buchungen, die zu einer Rechnung gehören: verlinkt und nur über die Seite Rechnungen änderbar. */
  rechnungsbezug?: Rechnungsbezug[];
  /** Projekte für Chip und Umhängen; ohne Angabe keine Projektanzeige. */
  projekte?: Projekt[];
  /** Kontonummern der Erfolgskonten; nur solche Buchungen lassen sich umhängen. */
  guvKonten?: Set<string>;
  onProjekt?: (b: Buchung, projektId: number | null) => void;
}

const ABSCHLUSS_HINWEIS = 'Abschlussbuchung: wird über den Abschlussablauf ersetzt';
const RECHNUNG_HINWEIS = 'Änderungen über die Seite Rechnungen';

/** Erstes Konto der Seite; weitere zeigt „+n“ mit Liste als Tooltip, ein Klick klappt die Buchung mit allen Zeilen auf. */
function kontoZelle(b: Buchung, seite: 'soll' | 'haben', aufklappen: () => void) {
  const echt = b.zeilen.filter((z) => z.seite === seite && !z.erzeugtDurchSteuer);
  const erste = echt[0];
  if (!erste) return <span className="leerer-wert">–</span>;
  const weitere = echt.slice(1);
  return (
    <>
      <span className="mono" title={erste.kontoName ? `${erste.konto} ${erste.kontoName}` : undefined}>{erste.konto}</span>
      {weitere.length > 0 && (
        <button type="button" className="weitere-konten" aria-label={`${weitere.length} weitere ${seite === 'soll' ? 'Soll' : 'Haben'}-Konten: ${weitere.map((z) => z.konto).join(', ')}`} title={weitere.map((z) => `${z.konto} ${z.kontoName ?? ''} · ${formatEuro(z.betragCent)}`).join('\n')} onClick={aufklappen}>
          +{weitere.length}
        </button>
      )}
    </>
  );
}

/** Geldfluss des Monats auf Kasse, Bank und Geldtransit: grün mit Plus herein, rot mit Minus hinaus. */
function Geldfluss({ g }: { g: Monatsgruppe }) {
  return (
    <span className="geldfluesse">
      {g.einnahmenCent > 0 && <span className="geldfluss rein" title="Einnahmen"><Icon name="plus" groesse={13} /><span className="unsichtbar">Einnahmen </span>{formatEuro(g.einnahmenCent)}</span>}
      {g.ausgabenCent > 0 && <span className="geldfluss raus" title="Ausgaben"><Icon name="minus" groesse={13} /><span className="unsichtbar">Ausgaben </span>{formatEuro(g.ausgabenCent)}</span>}
    </span>
  );
}

export function JournalTabelle({ buchungen, alle = buchungen, gesperrt, onBearbeiten, onStorno, onLoeschen, renderBelege, markiertId = null, neuesteZuerst = true, bearbeitetId = null, renderBearbeitung, rechnungsbezug = [], projekte = [], guvKonten, onProjekt }: Props) {
  const [offen, setOffen] = useState<number | null>(markiertId);
  useEffect(() => {
    if (markiertId === null) return;
    setOffen(markiertId);
    document.getElementById(`buchung-${markiertId}`)?.scrollIntoView?.({ block: 'center' });
  }, [markiertId]);
  // Nach dem Bearbeiten bleibt die Buchung mit ihren Details aufgeklappt.
  useEffect(() => {
    if (bearbeitetId !== null) setOffen(bearbeitetId);
  }, [bearbeitetId]);
  if (buchungen.length === 0) return <p className="leerzustand">Keine Buchungen für diese Auswahl.</p>;
  return (
    <div className="karte ohne-rand-innen tabelle-rahmen">
      <table className="journal">
        <thead>
          <tr>
            <th scope="col">Datum</th><th scope="col">Beleg-Nr.</th><th scope="col">Buchungstext</th><th scope="col">Soll</th><th scope="col">Haben</th>
            <th scope="col" className="zahl">Betrag</th><th scope="col"><span className="unsichtbar">Beleg</span></th><th scope="col"><span className="unsichtbar">Aktionen</span></th>
          </tr>
        </thead>
        {nachMonat(buchungen, neuesteZuerst).map((g) => (
          <tbody key={g.monat}>
            <tr className="gruppenzeile">
              <th scope="rowgroup" colSpan={5}>{g.titel} <span className="leise">· {g.buchungen.length === 1 ? '1 Buchung' : `${g.buchungen.length} Buchungen`}</span></th>
              <td colSpan={3} className="zahl"><Geldfluss g={g} /></td>
            </tr>
            {g.buchungen.map((b) => {
              const storniert = alle.some((x) => x.stornoFuerId === b.id);
              const abschluss = istAbschlussbuchung(b);
              const bezug = rechnungsbezug.find((x) => x.buchungId === b.id && x.nummer !== null) ?? rechnungsbezug.find((x) => x.buchungId === b.id);
              const fest = abschluss || bezug !== undefined;
              const festHinweis = abschluss ? ABSCHLUSS_HINWEIS : RECHNUNG_HINWEIS;
              const steuer = b.zeilen.find((z) => z.steuerschluessel && z.steuerschluessel !== 'KEIN')?.steuerschluessel;
              const inBearbeitung = bearbeitetId === b.id && renderBearbeitung !== undefined;
              const aufgeklappt = offen === b.id || inBearbeitung;
              const belege = b.belege?.length ?? 0;
              const klassen = [abschluss ? 'abschlussbuchung' : '', aufgeklappt ? 'aufgeklappt' : '', markiertId === b.id ? 'markiert' : ''].filter(Boolean).join(' ');
              return (
                <Fragment key={b.id}>
                  <tr id={`buchung-${b.id}`} className={klassen || undefined}>
                    <td className="zahl links">{datumKurz(b.datum)}</td>
                    <td className="mono leise">{b.belegnummer}</td>
                    <td className="text-zelle">
                      <div className="journal-text">
                        <button type="button" className="zeilen-knopf" aria-expanded={aufgeklappt} title={b.text} onClick={() => setOffen(offen === b.id ? null : b.id)}>{b.text}</button>
                        <span className="journal-tags">
                          <ProjektChip projekt={projekte.find((p) => p.id === b.projektId)} />
                          {steuer && <Chip>{STEUER_KURZ[steuer]}</Chip>}
                          {abschluss && <Chip>Abschluss</Chip>}
                          {b.stornoFuerId !== null && <Chip>Storno zu {alle.find((x) => x.id === b.stornoFuerId)?.belegnummer ?? `#${b.stornoFuerId}`}</Chip>}
                          {storniert && <Chip>storniert</Chip>}
                          {bezug && <Link to="/rechnungen">{bezug.nummer ? `Rechnung ${bezug.nummer}` : 'Kundenguthaben'}</Link>}
                        </span>
                      </div>
                    </td>
                    <td>{kontoZelle(b, 'soll', () => setOffen(b.id))}</td>
                    <td>{kontoZelle(b, 'haben', () => setOffen(b.id))}</td>
                    <td className="zahl">{formatEuro(buchungsBetrag(b))}</td>
                    <td>
                      {!abschluss && belege > 0 && <span className="beleg-da"><Icon name="bueroklammer" groesse={16} />{belege}<span className="unsichtbar"> Belege</span></span>}
                      {!abschluss && belege === 0 && fehltBeleg(b, alle) && <span className="beleg-fehlt" title="kein Beleg"><Icon name="bueroklammer" groesse={16} /><span className="unsichtbar">kein Beleg</span></span>}
                    </td>
                    <td>
                      {/* Zeilenaktionen als Symbole; sichtbar beim Überfahren, mit Tastaturfokus oder an aufgeklappten Zeilen. */}
                      <div className="zeilen-aktionen">
                        <button type="button" className="icon" aria-label={`Bearbeiten ${b.belegnummer}`} disabled={fest} onClick={() => onBearbeiten(b)}
                          title={fest ? festHinweis : gesperrt ? 'Bearbeiten (Jahr abgeschlossen – öffnet Warn-Dialog)' : istEinfach(b) ? 'Bearbeiten' : 'Bearbeiten (mehrzeilig)'}>
                          <Icon name="buchen" groesse={16} />
                        </button>
                        <button type="button" className="icon" aria-label={`Stornieren ${b.belegnummer}`} disabled={storniert || fest} onClick={() => onStorno(b)}
                          title={fest ? festHinweis : storniert ? 'Bereits storniert' : 'Stornieren'}>
                          <Icon name="storno" groesse={16} />
                        </button>
                        <button type="button" className="icon gefahr-icon" aria-label={`Löschen ${b.belegnummer}`} disabled={fest} onClick={() => onLoeschen(b)}
                          title={fest ? festHinweis : 'Löschen …'}>
                          <Icon name="loeschen" groesse={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {aufgeklappt && (
                    <tr className="detailzeile">
                      <td colSpan={8}>
                        {inBearbeitung ? (
                          <div className="detail-bearbeitung">{renderBearbeitung(b)}</div>
                        ) : (
                          <div className="detail">
                            <BuchungsVorschau zeilen={b.zeilen} />
                            <div className="detail-info">
                              <span>Herkunft: {HERKUNFT_NAMEN[b.herkunft]}{b.abschlussSchritt ? ` · ${istAbschlussSchritt(b.abschlussSchritt) ? SCHRITT_NAMEN[b.abschlussSchritt] : b.abschlussSchritt}` : ''}</span>
                              {onProjekt && guvKonten && hatGuvZeile(b, guvKonten) && b.abschlussSchritt !== 'ergebnis' && (
                                <label className="detail-projekt">Projekt
                                  <select aria-label={`Projekt ${b.belegnummer}`} value={b.projektId ?? ''} onChange={(e) => onProjekt(b, projektWert(e.target.value))}>
                                    <ProjektOptionen projekte={projekte} aktuell={b.projektId ?? null} />
                                  </select>
                                </label>
                              )}
                              {b.notiz && <span className="leise">{b.notiz}</span>}
                              {/* An Abschlussbuchungen keine Belege: der Abschlussablauf löscht und erzeugt sie neu. */}
                              {renderBelege && !abschluss && renderBelege(b)}
                              {!abschluss && (
                                <div className="aktionen detail-aktionen">
                                  <button type="button" className="sekundaer" disabled={bezug !== undefined} onClick={() => onBearbeiten(b)} title={bezug ? RECHNUNG_HINWEIS : gesperrt ? 'Jahr abgeschlossen – Speichern öffnet einen Warn-Dialog' : undefined}>
                                    <Icon name={gesperrt ? 'schloss' : 'buchen'} groesse={16} /> Bearbeiten
                                  </button>
                                  {!storniert && b.stornoFuerId === null && (
                                    <button type="button" className="text" disabled={bezug !== undefined} title={bezug ? RECHNUNG_HINWEIS : undefined} onClick={() => onStorno(b)}><Icon name="storno" groesse={16} /> Stornieren</button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
