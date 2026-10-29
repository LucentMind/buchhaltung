import { formatEuro, parseBetrag, type Buchung, type Kunde, type RechnungDetail, type ZuordnungArt } from '@buchhaltung/shared';
import { useState } from 'react';
import { rechnungenApi, useForderungsbuchungen, useGuthaben, useOffeneDesKunden } from '../../api/rechnungen';
import { datumDe } from '../anzeige';
import { BestaetigenDialog } from './BestaetigenDialog';
import { mailtoLink, ZAHLSTATUS_TEXT } from './rechnungHelfer';

const ZUORDNUNG_TEXT: Record<ZuordnungArt, string> = { zahlung: 'Zahlung', zahlung_storno: 'Zahlung gelöst', ausbuchung: 'Ausbuchung', guthaben: 'Guthaben', verrechnung: 'Verrechnung' };
type Finanzkonto = '1200' | '1000' | '1360';
const betragText = (cent: number) => formatEuro(cent).replace(/\s?€$/, '');
/** Summe der Haben-Zeilen auf 1400 abzüglich Soll; nur positive Beträge sind zuordenbare Zahlungseingänge. */
const haben1400 = (b: Buchung) => b.zeilen.filter((z) => z.konto === '1400').reduce((s, z) => s + (z.seite === 'haben' ? z.betragCent : -z.betragCent), 0);

function KontoWahl({ wert, onWahl }: { wert: Finanzkonto; onWahl: (k: Finanzkonto) => void }) {
  return (
    <label>Konto
      <select value={wert} onChange={(e) => onWahl(e.target.value as Finanzkonto)}>
        <option value="1200">1200 Bank</option><option value="1000">1000 Kasse</option><option value="1360">1360 Geldtransit</option>
      </select>
    </label>
  );
}

interface Rueckfrage { titel: string; text: string; folge: string; begruendung?: boolean; ausfuehren: (begruendung: string) => Promise<unknown> }

interface Props {
  r: RechnungDetail;
  kunde: Kunde | undefined;
  firma: string;
  heute: string;
  /** Führt die Aktion mit Sperrprüfung aus und meldet, ob sie gelang. */
  onAktion: (f: () => Promise<unknown>) => Promise<boolean>;
}

export function RechnungAnsicht({ r, kunde, firma, heute, onAktion }: Props) {
  const [zahlung, setZahlung] = useState<{ datum: string; betrag: string; finanzkonto: Finanzkonto } | null>(null);
  const [frage, setFrage] = useState<Rueckfrage | null>(null);
  const [zuordnung, setZuordnung] = useState<{ buchungId: string; betrag: string } | null>(null);
  const [verrechnung, setVerrechnung] = useState<{ rechnungId: string; betrag: string; datum: string } | null>(null);
  const [erstattung, setErstattung] = useState<{ betrag: string; datum: string; finanzkonto: Finanzkonto } | null>(null);
  const offenPositiv = r.offenCent > 0;
  const festgeschrieben = r.status === 'festgeschrieben';
  const jahre = [...new Set([Number(r.rechnungsdatum.slice(0, 4)), Number(heute.slice(0, 4))])];
  const { data: kandidaten = [] } = useForderungsbuchungen(jahre, zuordnung !== null);
  const zahlungseingaenge = kandidaten.filter((b) => b.stornoFuerId === null && b.id !== r.buchungId && haben1400(b) > 0);
  const { data: guthaben } = useGuthaben(r.kundeId);
  const guthabenCent = guthaben?.guthabenCent ?? 0;
  const { data: offeneDesKunden = [] } = useOffeneDesKunden(r.kundeId, verrechnung !== null);
  const verrechenbar = offeneDesKunden.filter((x) => x.offenCent > 0 && (x.art === 'rechnung' || x.art === 'altposten'));
  const zuordnenFragen = () => {
    if (!zuordnung) return;
    const b = zahlungseingaenge.find((x) => String(x.id) === zuordnung.buchungId);
    if (!b) return;
    const betragCent = parseBetrag(zuordnung.betrag);
    setFrage({
      titel: 'Zahlung zuordnen', text: `Buchung ${b.belegnummer} vom ${datumDe(b.datum)} wird mit ${formatEuro(betragCent)} der Rechnung ${r.nummer} zugeordnet.`,
      folge: r.versteuerung === 'ist' ? 'Die Umsatzsteuer wird dabei fällig gebucht (Ist-Versteuerung).' : 'Die Buchung selbst bleibt unverändert.',
      ausfuehren: async () => { await rechnungenApi.zahlung(r.id, { art: 'zuordnen', buchungId: b.id, betragCent }); setZuordnung(null); },
    });
  };
  const verrechnenFragen = () => {
    if (!verrechnung) return;
    const ziel = verrechenbar.find((x) => String(x.id) === verrechnung.rechnungId);
    if (!ziel) return;
    const betragCent = parseBetrag(verrechnung.betrag);
    setFrage({
      titel: 'Guthaben verrechnen', text: `${formatEuro(betragCent)} aus dem Guthaben von ${r.kundeName} werden am ${datumDe(verrechnung.datum)} mit der Rechnung ${ziel.nummer} verrechnet.`,
      folge: 'Das wird gebucht.',
      ausfuehren: async () => { await rechnungenApi.guthabenVerrechnen(r.kundeId, { rechnungId: ziel.id, betragCent, datum: verrechnung.datum }); setVerrechnung(null); },
    });
  };
  const erstattenFragen = () => {
    if (!erstattung) return;
    const betragCent = parseBetrag(erstattung.betrag);
    setFrage({
      titel: 'Guthaben erstatten', text: `${formatEuro(betragCent)} Guthaben werden ${r.kundeName} am ${datumDe(erstattung.datum)} über Konto ${erstattung.finanzkonto} erstattet.`,
      folge: 'Das wird gebucht.',
      ausfuehren: async () => { await rechnungenApi.guthabenErstatten(r.kundeId, { finanzkonto: erstattung.finanzkonto, datum: erstattung.datum, betragCent }); setErstattung(null); },
    });
  };
  const buchen = () => {
    if (!zahlung) return;
    void onAktion(() => rechnungenApi.zahlung(r.id, { art: 'erfassen', finanzkonto: zahlung.finanzkonto, datum: zahlung.datum, betragCent: parseBetrag(zahlung.betrag) })).then((ok) => { if (ok) setZahlung(null); });
  };
  return (
    <div className="seite-stapel">
      <p>
        <strong>{r.nummer}</strong> · {r.kundeName} · {ZAHLSTATUS_TEXT[r.zahlstatus]} · {formatEuro(r.bruttoCent)} · offen {formatEuro(r.offenCent)}
        {r.ueberfaelligTage > 0 ? ` · ${r.ueberfaelligTage} Tage überfällig` : ''}
      </p>
      <div className="aktionen">
        {r.dateiSha256 && <a className="knopf sekundaer" href={`/api/rechnungen/${r.id}/datei`} download>Herunterladen</a>}
        {r.sichtkopieSha256 && <a className="knopf sekundaer" href={`/api/rechnungen/${r.id}/sichtkopie`} download>Sichtkopie</a>}
        {kunde?.email && r.nummer && r.dateiSha256 && (
          <a className="knopf sekundaer" href={mailtoLink({ nummer: r.nummer, bruttoCent: r.bruttoCent, faelligAm: r.faelligAm }, kunde.email, firma)}>Per E-Mail senden</a>
        )}
        {r.offenCent !== 0 && (
          <button type="button" onClick={() => setZahlung({ datum: heute, betrag: formatEuro(Math.abs(r.offenCent)).replace(/\s?€$/, ''), finanzkonto: '1200' })}>
            {offenPositiv ? 'Zahlung erfassen' : 'Erstattung erfassen'}
          </button>
        )}
        {offenPositiv && festgeschrieben && (
          <button type="button" className="sekundaer" onClick={() => setZuordnung({ buchungId: '', betrag: '' })}>Zahlung zuordnen</button>
        )}
        {(r.art === 'rechnung' || r.art === 'altposten') && festgeschrieben && (
          <button type="button" className="sekundaer" onClick={() => void onAktion(() => rechnungenApi.korrektur(r.id))}>Rechnungskorrektur</button>
        )}
        {r.art === 'rechnung' && festgeschrieben && r.zuordnungen.length === 0 && (
          <button type="button" className="sekundaer" onClick={() => setFrage({ titel: 'Rechnung stornieren', text: `Zur Rechnung ${r.nummer} über ${formatEuro(r.bruttoCent)} wird eine Stornorechnung erstellt und gebucht.`, folge: 'Das wird gebucht und lässt sich nicht rückgängig machen.', ausfuehren: () => rechnungenApi.storno(r.id) })}>Stornieren</button>
        )}
        {offenPositiv && (
          <button type="button" className="sekundaer" onClick={() => setFrage({ titel: 'Rest ausbuchen', text: `Der offene Rest der Rechnung ${r.nummer} von ${formatEuro(r.offenCent)} wird ausgebucht.`, folge: 'Das wird gebucht und lässt sich nicht rückgängig machen.', ausfuehren: () => rechnungenApi.ausbuchen(r.id, { art: 'rest', datum: heute, begruendung: '' }) })}>Rest ausbuchen</button>
        )}
        {offenPositiv && (
          <button type="button" className="gefahr" onClick={() => setFrage({ titel: 'Als Forderungsverlust ausbuchen', text: `Die offene Forderung der Rechnung ${r.nummer} von ${formatEuro(r.offenCent)} wird als Forderungsverlust gebucht.`, folge: 'Das wird gebucht und lässt sich nicht rückgängig machen.', begruendung: true, ausfuehren: (g) => rechnungenApi.ausbuchen(r.id, { art: 'verlust', datum: heute, begruendung: g }) })}>Als Forderungsverlust ausbuchen</button>
        )}
      </div>
      {zahlung && (
        <form className="maske" onSubmit={(ev) => { ev.preventDefault(); buchen(); }}>
          <label>Datum<input type="date" value={zahlung.datum} onChange={(e) => setZahlung({ ...zahlung, datum: e.target.value })} /></label>
          <label>Betrag<input inputMode="decimal" value={zahlung.betrag} onChange={(e) => setZahlung({ ...zahlung, betrag: e.target.value })} /></label>
          <KontoWahl wert={zahlung.finanzkonto} onWahl={(k) => setZahlung({ ...zahlung, finanzkonto: k })} />
          <div className="aktionen voll">
            <button type="submit">Buchen</button>
            <button type="button" className="sekundaer" onClick={() => setZahlung(null)}>Abbrechen</button>
          </div>
        </form>
      )}
      {zuordnung && (
        <form className="maske" onSubmit={(ev) => { ev.preventDefault(); zuordnenFragen(); }}>
          <label className="voll">Buchung
            <select value={zuordnung.buchungId} onChange={(e) => {
              const b = zahlungseingaenge.find((x) => String(x.id) === e.target.value);
              setZuordnung({ buchungId: e.target.value, betrag: b ? betragText(Math.min(haben1400(b), r.offenCent)) : zuordnung.betrag });
            }}>
              <option value="">– Zahlungseingang auf 1400 wählen –</option>
              {zahlungseingaenge.map((b) => <option key={b.id} value={b.id}>{b.belegnummer} · {datumDe(b.datum)} · {b.text} · {formatEuro(haben1400(b))}</option>)}
            </select>
          </label>
          <label>Betrag<input inputMode="decimal" value={zuordnung.betrag} onChange={(e) => setZuordnung({ ...zuordnung, betrag: e.target.value })} /></label>
          <div className="aktionen voll">
            <button type="submit" disabled={zuordnung.buchungId === ''}>Zuordnen</button>
            <button type="button" className="sekundaer" onClick={() => setZuordnung(null)}>Abbrechen</button>
          </div>
        </form>
      )}
      {guthabenCent > 0 && (
        <>
          <h3>Guthaben</h3>
          <p>Guthaben des Kunden: {formatEuro(guthabenCent)}</p>
          <div className="aktionen">
            <button type="button" className="sekundaer" onClick={() => setVerrechnung({ rechnungId: '', betrag: betragText(guthabenCent), datum: heute })}>Guthaben verrechnen</button>
            <button type="button" className="sekundaer" onClick={() => setErstattung({ betrag: betragText(guthabenCent), datum: heute, finanzkonto: '1200' })}>Guthaben erstatten</button>
          </div>
        </>
      )}
      {verrechnung && (
        <form className="maske" onSubmit={(ev) => { ev.preventDefault(); verrechnenFragen(); }}>
          <label className="voll">Rechnung
            <select value={verrechnung.rechnungId} onChange={(e) => {
              const ziel = verrechenbar.find((x) => String(x.id) === e.target.value);
              setVerrechnung({ ...verrechnung, rechnungId: e.target.value, betrag: ziel ? betragText(Math.min(guthabenCent, ziel.offenCent)) : verrechnung.betrag });
            }}>
              <option value="">– offene Rechnung wählen –</option>
              {verrechenbar.map((x) => <option key={x.id} value={x.id}>{x.nummer} · offen {formatEuro(x.offenCent)}</option>)}
            </select>
          </label>
          <label>Betrag<input inputMode="decimal" value={verrechnung.betrag} onChange={(e) => setVerrechnung({ ...verrechnung, betrag: e.target.value })} /></label>
          <label>Datum<input type="date" value={verrechnung.datum} onChange={(e) => setVerrechnung({ ...verrechnung, datum: e.target.value })} /></label>
          <div className="aktionen voll">
            <button type="submit" disabled={verrechnung.rechnungId === ''}>Verrechnen</button>
            <button type="button" className="sekundaer" onClick={() => setVerrechnung(null)}>Abbrechen</button>
          </div>
        </form>
      )}
      {erstattung && (
        <form className="maske" onSubmit={(ev) => { ev.preventDefault(); erstattenFragen(); }}>
          <label>Datum<input type="date" value={erstattung.datum} onChange={(e) => setErstattung({ ...erstattung, datum: e.target.value })} /></label>
          <label>Betrag<input inputMode="decimal" value={erstattung.betrag} onChange={(e) => setErstattung({ ...erstattung, betrag: e.target.value })} /></label>
          <KontoWahl wert={erstattung.finanzkonto} onWahl={(k) => setErstattung({ ...erstattung, finanzkonto: k })} />
          <div className="aktionen voll">
            <button type="submit">Erstatten</button>
            <button type="button" className="sekundaer" onClick={() => setErstattung(null)}>Abbrechen</button>
          </div>
        </form>
      )}
      <h3>Verlauf</h3>
      <ul>
        {r.zuordnungen.map((z) => (
          <li key={z.id}>
            {datumDe(z.datum)} · {ZUORDNUNG_TEXT[z.art]} · {formatEuro(z.betragCent)}{z.belegnummer ? ` · Buchung ${z.belegnummer}` : ''}{' '}
            {z.art === 'zahlung' && <button type="button" className="text" onClick={() => setFrage({ titel: 'Zuordnung lösen', text: `Die Zahlung vom ${datumDe(z.datum)} über ${formatEuro(z.betragCent)} zur Rechnung ${r.nummer} wird gelöst.`, folge: 'Die Zahlung wird storniert.', ausfuehren: () => rechnungenApi.loesen(z.id) })}>Zuordnung lösen</button>}
          </li>
        ))}
        {r.mahnungen.map((m) => <li key={`m${m.id}`}>{datumDe(m.datum)} · Mahnstufe {m.stufe} · <a href={`/api/mahnungen/${m.id}/datei`} download>PDF</a></li>)}
        {r.zuordnungen.length === 0 && r.mahnungen.length === 0 && <li className="leise">Noch keine Zahlungen oder Mahnungen.</li>}
      </ul>
      {frage && (
        <BestaetigenDialog titel={frage.titel} begruendung={frage.begruendung} onAbbrechen={() => setFrage(null)}
          onBestaetigen={(g) => { const f = frage; setFrage(null); void onAktion(() => f.ausfuehren(g)); }}>
          <p>{frage.text}</p>
          <p>{frage.folge}</p>
        </BestaetigenDialog>
      )}
    </div>
  );
}
