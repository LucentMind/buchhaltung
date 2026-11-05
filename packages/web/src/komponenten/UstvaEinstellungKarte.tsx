import { USTVA_ART_NAMEN, USTVA_ZEITRAUM_ARTEN, formatEuro, parseBetrag, type UstvaEinstellung, type UstvaJahresuebersicht, type UstvaZeitraumArt } from '@buchhaltung/shared';
import { useState, type FormEvent } from 'react';
import { StatusText } from './ui/Chip';
import { Feld, useFeldPruefung } from './ui/Feld';
import { betragFehler } from './ui/pruefHelfer';

const alsText = (cent: number | null) => (cent === null ? '' : (cent / 100).toFixed(2).replace('.', ','));

export function UstvaEinstellungKarte({ uebersicht, onSpeichern }: { uebersicht: UstvaJahresuebersicht; onSpeichern: (e: UstvaEinstellung) => Promise<void> }) {
  const start = uebersicht.einstellung ?? uebersicht.vorgabe;
  const [zeitraum, setZeitraum] = useState<UstvaZeitraumArt>(start.zeitraum);
  const [dauerfrist, setDauerfrist] = useState(start.dauerfrist);
  const [svz, setSvz] = useState(alsText(start.svzCent));
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  // Nach einer Übermittlung bleiben Zeitraum und Dauerfrist fest (der Server lehnt Änderungen ab).
  const gesperrt = uebersicht.zeitraeume.some((z) => z.version !== null);
  const mitSvz = zeitraum === 'monat' && dauerfrist;
  const p = useFeldPruefung({ svz: mitSvz ? betragFehler(svz, { pflicht: false, min: 'null' }) : undefined });

  const speichern = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    setFehler(null);
    if (!p.freigeben(ev.currentTarget)) return;
    const svzCent = mitSvz && svz.trim() ? parseBetrag(svz) : null;
    setLaeuft(true);
    try {
      await onSpeichern({ zeitraum, dauerfrist: zeitraum === 'keine' ? false : dauerfrist, svzCent });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <form className="karte maske ustva-einstellung" aria-label={`Einstellung Voranmeldung ${uebersicht.jahr}`} noValidate onSubmit={speichern}>
      <h2>Einstellung {uebersicht.jahr}</h2>
      {!uebersicht.einstellung && <p className="leise">Noch nicht eingerichtet; vorbelegt aus dem Vorjahr oder dem Vorschlag. Bitte prüfen und speichern.</p>}
      <div className="maske-felder">
        <label className="sp-2">Voranmeldungszeitraum
          <select value={zeitraum} disabled={gesperrt} onChange={(e) => setZeitraum(e.target.value as UstvaZeitraumArt)}>
            {USTVA_ZEITRAUM_ARTEN.map((a) => <option key={a} value={a}>{USTVA_ART_NAMEN[a]}</option>)}
          </select>
        </label>
        <label className="sp-2 schalter ustva-dauerfrist">
          <input type="checkbox" checked={dauerfrist && zeitraum !== 'keine'} disabled={gesperrt || zeitraum === 'keine'} onChange={(e) => setDauerfrist(e.target.checked)} /> Dauerfristverlängerung
        </label>
        {mitSvz && (
          <Feld pruefung={p} name="svz" label="Sondervorauszahlung (festgesetzt)" className="sp-2">
            <input {...p.eingabe('svz')} value={svz} inputMode="decimal" onChange={(e) => setSvz(e.target.value)} />
          </Feld>
        )}
      </div>
      {mitSvz && uebersicht.svzVorschlagCent !== null && (
        <p className="leise klein">
          Vorschlag 1/11 der Vorjahres-Vorauszahlungen: {formatEuro(uebersicht.svzVorschlagCent)}{' '}
          <button type="button" className="sekundaer" onClick={() => setSvz(alsText(uebersicht.svzVorschlagCent))}>Vorschlag übernehmen</button>
        </p>
      )}
      <p className="leise klein">Vorschlag nach der Vorjahressteuer: {USTVA_ART_NAMEN[uebersicht.vorschlag.art]}. {uebersicht.vorschlag.begruendung}</p>
      {uebersicht.warnungen.map((w, i) => <p key={`${i}-${w}`}><StatusText ton="warnung">{w}</StatusText></p>)}
      {gesperrt && <p className="leise klein">Zeitraum und Dauerfristverlängerung sind fest, weil Voranmeldungen als übermittelt markiert sind.</p>}
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      <div className="aktionen"><button type="submit" disabled={laeuft}>Speichern</button></div>
    </form>
  );
}
