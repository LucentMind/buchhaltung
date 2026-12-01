import { feldFehler, RechnungEinstellungSchema, type RechnungEinstellung } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { rechnungenApi, useRechnungEinstellungen } from '../../api/rechnungen';
import { Feld, useFeldPruefung } from '../ui/Feld';
import { preisAnzeige, preisLesen } from './rechnungHelfer';
import { ZahlFeld } from './ZahlFeld';

type TextFeld = 'iban' | 'bic' | 'bank' | 'kontaktName' | 'email' | 'telefon' | 'website' | 'formatRechnung' | 'formatKunde';
type LangText = 'textZahlung' | 'textFussUnternehmen' | 'textFussPrivat' | 'textMahnung1' | 'textMahnung2' | 'textMahnung3';
type ZahlEinstellung = 'zahlungszielTage' | 'mahnfristTage';
const FELDER: [TextFeld, string][] = [['iban', 'IBAN'], ['bic', 'BIC'], ['bank', 'Bank'], ['kontaktName', 'Kontakt (Name)'], ['email', 'E-Mail'], ['telefon', 'Telefon'], ['website', 'Website'], ['formatRechnung', 'Nummernformat Rechnungen'], ['formatKunde', 'Nummernformat Kunden']];
const ZAHLEN: [ZahlEinstellung, string][] = [['zahlungszielTage', 'Zahlungsziel (Tage)'], ['mahnfristTage', 'Mahnfrist (Tage)']];
const TEXTE: [LangText, string][] = [['textZahlung', 'Zahlungstext'], ['textFussUnternehmen', 'Fußtext Unternehmen'], ['textFussPrivat', 'Fußtext Privatkunden'], ['textMahnung1', 'Text Zahlungserinnerung'], ['textMahnung2', 'Text Mahnung'], ['textMahnung3', 'Text letzte Mahnung']];

export function RechnungEinstellungKarte() {
  const { data } = useRechnungEinstellungen();
  const [e, setE] = useState<RechnungEinstellung | null>(null);
  const [letzte, setLetzte] = useState('');
  const [meldung, setMeldung] = useState<string | null>(null);
  const [logoStand, setLogoStand] = useState(() => Date.now());
  const queryClient = useQueryClient();
  const p = useFeldPruefung(e ? feldFehler(RechnungEinstellungSchema, e) : {});
  const nummerHinweisId = useId();
  useEffect(() => { if (data) { setE(data); setLetzte(String(data.letzteRechnung)); } }, [data]);
  if (!e) return <p>Lade …</p>;
  const neu = () => queryClient.invalidateQueries({ queryKey: ['rechnung-einstellungen'] });
  const fang = async (f: () => Promise<unknown>, ok: string) => {
    setMeldung(null);
    try { await f(); setMeldung(ok); await neu(); } catch (err) { setMeldung(err instanceof Error ? err.message : 'Fehler'); }
  };
  const letzteNummer = /^\d+$/.test(letzte) ? Number(letzte) : null;
  const nummerFehler = letzteNummer === null ? 'Bitte eine ganze Zahl eingeben' : letzteNummer < e.letzteRechnung ? `Der Wert lässt sich nur erhöhen, mindestens ${e.letzteRechnung}` : undefined;

  return (
    <div className="seite-stapel">
      <form
        className="maske"
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!p.freigeben(ev.currentTarget)) return setMeldung(null);
          void fang(() => rechnungenApi.einstellungenSpeichern(e), 'Gespeichert');
        }}
      >
        {FELDER.map(([f, l]) => <Feld key={f} pruefung={p} name={f} label={l}><input {...p.eingabe(f)} value={e[f]} onChange={(ev) => setE({ ...e, [f]: ev.target.value })} /></Feld>)}
        {ZAHLEN.map(([f, l]) => <Feld key={f} pruefung={p} name={f} label={l}><input {...p.eingabe(f)} type="number" min={0} value={e[f]} onChange={(ev) => setE({ ...e, [f]: Number(ev.target.value) })} /></Feld>)}
        <Feld pruefung={p} name="bagatellCent" label="Bagatellgrenze (€)"><ZahlFeld eingabe={p.eingabe('bagatellCent')} label="Bagatellgrenze (€)" wert={e.bagatellCent} anzeige={preisAnzeige} lies={preisLesen} onWert={(n) => setE((x) => (x ? { ...x, bagatellCent: n } : x))} /></Feld>
        {TEXTE.map(([f, l]) => <Feld key={f} pruefung={p} name={f} label={l} className="voll"><textarea {...p.eingabe(f)} rows={3} value={e[f]} onChange={(ev) => setE({ ...e, [f]: ev.target.value })} /></Feld>)}
        <p className="voll leise">Platzhalter: {'{betrag}'}, {'{faellig_am}'}, {'{nummer}'}, {'{tage}'}, {'{datum}'}, in Mahnungen zusätzlich {'{offen}'}, {'{frist}'}.</p>
        <div className="aktionen voll"><button type="submit">Speichern</button></div>
      </form>
      <section>
        <h3>Nummernkreis Rechnungen</h3>
        <p>Beim Umstieg aus einem anderen Programm dessen letzte Rechnungsnummer eintragen, z. B. 11 – die nächste Rechnung ist dann R-00012. Der Wert lässt sich nur erhöhen.</p>
        <div className="aktionen">
          <label>Letzte vergebene Nummer <input type="number" min={e.letzteRechnung} value={letzte} aria-invalid={nummerFehler ? true : undefined} aria-describedby={nummerFehler ? nummerHinweisId : undefined} onChange={(ev) => setLetzte(ev.target.value)} /></label>
          <button type="button" className="sekundaer" disabled={nummerFehler !== undefined} onClick={() => void fang(() => rechnungenApi.letzteNummer('rechnung', letzteNummer!), 'Nummernkreis gesetzt')}>Übernehmen</button>
          {nummerFehler && <p className="feld-hinweis" id={nummerHinweisId}>{nummerFehler}</p>}
        </div>
      </section>
      <section>
        <h3>Logo</h3>
        {e.logo && <p><img src={`/api/rechnung-einstellungen/logo?${logoStand}`} alt="Logo" style={{ maxHeight: 60 }} /></p>}
        <div className="aktionen">
          <input type="file" accept="image/png,image/jpeg" aria-label="Logo hochladen" onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void fang(() => rechnungenApi.logoHochladen(f), 'Logo gespeichert').then(() => setLogoStand(Date.now())); }} />
          {e.logo && <button type="button" className="sekundaer" onClick={() => void fang(() => rechnungenApi.logoEntfernen(), 'Logo entfernt')}>Logo entfernen</button>}
        </div>
      </section>
      {meldung && <p role="status">{meldung}</p>}
    </div>
  );
}
