import { SAMMELKONTO_ERGEBNIS, STEUERSCHLUESSEL, erzeugeZeilen, istSelbstberechnend, steuerschluesselNachCode, parseBetrag, type Buchung, type BuchungEingabe, type Konto, type Projekt, type SteuerschluesselCode, type Vorlage } from '@buchhaltung/shared';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { BuchungsVorschau } from './BuchungsVorschau';
import { istEinfach, type BuchungVorbelegung } from './buchungHelfer';
import { guvKontoMenge } from './projekte/projektHelfer';
import { ProjektOptionen, projektWert } from './projekte/ProjektWahl';
import { Feld, useFeldPruefung } from './ui/Feld';
import { betragFehler, datumFehler, laengeFehler } from './ui/pruefHelfer';
import { ZeilenEditor, entwurfZuZeilen, leereZeile, zeilenFehler, zeilenZuEntwurf, type ZeileEntwurf } from './ZeilenEditor';

interface Props {
  konten: Konto[];
  jahr: number;
  /** Zu bearbeitende Buchung; ohne Angabe wird neu erfasst. */
  vorlage?: Buchung;
  /** Buchungsvorlagen aus den Einstellungen (Spec 5.2). */
  vorlagen?: Vorlage[];
  /** Startwerte einer neuen Buchung, z. B. aus `?neu=1&…`; beim Bearbeiten ohne Wirkung. */
  vorbelegung?: BuchungVorbelegung | null;
  /** Projekte für die Auswahl „Projekt“; ohne Projekte entfällt das Feld und die Eingabe enthält kein projektId. */
  projekte?: Projekt[];
  onSpeichern: (eingabe: BuchungEingabe) => Promise<Buchung | void>;
  /** Hängt einen Beleg an eine soeben gebuchte Buchung an (nur bei neuer Buchung). */
  onBelegAnhaengen?: (buchungId: number, datei: File) => Promise<void>;
  onAbbrechen?: () => void;
  /** Meldung links in der Fußleiste, z. B. der Verweis auf die zuletzt gebuchte Buchung. */
  hinweis?: ReactNode;
  /** Sperrt den Knopf zum Buchen (etwa nachdem die Buchung schon angelegt wurde). */
  gesperrt?: boolean;
}

const FINANZKONTEN = ['1000', '1200', '1360'];

function ausVorlage(v: Buchung | undefined, jahr: number) {
  if (!v) {
    return { datum: `${jahr}-01-01`, belegnummer: '', text: '', betrag: '', richtung: 'ausgabe' as const, finanzkonto: '1200', gegenkonto: '', steuerschluessel: 'KEIN' as SteuerschluesselCode, notiz: '', vorlageId: null as number | null, projektId: null as number | null };
  }
  const finanz = v.zeilen.find((z) => FINANZKONTEN.includes(z.konto));
  const sach = v.zeilen.find((z) => !z.erzeugtDurchSteuer && z !== finanz);
  return {
    datum: v.datum,
    belegnummer: v.belegnummer,
    text: v.text,
    betrag: finanz ? (finanz.betragCent / 100).toFixed(2).replace('.', ',') : '',
    richtung: finanz?.seite === 'haben' ? ('ausgabe' as const) : ('einnahme' as const),
    finanzkonto: finanz?.konto ?? '1200',
    gegenkonto: sach?.konto ?? '',
    steuerschluessel: (sach?.steuerschluessel ?? 'KEIN') as SteuerschluesselCode,
    notiz: v.notiz ?? '',
    vorlageId: null as number | null,
    projektId: v.projektId ?? null,
  };
}

export function BuchungsMaske({ konten, jahr, vorlage, vorlagen = [], vorbelegung, projekte = [], onSpeichern, onBelegAnhaengen, onAbbrechen, hinweis, gesperrt = false }: Props) {
  const [f, setF] = useState(() => ({ ...ausVorlage(vorlage, jahr), ...(vorlage ? {} : (vorbelegung ?? {})) }));
  const [manuell, setManuell] = useState(() => (vorlage ? !istEinfach(vorlage) : false));
  const [zeilen, setZeilen] = useState<ZeileEntwurf[]>(() => (vorlage ? zeilenZuEntwurf(vorlage.zeilen) : [leereZeile('soll'), leereZeile('haben')]));
  const [gewaehlteVorlage, setGewaehlteVorlage] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [beleg, setBeleg] = useState<File | null>(null);
  const [dateiKey, setDateiKey] = useState(0);
  const setze = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((alt) => ({ ...alt, [k]: v }));
  const guvKonten = useMemo(() => guvKontoMenge(konten), [konten]);
  const mitProjekt = manuell ? zeilen.some((z) => guvKonten.has(z.konto)) : guvKonten.has(f.gegenkonto);
  const p = useFeldPruefung({
    datum: datumFehler(f.datum),
    belegnummer: laengeFehler(f.belegnummer, 30),
    text: f.text.trim() ? undefined : 'Buchungstext fehlt',
    notiz: laengeFehler(f.notiz, 1000),
    ...(manuell ? zeilenFehler(zeilen) : { betrag: betragFehler(f.betrag), gegenkonto: f.gegenkonto ? undefined : 'Gegenkonto wählen' }),
  });

  const vorschau = useMemo(() => {
    if (manuell || !f.betrag || !f.gegenkonto || !f.finanzkonto) return null;
    try {
      const bruttoCent = parseBetrag(f.betrag);
      if (bruttoCent <= 0) return null;
      return erzeugeZeilen({ richtung: f.richtung, bruttoCent, finanzkonto: f.finanzkonto, gegenkonto: f.gegenkonto, steuerschluessel: f.steuerschluessel });
    } catch {
      return null;
    }
  }, [manuell, f.betrag, f.gegenkonto, f.finanzkonto, f.richtung, f.steuerschluessel]);

  const vorlageWaehlen = (id: string) => {
    setGewaehlteVorlage(id);
    const v = vorlagen.find((x) => String(x.id) === id);
    if (!v) return setze('vorlageId', null);
    setF((alt) => ({ ...alt, text: v.textMuster || v.name, richtung: v.richtung, finanzkonto: v.finanzkonto, gegenkonto: v.gegenkonto, steuerschluessel: v.steuerschluessel, vorlageId: v.id, projektId: projekte.find((x) => x.id === v.projektId)?.status === 'aktiv' ? v.projektId : null }));
    setManuell(false);
  };

  const absenden = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFehler(null);
    if (!p.freigeben(e.currentTarget)) return;
    const kopf = {
      datum: f.datum,
      text: f.text.trim(),
      // Beim Bearbeiten nur eine geänderte Belegnummer senden, damit der Server automatische Nummern neu ableiten kann.
      ...((vorlage ? f.belegnummer.trim() !== vorlage.belegnummer : f.belegnummer.trim() !== '') ? { belegnummer: f.belegnummer.trim() } : {}),
      ...(f.notiz.trim() ? { notiz: f.notiz.trim() } : {}),
      // Ohne Erfolgskonto gibt es kein Projekt; null überschreibt auch die Vorgabe der Vorlage.
      ...(projekte.length > 0 ? { projektId: mitProjekt ? f.projektId : null } : {}),
    };
    let eingabe: BuchungEingabe;
    if (manuell) {
      const { zeilen: z, fehler: zf } = entwurfZuZeilen(zeilen);
      if (zf) return setFehler(zf);
      eingabe = { art: 'manuell', ...kopf, zeilen: z };
    } else {
      eingabe = {
        art: 'einfach', ...kopf, richtung: f.richtung, bruttoCent: parseBetrag(f.betrag), finanzkonto: f.finanzkonto, gegenkonto: f.gegenkonto, steuerschluessel: f.steuerschluessel,
        vorlageId: f.vorlageId,
      };
    }
    setLaeuft(true);
    try {
      const ergebnis = await onSpeichern(eingabe);
      if (!vorlage && beleg && onBelegAnhaengen && ergebnis && 'id' in ergebnis) {
        try {
          await onBelegAnhaengen(ergebnis.id, beleg);
        } catch (err) {
          setFehler(`Gebucht, aber der Beleg konnte nicht angehängt werden: ${err instanceof Error ? err.message : 'Fehler'}`);
        }
      }
      if (!vorlage) {
        setBeleg(null);
        setDateiKey((k) => k + 1);
        setF((alt) => ({ ...alt, belegnummer: '', text: '', betrag: '', notiz: '', vorlageId: null, projektId: null }));
        setZeilen([leereZeile('soll'), leereZeile('haben')]);
        setGewaehlteVorlage('');
      }
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    } finally {
      setLaeuft(false);
    }
  };

  const finanzkonten = konten.filter((k) => k.typ === 'aktiv' && FINANZKONTEN.includes(k.nummer));
  const kontoNamen = useMemo(() => new Map(konten.map((k) => [k.nummer, k.name])), [konten]);
  const mitVorlagen = !vorlage && vorlagen.length > 0;

  return (
    <form className="maske buchungsmaske" noValidate onSubmit={absenden} aria-label={vorlage ? `Buchung ${vorlage.belegnummer} bearbeiten` : 'Neue Buchung'}>
      <div className="maske-felder">
        <div className="voll umschalter" role="radiogroup" aria-label="Erfassungsart">
          <button type="button" role="radio" aria-checked={!manuell} onClick={() => setManuell(false)}>Einfach</button>
          <button type="button" role="radio" aria-checked={manuell} onClick={() => setManuell(true)}>Mehrzeilig</button>
        </div>
        {/* Vorlagen gibt es nur beim Erfassen; beim Bearbeiten teilen sich Datum und Belegnummer die Zeile. */}
        {mitVorlagen && (
          <label className="sp-2">Vorlage
            <select value={gewaehlteVorlage} onChange={(e) => vorlageWaehlen(e.target.value)}>
              <option value="">– keine –</option>
              {vorlagen.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
        )}
        <Feld pruefung={p} name="datum" label="Datum" className={mitVorlagen ? 'sp-2' : 'sp-3'}><input {...p.eingabe('datum')} type="date" value={f.datum} onChange={(e) => setze('datum', e.target.value)} required /></Feld>
        <Feld pruefung={p} name="belegnummer" label="Belegnummer" className={mitVorlagen ? 'sp-2' : 'sp-3'}><input {...p.eingabe('belegnummer')} value={f.belegnummer} placeholder="automatisch" onChange={(e) => setze('belegnummer', e.target.value)} /></Feld>
        <Feld pruefung={p} name="text" label="Text" className="voll"><input {...p.eingabe('text')} value={f.text} onChange={(e) => setze('text', e.target.value)} required maxLength={200} /></Feld>
        {manuell ? (
          <ZeilenEditor konten={konten} zeilen={zeilen} onChange={setZeilen} pruefung={p} />
        ) : (
          <>
            <label className="sp-2">Richtung
              <select value={f.richtung} onChange={(e) => setze('richtung', e.target.value as 'ausgabe' | 'einnahme')}>
                <option value="ausgabe">Ausgabe</option>
                <option value="einnahme">Einnahme</option>
              </select>
            </label>
            <Feld pruefung={p} name="betrag" label={istSelbstberechnend(steuerschluesselNachCode(f.steuerschluessel)) ? 'Betrag netto' : 'Betrag brutto'} className="sp-2"><input {...p.eingabe('betrag')} value={f.betrag} onChange={(e) => setze('betrag', e.target.value)} placeholder="z. B. 119,00" inputMode="decimal" required /></Feld>
            <label className="sp-2">Steuerschlüssel
              <select value={f.steuerschluessel} onChange={(e) => setze('steuerschluessel', e.target.value as SteuerschluesselCode)}>
                {STEUERSCHLUESSEL.filter((s) => !s.nurRechnung).map((s) => <option key={s.code} value={s.code}>{s.bezeichnung}</option>)}
              </select>
            </label>
            <label className="sp-2">Finanzkonto
              <select value={f.finanzkonto} onChange={(e) => setze('finanzkonto', e.target.value)}>
                {finanzkonten.map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
              </select>
            </label>
            <Feld pruefung={p} name="gegenkonto" label="Gegenkonto" className="sp-4">
              <select {...p.eingabe('gegenkonto')} value={f.gegenkonto} onChange={(e) => setze('gegenkonto', e.target.value)} required>
                <option value="">– wählen –</option>
                {/* Steuerkonten bucht die App selbst; nur ein vorbelegtes (z. B. 1780 bei „Zahlung buchen“) bleibt wählbar. */}
                {/* 9990 bucht nur der Abschluss; 0867 ist inaktiv und fehlt in der Liste aktiver Konten. */}
                {konten.filter((k) => k.nummer !== SAMMELKONTO_ERGEBNIS && (k.typ !== 'steuer' || (!vorlage && k.nummer === vorbelegung?.gegenkonto))).map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
              </select>
            </Feld>
            <div className="voll split-vorschau" data-testid="split-vorschau">
              {vorschau ? <BuchungsVorschau zeilen={vorschau} kontoNamen={kontoNamen} /> : <span>Vorschau erscheint, sobald Betrag und Gegenkonto gesetzt sind.</span>}
            </div>
          </>
        )}
        {!vorlage && onBelegAnhaengen && (
          <label className="voll">Beleg (PDF, PNG, JPG)<input key={dateiKey} type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setBeleg(e.target.files?.[0] ?? null)} /></label>
        )}
        {projekte.length > 0 && (
          <label className="sp-3">Projekt
            <select value={mitProjekt ? (f.projektId ?? '') : ''} disabled={!mitProjekt} title={mitProjekt ? undefined : 'Nur für Buchungen mit Ertrags- oder Aufwandskonto'} onChange={(e) => setze('projektId', projektWert(e.target.value))}>
              <ProjektOptionen projekte={projekte} aktuell={vorlage?.projektId ?? null} />
            </select>
          </label>
        )}
        <Feld pruefung={p} name="notiz" label="Notiz" className="voll"><textarea {...p.eingabe('notiz')} rows={2} value={f.notiz} onChange={(e) => setze('notiz', e.target.value)} /></Feld>
      </div>
      <div className="maske-fuss">
        <div className="maske-meldung" aria-live="polite">{fehler ? <p className="fehler">{fehler}</p> : hinweis}</div>
        {onAbbrechen && <button type="button" className="sekundaer" onClick={onAbbrechen}>Abbrechen</button>}
        <button type="submit" disabled={laeuft || gesperrt}>{vorlage ? 'Änderung speichern' : 'Buchen'}</button>
      </div>
    </form>
  );
}
