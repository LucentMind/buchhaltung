import { BankimportProfilEingabeSchema, STEUERSCHLUESSEL, feldFehler, formatEuro, parseBetrag, type BankimportProfilEingabe, type SteuerschluesselCode } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiFehler, api, apiUpload } from '../api/client';
import { useProjekte } from '../api/projekte';
import { RECHNUNGS_KEYS } from '../api/rechnungen';
import { BUCHUNGS_KEYS, useBankimportProfile, useKonten, useKontoauszugSalden, useVorlagen, type CsvErkennung, type UebernahmeErgebnis, type VorschauZeile } from '../api/hooks';
import { hinweisText, klaerungenMitKontoBuchen, vorbelegung, zuUebernahme, type ZeilenAuswahl } from '../komponenten/bankimportHelfer';
import { datumDe, zahl } from '../komponenten/anzeige';
import { Betrag } from '../komponenten/Betrag';
import { guvKontoMenge, vorlagenProjekt } from '../komponenten/projekte/projektHelfer';
import { ProjektOptionen, projektWert } from '../komponenten/projekte/ProjektWahl';
import { KlaerungsListe } from '../komponenten/KlaerungsListe';
import { Chip, StatusText } from '../komponenten/ui/Chip';
import { Dateizone } from '../komponenten/ui/Dateizone';
import { Feld, useFeldPruefung } from '../komponenten/ui/Feld';
import { betragFehler, datumFehler } from '../komponenten/ui/pruefHelfer';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';

const AKTIONS_FILTER: [ZeilenAuswahl['aktion'] | null, string][] = [[null, 'alle'], ['buchen', 'buchen'], ['klaerung', 'Klärung'], ['ueberspringen', 'überspringen']];

const finde = (e: CsvErkennung | null, ...namen: string[]): string | null => e?.kopfzeile.find((k) => namen.includes(k)) ?? null;

const leeresProfil = (e: CsvErkennung | null): BankimportProfilEingabe => ({
  name: '', finanzkonto: '1200', trennzeichen: e?.trennzeichen ?? ';', kodierung: e?.kodierung ?? 'utf-8', kopfzeilenUeberspringen: e?.kopfzeilenUeberspringen ?? 0,
  spalteDatum: finde(e, 'Buchungstag', 'Buchungsdatum', 'Datum') ?? '', spalteBetrag: finde(e, 'Betrag', 'Umsatz') ?? '', spalteText: finde(e, 'Buchungstext', 'Verwendungszweck') ?? '',
  spalteEmpfaenger: finde(e, 'Empfänger', 'Zahlungsempfänger', 'Begünstigter'), spalteSender: finde(e, 'Sender', 'Auftraggeber', 'Zahlungspflichtiger'),
  spalteZweck: e?.kopfzeile.includes('Buchungstext') ? finde(e, 'Verwendungszweck') : null,
  spalteSaldo: finde(e, 'Saldo', 'Kontostand'), datumsformat: 'TT.MM.JJJJ', dezimaltrenner: ',',
});

export function BankImport() {
  const { jahr } = useJahr();
  const { data: profile = [] } = useBankimportProfile();
  const { data: konten = [] } = useKonten(true);
  const { data: salden = [] } = useKontoauszugSalden(jahr);
  const { data: vorlagen = [] } = useVorlagen();
  const { data: projekte = [] } = useProjekte();
  const guvKonten = useMemo(() => guvKontoMenge(konten), [konten]);
  const projektDerZeile = (a: ZeilenAuswahl) => (a.projektId !== undefined ? a.projektId : vorlagenProjekt(vorlagen.find((v) => v.id === a.vorlageId), projekte));
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const [datei, setDatei] = useState<File | null>(null);
  const [erkannt, setErkannt] = useState<CsvErkennung | null>(null);
  const [profilId, setProfilId] = useState<string>('');
  const [neu, setNeu] = useState<BankimportProfilEingabe | null>(null);
  const [bearbeiteId, setBearbeiteId] = useState<number | null>(null);
  const [vorschau, setVorschau] = useState<VorschauZeile[] | null>(null);
  const [auswahl, setAuswahl] = useState<ZeilenAuswahl[]>([]);
  const [saldoSpeichern, setSaldoSpeichern] = useState(true);
  const [ergebnis, setErgebnis] = useState<UebernahmeErgebnis | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [manuell, setManuell] = useState({ konto: '1200', datum: `${jahr}-12-31`, saldo: '' });
  const [aktionsFilter, setAktionsFilter] = useState<ZeilenAuswahl['aktion'] | null>(null);
  const profilPruefung = useFeldPruefung(neu ? {
    ...feldFehler(BankimportProfilEingabeSchema, neu),
    ...(neu.name.trim() ? {} : { name: 'Profilname fehlt' }),
    ...(neu.spalteDatum ? {} : { spalteDatum: 'Spalte wählen' }),
    ...(neu.spalteBetrag ? {} : { spalteBetrag: 'Spalte wählen' }),
    ...(neu.spalteText ? {} : { spalteText: 'Spalte wählen' }),
  } : {});
  const saldoPruefung = useFeldPruefung({ datum: datumFehler(manuell.datum), saldo: betragFehler(manuell.saldo, { min: 'keine' }) });

  const melde = (e: unknown) => {
    if (e instanceof ApiFehler && (e.code === 'JAHR_GESPERRT' || e.code === 'DIALOG_OFFEN')) return;
    setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
  };
  const formular = () => {
    const f = new FormData();
    f.append('datei', datei!);
    return f;
  };

  const erkennen = async () => {
    if (!datei) return;
    setFehler(null);
    setVorschau(null);
    setErgebnis(null);
    try {
      const e = await apiUpload<CsvErkennung>('/bankimport/erkennen', formular());
      setErkannt(e);
      if (profile.length === 0) setNeu(leeresProfil(e));
    } catch (e) {
      melde(e);
    }
  };

  const profilSpeichern = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!neu || !profilPruefung.freigeben(ev.currentTarget)) return;
    setFehler(null);
    try {
      const p = bearbeiteId !== null
        ? await api<{ id: number }>(`/bankimport/profile/${bearbeiteId}`, { method: 'PUT', json: neu })
        : await api<{ id: number }>('/bankimport/profile', { method: 'POST', json: neu });
      await queryClient.invalidateQueries({ queryKey: ['bankimport-profile'] });
      setProfilId(String(p.id));
      setNeu(null);
      setBearbeiteId(null);
      setVorschau(null);
    } catch (e) {
      melde(e);
    }
  };

  const profilBearbeiten = () => {
    const p = profile.find((x) => String(x.id) === profilId);
    if (!p) return;
    const { id, ...eingabe } = p;
    profilPruefung.zuruecksetzen();
    setBearbeiteId(id);
    setNeu(eingabe);
  };

  const vorschauLaden = async () => {
    if (!datei || !profilId) return;
    setFehler(null);
    setErgebnis(null);
    setLaeuft(true);
    try {
      const v = await apiUpload<VorschauZeile[]>(`/bankimport/vorschau?profilId=${profilId}`, formular());
      setVorschau(v);
      setAuswahl(vorbelegung(v));
      setAktionsFilter(null);
    } catch (e) {
      melde(e);
    } finally {
      setLaeuft(false);
    }
  };

  const setzeAuswahl = (nr: number, patch: Partial<ZeilenAuswahl>) => setAuswahl((alt) => alt.map((a) => (a.nr === nr ? { ...a, ...patch } : a)));

  const uebernehmen = async () => {
    if (!vorschau) return;
    const offen = auswahl.filter((a) => a.aktion === 'buchen' && !a.gegenkonto);
    if (offen.length > 0) return setFehler(`Zeile ${offen[0]!.nr}: Gegenkonto wählen oder in die Klärung geben`);
    setFehler(null);
    setLaeuft(true);
    try {
      const e = await mitSperrpruefung(() => api<UebernahmeErgebnis>('/bankimport/uebernehmen', { method: 'POST', json: zuUebernahme(vorschau, auswahl, Number(profilId), saldoSpeichern, guvKonten) }));
      setErgebnis(e);
      setVorschau(null);
      await Promise.all([...BUCHUNGS_KEYS, ...RECHNUNGS_KEYS].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    } catch (e) {
      melde(e);
    } finally {
      setLaeuft(false);
    }
  };

  const saldoManuell = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!saldoPruefung.freigeben(ev.currentTarget)) return;
    setFehler(null);
    try {
      await api('/kontoauszug-saldo', { method: 'POST', json: { konto: manuell.konto, datum: manuell.datum, saldoCent: parseBetrag(manuell.saldo) } });
      setManuell((m) => ({ ...m, saldo: '' }));
      await queryClient.invalidateQueries({ queryKey: ['kontoauszug-saldo'] });
      await queryClient.invalidateQueries({ queryKey: ['pruefungen'] });
      await queryClient.invalidateQueries({ queryKey: ['abschluss'] });
    } catch (e) {
      melde(e);
    }
  };

  const spaltenwahl = (label: string, feld: 'spalteDatum' | 'spalteBetrag' | 'spalteText' | 'spalteEmpfaenger' | 'spalteSender' | 'spalteZweck' | 'spalteSaldo', optional = false) => (
    <Feld pruefung={profilPruefung} name={feld} label={label}>
      <select {...profilPruefung.eingabe(feld)} value={neu?.[feld] ?? ''} onChange={(e) => setNeu((n) => (n ? ({ ...n, [feld]: e.target.value === '' ? (optional ? null : '') : e.target.value } as BankimportProfilEingabe) : n))} required={!optional}>
        <option value="">{optional ? '– keine –' : '– wählen –'}</option>
        {(erkannt?.kopfzeile ?? []).map((k) => <option key={k} value={k}>{k}</option>)}
      </select>
    </Feld>
  );

  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Laufend" titel={`Bank-Import ${jahr}`} />
      <ol className="import-schritte" aria-label="Schritte">
        {['Datei', 'Profil', 'Vorschau und Klärung', 'Übernehmen'].map((name, i) => {
          const stand = ergebnis ? 4 : vorschau ? 3 : erkannt ? 2 : 1;
          const nr = i + 1;
          return (
            <li key={name} aria-current={nr === stand ? 'step' : undefined} className={nr < stand ? 'erledigt' : nr === stand ? 'aktiv' : undefined}>
              <span className="import-nr">{nr}</span>{name}
            </li>
          );
        })}
      </ol>
      <div className="zeile oben">
        <section className="karte breit">
          <Dateizone label="CSV-Datei der Bank" accept=".csv,text/csv" beschreibung="Trennzeichen und Kodierung werden erkannt" datei={datei} onDatei={(d) => { setDatei(d); setErkannt(null); setVorschau(null); setErgebnis(null); setFehler(null); }} />
          <div className="aktionen oben-abstand"><button type="button" disabled={!datei} onClick={erkennen}>Datei prüfen</button></div>
        </section>
        <section className="karte">
          <div className="karte-kopf"><h2>Stand</h2></div>
          <dl className="stand-liste">
            <dt>Profile</dt><dd>{profile.length === 0 ? 'noch keins' : profile.map((p) => p.name).join(', ')}</dd>
            <dt>Letzter Kontoauszugssaldo</dt>
            <dd>{salden.length === 0 ? 'keiner gespeichert' : (() => { const s = [...salden].sort((a, b) => b.datum.localeCompare(a.datum))[0]!; return `${s.konto} · ${datumDe(s.datum)} · ${zahl(s.saldoCent)} €`; })()}</dd>
          </dl>
        </section>
      </div>
      {erkannt && (
        <div className="karte">
          <p>Erkannt: Trennzeichen „{erkannt.trennzeichen === '\t' ? 'Tab' : erkannt.trennzeichen}“, Kodierung {erkannt.kodierung}, {erkannt.zeilenGesamt} Datenzeilen. Spalten: {erkannt.kopfzeile.join(' · ')}</p>
          <label>Profil
            <select value={profilId} onChange={(e) => { setProfilId(e.target.value); setVorschau(null); setAuswahl([]); setErgebnis(null); }}>
              <option value="">– wählen –</option>
              {profile.map((p) => <option key={p.id} value={p.id}>{p.name} (Konto {p.finanzkonto})</option>)}
            </select>
          </label>{' '}
          <button type="button" className="sekundaer" onClick={() => { profilPruefung.zuruecksetzen(); setBearbeiteId(null); setNeu(leeresProfil(erkannt)); }}>Neues Profil</button>{' '}
          <button type="button" className="sekundaer" disabled={!profilId} onClick={profilBearbeiten}>Profil bearbeiten</button>{' '}
          <button type="button" disabled={!profilId || laeuft} onClick={vorschauLaden}>Vorschau laden</button>
        </div>
      )}
      {neu && erkannt && (
        <form className="maske" noValidate onSubmit={profilSpeichern}>
          <Feld pruefung={profilPruefung} name="name" label="Profilname"><input {...profilPruefung.eingabe('name')} value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} required /></Feld>
          <label>Finanzkonto
            <select value={neu.finanzkonto} onChange={(e) => setNeu({ ...neu, finanzkonto: e.target.value })}>
              {konten.filter((k) => ['1000', '1200', '1360'].includes(k.nummer)).map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
            </select>
          </label>
          {spaltenwahl('Spalte Datum', 'spalteDatum')}
          {spaltenwahl('Spalte Betrag', 'spalteBetrag')}
          {spaltenwahl('Spalte Buchungstext', 'spalteText')}
          {spaltenwahl('Spalte Empfänger (optional)', 'spalteEmpfaenger', true)}
          {spaltenwahl('Spalte Sender/Auftraggeber (optional)', 'spalteSender', true)}
          {spaltenwahl('Spalte Verwendungszweck (optional)', 'spalteZweck', true)}
          {spaltenwahl('Spalte Saldo (optional)', 'spalteSaldo', true)}
          <label>Datumsformat
            <select value={neu.datumsformat} onChange={(e) => setNeu({ ...neu, datumsformat: e.target.value as BankimportProfilEingabe['datumsformat'] })}>
              <option value="TT.MM.JJJJ">TT.MM.JJJJ</option>
              <option value="JJJJ-MM-TT">JJJJ-MM-TT</option>
            </select>
          </label>
          <label>Dezimaltrenner
            <select value={neu.dezimaltrenner} onChange={(e) => setNeu({ ...neu, dezimaltrenner: e.target.value as ',' | '.' })}>
              <option value=",">Komma (1.234,56)</option>
              <option value=".">Punkt (1,234.56)</option>
            </select>
          </label>
          <div className="voll aktionen">
            <button type="submit">Profil speichern</button>
            <button type="button" className="sekundaer" onClick={() => { setNeu(null); setBearbeiteId(null); }}>Abbrechen</button>
          </div>
        </form>
      )}
      {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
      {vorschau && (
        <>
          <h3>Vorschau ({vorschau.length} Zeilen)</h3>
          <p>
            <button type="button" className="sekundaer" onClick={() => setAuswahl((alt) => klaerungenMitKontoBuchen(vorschau, alt))}>Zeilen mit Konto buchen</button>{' '}
            <label><input type="checkbox" checked={saldoSpeichern} onChange={(e) => setSaldoSpeichern(e.target.checked)} /> letzten Saldo als Kontoauszugssaldo speichern</label>
          </p>
          <div className="filterleiste" role="group" aria-label="Zeilen nach Aktion filtern">
            {AKTIONS_FILTER.map(([wert, name]) => (
              <button key={name} type="button" className="filter-chip" aria-pressed={aktionsFilter === wert} onClick={() => setAktionsFilter(wert)}>
                {name} · {wert === null ? auswahl.length : auswahl.filter((a) => a.aktion === wert).length}
              </button>
            ))}
          </div>
          <div className="karte ohne-rand-innen tabelle-rahmen">
          <table className="bankimport-vorschau">
            <thead><tr><th>#</th><th>Datum</th><th>Text</th><th className="zahl">Betrag</th><th className="zahl">Saldo</th><th>Aktion</th><th>Gegenkonto</th><th>Steuer</th>{projekte.length > 0 && <th>Projekt</th>}<th>Hinweis</th></tr></thead>
            <tbody>
              {vorschau.map((z) => {
                const a = auswahl.find((x) => x.nr === z.nr)!;
                if (aktionsFilter !== null && a.aktion !== aktionsFilter) return null;
                return (
                  <tr key={z.nr} className={z.duplikat || z.fehler || z.moeglichesDuplikat ? 'warnung' : ''}>
                    <td>{z.nr}</td><td>{z.datum ?? '–'}</td><td>{z.text}</td>
                    <td className="zahl">{z.betragCent !== null ? <Betrag cent={z.betragCent} /> : '–'}</td>
                    <td className="zahl">{z.saldoCent !== null ? formatEuro(z.saldoCent) : '–'}</td>
                    <td>
                      <select aria-label={`Aktion Zeile ${z.nr}`} value={a.aktion} disabled={z.fehler !== null} onChange={(e) => setzeAuswahl(z.nr, { aktion: e.target.value as ZeilenAuswahl['aktion'] })}>
                        <option value="buchen">buchen</option><option value="klaerung">Klärung</option><option value="ueberspringen">überspringen</option>
                      </select>
                    </td>
                    <td>
                      <select aria-label={`Gegenkonto Zeile ${z.nr}`} value={a.gegenkonto} onChange={(e) => setzeAuswahl(z.nr, { gegenkonto: e.target.value, vorlageId: null, projektId: undefined, ...(a.aktion === 'klaerung' && e.target.value ? { aktion: 'buchen' as const } : {}) })}>
                        <option value="">– wählen –</option>
                        {konten.filter((k) => k.typ !== 'steuer').map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select aria-label={`Steuer Zeile ${z.nr}`} value={a.steuerschluessel} onChange={(e) => setzeAuswahl(z.nr, { steuerschluessel: e.target.value as SteuerschluesselCode })}>
                        {STEUERSCHLUESSEL.filter((s) => !s.nurRechnung).map((s) => <option key={s.code} value={s.code} title={s.bezeichnung}>{s.code}</option>)}
                      </select>
                    </td>
                    {projekte.length > 0 && (
                      <td>
                        <select aria-label={`Projekt Zeile ${z.nr}`} value={projektDerZeile(a) ?? ''} disabled={!guvKonten.has(a.gegenkonto)} onChange={(e) => setzeAuswahl(z.nr, { projektId: projektWert(e.target.value) })}>
                          <ProjektOptionen projekte={projekte} aktuell={projektDerZeile(a)} />
                        </select>
                      </td>
                    )}
                    <td>
                      {hinweisText(z)}
                      {z.vorschlag?.rechnung && (
                        <span title={z.vorschlag.rechnung.gruende.join(', ')}>
                          {' '}<Chip ton={z.vorschlag.rechnung.stufe === 'sicher' ? 'ok' : 'warnung'}>{z.vorschlag.rechnung.stufe === 'sicher' ? 'sicher' : 'wahrscheinlich'}</Chip>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <div className="aktionen"><button type="button" disabled={laeuft} onClick={uebernehmen}>Übernehmen</button></div>
        </>
      )}
      {ergebnis && (
        <p className="meldung">
          <StatusText ton="ok">Übernommen: {ergebnis.gebucht} gebucht, {ergebnis.klaerung} in der Klärungsliste, {ergebnis.uebersprungen} übersprungen{ergebnis.saldoGespeichert ? ', Kontoauszugssaldo gespeichert' : ''}.</StatusText>
          {ergebnis.belegeSicher > 0 && <> <Link to="/belegeingang">{ergebnis.belegeSicher === 1 ? '1 Beleg im Eingang passt jetzt sicher' : `${ergebnis.belegeSicher} Belege im Eingang passen jetzt sicher`}</Link></>}
        </p>
      )}
      <KlaerungsListe />
      <details className="karte aufklapp-karte">
        <summary>Kontoauszugssaldo von Hand erfassen</summary>
        <form className="maske einspaltig" noValidate onSubmit={saldoManuell}>
          <label>Konto
            <select value={manuell.konto} onChange={(e) => setManuell({ ...manuell, konto: e.target.value })}>
              {konten.filter((k) => ['1000', '1200'].includes(k.nummer)).map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
            </select>
          </label>
          <Feld pruefung={saldoPruefung} name="datum" label="Datum"><input {...saldoPruefung.eingabe('datum')} type="date" value={manuell.datum} onChange={(e) => setManuell({ ...manuell, datum: e.target.value })} required /></Feld>
          <Feld pruefung={saldoPruefung} name="saldo" label="Saldo laut Bank"><input {...saldoPruefung.eingabe('saldo')} value={manuell.saldo} inputMode="decimal" onChange={(e) => setManuell({ ...manuell, saldo: e.target.value })} required /></Feld>
          <div className="aktionen"><button type="submit">Saldo speichern</button></div>
        </form>
        {salden.length > 0 && (
          <table className="liste">
            <tbody>{salden.map((s) => <tr key={s.id}><td className="mono">{s.konto}</td><td>{datumDe(s.datum)}</td><td className="zahl">{zahl(s.saldoCent)}</td></tr>)}</tbody>
          </table>
        )}
      </details>
    </section>
  );
}
