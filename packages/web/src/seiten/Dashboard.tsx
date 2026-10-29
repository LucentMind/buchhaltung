import { formatEuro, type Buchung } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAbschlussStatus, useBuchungen, useDashboard, useFristen, useGuv, useKontenblatt, useSaldenliste, useUst } from '../api/hooks';
import { sicherungApi, useSicherungStatus } from '../api/sicherung';
import { erledigteSchritte, schrittleiste, segmentZustand } from '../komponenten/abschlussHelfer';
import { datumDe, datumKurz, fristStatus, heuteIso, mitVorzeichen, STEUER_KURZ, zahl } from '../komponenten/anzeige';
import { buchungsBetrag } from '../komponenten/buchungHelfer';
import { aufwandNachKonto, fristPunkte, groessterZugang, jahresGruppen, monatsendSalden, sicherungsAufgaben, zuErledigen } from '../komponenten/dashboardHelfer';
import { Linienverlauf } from '../komponenten/diagramme/Linienverlauf';
import { Rangbalken } from '../komponenten/diagramme/Rangbalken';
import { Segmentleiste } from '../komponenten/diagramme/Segmentleiste';
import { Sparkline } from '../komponenten/diagramme/Sparkline';
import { Zeitleiste } from '../komponenten/diagramme/Zeitleiste';
import { JahrStatusChip } from '../komponenten/shell/JahrWechsler';
import { Chip, StatusText } from '../komponenten/ui/Chip';
import { Kennzahl } from '../komponenten/ui/Kennzahl';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

const ersteKonten = (b: Buchung) => {
  const echt = b.zeilen.filter((z) => !z.erzeugtDurchSteuer);
  return `${echt.find((z) => z.seite === 'soll')?.konto ?? '–'} an ${echt.find((z) => z.seite === 'haben')?.konto ?? '–'}`;
};

function ErgebnisSplit({ ertraege, aufwand }: { ertraege: number; aufwand: number }) {
  return (
    <>
      <div className="ergebnis-split" aria-hidden="true">
        <div className="reihe-ertrag" style={{ flexGrow: Math.max(1, ertraege) }} />
        <div className="reihe-aufwand" style={{ flexGrow: Math.max(1, aufwand) }} />
      </div>
      <div className="ergebnis-legende"><span>Erträge {zahl(ertraege)}</span><span>Aufwand {zahl(aufwand)}</span></div>
    </>
  );
}

export function Dashboard() {
  const { jahr } = useJahr();
  const heute = heuteIso();
  const heuteJahr = Number(heute.slice(0, 4));
  const { data, isLoading, error } = useDashboard(jahr);
  const { data: fristen = [] } = useFristen();
  const { data: bank } = useKontenblatt(jahr, '1200');
  const { data: salden = [] } = useSaldenliste(jahr);
  const { data: buchungen = [] } = useBuchungen(jahr);
  const { data: guv } = useGuv(jahr);
  const vorjahrDa = (data?.jahre ?? []).some((j) => j.jahr === jahr - 1);
  const { data: guvVorjahr } = useGuv(jahr - 1, vorjahrDa);
  const { data: ust } = useUst(jahr);
  const { data: abschluss } = useAbschlussStatus(jahr);
  const { data: sicherung } = useSicherungStatus();
  const queryClient = useQueryClient();
  const [sichert, setSichert] = useState(false);
  const jetztSichern = async () => {
    setSichert(true);
    try {
      await sicherungApi.sichern();
    } catch {
      // Der Fehler steht danach im Status und damit in „Zu erledigen“.
    } finally {
      setSichert(false);
      await queryClient.invalidateQueries({ queryKey: ['sicherung-status'] });
    }
  };

  if (isLoading) return <p>Lade …</p>;
  if (error || !data) return <p><StatusText ton="fehler">Übersicht konnte nicht geladen werden.</StatusText></p>;

  const bisMonat = jahr < heuteJahr ? 12 : jahr === heuteJahr ? Number(heute.slice(5, 7)) : 0;
  const verlauf = bank ? monatsendSalden(bank, bisMonat) : [];
  const bankStand = data.kontostaende.find((k) => k.konto === '1200');
  const kasse = data.kontostaende.find((k) => k.konto === '1000');
  const pruefungen = abschluss?.pruefungen ?? [];
  const aufgaben = [...zuErledigen({ fristen, pruefungen, uebernahmeJahre: data.ergebnisuebernahmeJahre, heute, belegeImEingang: data.belegeImEingang, ueberfaellig: data.ueberfaelligeRechnungen }), ...sicherungsAufgaben(sicherung, Date.now())];
  const offeneFristen = fristen.filter((f) => !f.erledigtAm).sort((a, b) => a.faelligAm.localeCompare(b.faelligAm));
  const leiste = abschluss ? schrittleiste(abschluss) : [];
  const naechster = leiste.find((s) => s.naechster);
  const kasseHinweis = pruefungen.find((p) => p.code === 'KASSE_UNVERAENDERT' || p.code === 'KASSE_HOCH');
  const ohneBeleg = new Set(pruefungen.filter((p) => p.code === 'BELEG_FEHLT').map((p) => p.buchungId));
  const letzte = [...buchungen].sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id).slice(0, 5);
  const aufwand = aufwandNachKonto(salden);
  const erster = verlauf[0];
  const letzter = verlauf[verlauf.length - 1];

  return (
    <section className="seite-stapel">
      <Seitenkopf titel={`Übersicht ${jahr}`}>
        <span className="leise">Stand {datumDe(heute)} · {buchungen.length} Buchungen</span>
      </Seitenkopf>

      {aufgaben.length > 0 && (
        <section className="karte ohne-rand-innen" aria-labelledby="zu-erledigen">
          <div className="karte-kopf innen"><h2 id="zu-erledigen">Zu erledigen</h2><Chip>{aufgaben.length}</Chip></div>
          <ul className="aufgaben">
            {aufgaben.map((a) => (
              <li key={a.schluessel}>
                <span className="aufgabe-marke"><StatusText ton={a.ton}>{a.marke}</StatusText></span>
                <span className="aufgabe-text">{a.text}{a.nebentext && <span className="leise"> · {a.nebentext}</span>}</span>
                {a.knopf === 'sichern' && <button type="button" className="sekundaer" disabled={sichert} onClick={() => void jetztSichern()}>{sichert ? 'Sichere …' : 'Jetzt sichern'}</button>}
                <Link to={a.ziel}>{a.zielText}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="kennzahlen">
        <Kennzahl titel={<>Bank <span className="konto-nr">1200</span></>} wert={formatEuro(bankStand?.saldoCent ?? 0)} unter={bank ? `${mitVorzeichen(bank.schlussCent - bank.ebCent)} seit 01.01.` : undefined}>
          <Sparkline werte={verlauf.map((p) => p.cent)} label={`Verlauf Konto 1200 ${jahr} je Monatsende`} />
        </Kennzahl>
        <Kennzahl titel={`Ergebnis ${jahr}${jahr === heuteJahr ? ' bis heute' : ''}`} wert={mitVorzeichen(guv?.jahresergebnisCent ?? data.ergebnisCent)} unter={guvVorjahr ? `Vorjahr ${mitVorzeichen(guvVorjahr.jahresergebnisCent)}` : undefined}>
          {guv && <ErgebnisSplit ertraege={guv.ertraegeCent} aufwand={guv.aufwendungenCent} />}
        </Kennzahl>
        <Kennzahl titel={`USt-Zahllast ${jahr}${abschluss?.status === 'offen' ? ', vorläufig' : ''}`} wert={ust ? formatEuro(ust.zahllastCent) : '–'} unter={ust ? `USt ${zahl(ust.umsatzsteuerCent)} − Vorsteuer ${zahl(ust.vorsteuerCent)}` : undefined} />
        {kasse && (
          <Kennzahl titel={<>Kasse <span className="konto-nr">1000</span></>} wert={formatEuro(kasse.saldoCent)} unter={kasseHinweis ? <StatusText ton="warnung">{kasseHinweis.text}</StatusText> : undefined} />
        )}
      </div>

      <div className="zeile">
        <section className="karte breit">
          <div className="karte-kopf"><h2>Bankstand {jahr}</h2><span className="leise">Konto 1200, jeweils Monatsende</span></div>
          {erster && letzter && verlauf.length > 1
            ? <Linienverlauf punkte={verlauf} label={`Bankstand ${jahr}: von ${formatEuro(erster.cent)} am 01.01. auf ${formatEuro(letzter.cent)}`} markierung={bank ? groessterZugang(bank) : undefined} />
            : <p className="leise">Noch keine Bewegungen in {jahr}.</p>}
        </section>
        <section className="karte">
          <div className="karte-kopf"><h2>Aufwand nach Konto</h2>{guv && <span className="leise">gesamt {formatEuro(guv.aufwendungenCent)}</span>}</div>
          {aufwand.length > 0 ? <Rangbalken eintraege={aufwand} reihe="aufwand" /> : <p className="leise">Kein Aufwand gebucht.</p>}
          <p><Link to="/auswertungen?reiter=guv">GuV öffnen</Link></p>
        </section>
      </div>

      <div className="zeile">
        <section className="karte breit">
          <div className="karte-kopf"><h2>Fristen</h2><Link to="/exporte">alle Fristen</Link></div>
          {offeneFristen.length === 0 ? <p className="leise">Alle Fristen erledigt.</p> : (
            <>
              <Zeitleiste punkte={fristPunkte(offeneFristen, heute)} heute={heute} label={`Offene Fristen ab ${datumDe(offeneFristen[0]!.faelligAm)}`} />
              <div className="tabelle-rahmen">
                <table className="liste">
                  <tbody>
                    {offeneFristen.slice(0, 4).map((f) => {
                      const s = fristStatus(f, heute);
                      return (
                        <tr key={`${f.jahr}-${f.art}-${f.zeitraum ?? ''}`}>
                          <td className="zahl links">{datumDe(f.faelligAm)}</td>
                          <td>{f.name} {f.jahr}{f.hinweis && <span className="leise"> · {f.hinweis}</span>}</td>
                          <td className="zahl"><StatusText ton={s.ton}>{s.text}</StatusText></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
        <section className="karte">
          <div className="karte-kopf"><h2>Abschluss {jahr}</h2>{leiste.length > 0 && <span className="leise">{erledigteSchritte(leiste)} von {leiste.length} Schritten</span>}</div>
          {leiste.length > 0 && <Segmentleiste segmente={leiste.map((s) => ({ name: s.name, zustand: segmentZustand(s) }))} label={`Abschluss ${jahr}: ${erledigteSchritte(leiste)} von ${leiste.length} Schritten erledigt oder entfallen`} />}
          {naechster && <p>Nächster Schritt: <Link to="/abschluss">{naechster.name}</Link></p>}
          <h3>Geschäftsjahre</h3>
          <div className="jahres-chips">
            {jahresGruppen(data.jahre).map((g) => <span key={g.text} className="jahres-chip">{g.text} <JahrStatusChip status={g.status} /></span>)}
          </div>
        </section>
      </div>

      {letzte.length > 0 && (
        <section className="karte ohne-rand-innen">
          <div className="karte-kopf innen"><h2>Letzte Buchungen</h2><Link to="/buchen">Journal öffnen</Link></div>
          <div className="tabelle-rahmen">
            <table className="liste">
              <tbody>
                {letzte.map((b) => {
                  const steuer = b.zeilen.find((z) => z.steuerschluessel && z.steuerschluessel !== 'KEIN')?.steuerschluessel;
                  return (
                    <tr key={b.id}>
                      <td className="zahl links">{datumKurz(b.datum)}</td>
                      <td><Link to={`/buchen?beleg=${b.id}`}>{b.text}</Link></td>
                      <td className="leise"><span className="mono">{ersteKonten(b)}</span>{steuer && <> · {STEUER_KURZ[steuer]}</>}</td>
                      <td>{ohneBeleg.has(b.id) && <StatusText ton="warnung">ohne Beleg</StatusText>}</td>
                      <td className="zahl">{formatEuro(buchungsBetrag(b))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}
