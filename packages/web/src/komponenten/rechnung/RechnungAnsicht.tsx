import { formatEuro, parseBetrag, type Kunde, type RechnungDetail, type ZuordnungArt } from '@buchhaltung/shared';
import { useState } from 'react';
import { rechnungenApi } from '../../api/rechnungen';
import { datumDe } from '../anzeige';
import { BestaetigenDialog } from './BestaetigenDialog';
import { mailtoLink, ZAHLSTATUS_TEXT } from './rechnungHelfer';

const ZUORDNUNG_TEXT: Record<ZuordnungArt, string> = { zahlung: 'Zahlung', zahlung_storno: 'Zahlung gelöst', ausbuchung: 'Ausbuchung', guthaben: 'Guthaben', verrechnung: 'Verrechnung' };
type Finanzkonto = '1200' | '1000' | '1360';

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
  const offenPositiv = r.offenCent > 0;
  const festgeschrieben = r.status === 'festgeschrieben';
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
          <label>Konto
            <select value={zahlung.finanzkonto} onChange={(e) => setZahlung({ ...zahlung, finanzkonto: e.target.value as Finanzkonto })}>
              <option value="1200">1200 Bank</option><option value="1000">1000 Kasse</option><option value="1360">1360 Geldtransit</option>
            </select>
          </label>
          <div className="aktionen voll">
            <button type="submit">Buchen</button>
            <button type="button" className="sekundaer" onClick={() => setZahlung(null)}>Abbrechen</button>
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
