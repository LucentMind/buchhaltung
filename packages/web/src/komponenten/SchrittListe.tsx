import { SCHRITT_NAMEN, parseBetrag, type RueckstellungEingabe } from '@buchhaltung/shared';
import { useEffect, useState, type MouseEvent } from 'react';
import type { SchrittInfo, SchrittName, SteuerHerleitung } from '../api/hooks';
import { datumDe } from './anzeige';
import { BuchungsVorschau } from './BuchungsVorschau';
import { Chip, StatusText } from './ui/Chip';
import { Feld, useFeldPruefung } from './ui/Feld';
import { betragFehler } from './ui/pruefHelfer';

const STATUS_CHIP: Record<SchrittInfo['status'], { text: string; ton: 'ok' | 'neutral' | 'warnung' }> = {
  aktuell: { text: 'erledigt', ton: 'ok' },
  offen: { text: 'offen', ton: 'neutral' },
  veraltet: { text: 'veraltet', ton: 'warnung' },
  entfaellt: { text: 'entfällt', ton: 'neutral' },
};
const NR: Record<SchrittName, number> = { afa: 2, ust: 3, rueckstellung: 4, ergebnis: 5, verwendung: 6 };

interface Props {
  schritte: SchrittInfo[];
  steuern: SteuerHerleitung;
  laeuft: boolean;
  onAusfuehren: (schritt: SchrittName) => void;
  onRueckstellung: (werte: RueckstellungEingabe) => void;
  /** Verwirft überschriebene Jahressteuern; der Knopf erscheint nur, wenn welche gemerkt sind. */
  onRueckstellungZuruecksetzen?: () => void;
  kontoNamen?: Map<string, string>;
  /** Dieser Schritt ist aufgeklappt und hat den Primärknopf; ohne Angabe sind alle offenen und veralteten aufgeklappt. */
  naechster?: SchrittName | null;
}

const euro = (cent: number) => (cent / 100).toFixed(2).replace('.', ',');

export function SchrittListe({ schritte, steuern, laeuft, onAusfuehren, onRueckstellung, onRueckstellungZuruecksetzen, kontoNamen, naechster }: Props) {
  // Vorbelegung: gemerkte (überschriebene) Jahressteuern, sonst die berechneten.
  const basis = steuern.ueberschrieben ?? { kstCent: steuern.steuern.kst.steuerCent, solzCent: steuern.steuern.kst.solzCent, gewstCent: steuern.steuern.gewst.steuerCent };
  const [r, setR] = useState({ kst: euro(basis.kstCent), solz: euro(basis.solzCent), gewst: euro(basis.gewstCent) });
  const [fehler, setFehler] = useState<string | null>(null);
  const standardOffen = (s: SchrittInfo) => (naechster === undefined ? s.status === 'offen' || s.status === 'veraltet' : s.schritt === naechster || s.status === 'veraltet');
  const [offen, setOffen] = useState<Set<SchrittName>>(() => new Set(schritte.filter(standardOffen).map((s) => s.schritt)));
  useEffect(() => {
    if (naechster) setOffen((alt) => (alt.has(naechster) ? alt : new Set(alt).add(naechster)));
  }, [naechster]);
  useEffect(() => {
    setR({ kst: euro(basis.kstCent), solz: euro(basis.solzCent), gewst: euro(basis.gewstCent) });
  }, [basis.kstCent, basis.solzCent, basis.gewstCent]);

  const p = useFeldPruefung({
    kst: betragFehler(r.kst, { pflicht: false, min: 'null' }),
    solz: betragFehler(r.solz, { pflicht: false, min: 'null' }),
    gewst: betragFehler(r.gewst, { pflicht: false, min: 'null' }),
  });

  const ueberschreiben = (ev: MouseEvent<HTMLButtonElement>) => {
    setFehler(null);
    if (!p.freigeben(ev.currentTarget.closest('.rueckstellung')!)) return;
    try {
      onRueckstellung({ kstCent: parseBetrag(r.kst || '0'), solzCent: parseBetrag(r.solz || '0'), gewstCent: parseBetrag(r.gewst || '0') });
    } catch (e) {
      setFehler((e as Error).message);
    }
  };
  const umschalten = (s: SchrittName) => setOffen((alt) => {
    const neu = new Set(alt);
    if (neu.has(s)) neu.delete(s);
    else neu.add(s);
    return neu;
  });

  return (
    <ol className="schritt-karten">
      {schritte.map((s) => {
        const name = SCHRITT_NAMEN[s.schritt];
        const chip = STATUS_CHIP[s.status];
        const istNaechster = naechster === s.schritt;
        const aufgeklappt = offen.has(s.schritt);
        return (
          <li key={s.schritt} id={`schritt-${s.schritt}`} className={`karte schritt-karte status-${s.status}${istNaechster ? ' naechster' : ''}`}>
            <div className="schritt-kopf">
              <Chip ton={chip.ton}>{chip.text}</Chip>
              <h3>{NR[s.schritt]} · {name}</h3>
              {s.soll.length > 0 && <button type="button" className="text" aria-expanded={aufgeklappt} onClick={() => umschalten(s.schritt)}>{aufgeklappt ? 'Vorschau ausblenden' : 'Vorschau'}</button>}
              {/* Bis zum Standjahr gilt eine gebuchte Rückstellung; der Server lehnt neu erzeugen dann ab. */}
              {s.status !== 'entfaellt' && !(s.schritt === 'rueckstellung' && !steuern.gueltig) && (
                <button type="button" className={istNaechster || (naechster === undefined && s.status === 'offen') ? '' : 'sekundaer'} disabled={laeuft} onClick={() => onAusfuehren(s.schritt)}>
                  {name} {s.status === 'offen' ? 'erzeugen' : 'erneut erzeugen'}
                </button>
              )}
            </div>
            {s.hinweis && <p className="hinweis">{s.hinweis}</p>}
            {aufgeklappt && s.soll.map((b, i) => (
              <div key={i} className="schritt-buchung">
                <div className="leise">{datumDe(b.datum)} · <span>{b.text}</span></div>
                <BuchungsVorschau zeilen={b.zeilen} kontoNamen={kontoNamen} />
              </div>
            ))}
            {s.buchungen.length > 0 && <p className="leise">Gebucht: {s.buchungen.map((b) => `${b.belegnummer} (${datumDe(b.datum)})`).join(', ')}</p>}
            {s.schritt === 'rueckstellung' && steuern.gueltig && (
              <div className="rueckstellung">
                <div className="rueckstellung-felder">
                  <Feld pruefung={p} name="kst" label="KSt"><input {...p.eingabe('kst')} value={r.kst} inputMode="decimal" onChange={(e) => setR({ ...r, kst: e.target.value })} /></Feld>
                  <Feld pruefung={p} name="solz" label="SolZ"><input {...p.eingabe('solz')} value={r.solz} inputMode="decimal" onChange={(e) => setR({ ...r, solz: e.target.value })} /></Feld>
                  <Feld pruefung={p} name="gewst" label="GewSt"><input {...p.eingabe('gewst')} value={r.gewst} inputMode="decimal" onChange={(e) => setR({ ...r, gewst: e.target.value })} /></Feld>
                </div>
                <span className="leise">Jahressteuern; gebuchte Vorauszahlungen werden abgezogen.</span>
                <button type="button" className="sekundaer" disabled={laeuft} onClick={ueberschreiben}>Beträge überschreiben</button>
                {steuern.ueberschrieben && onRueckstellungZuruecksetzen && (
                  <button type="button" className="text" disabled={laeuft} onClick={onRueckstellungZuruecksetzen}>Berechnete Werte verwenden</button>
                )}
                {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
