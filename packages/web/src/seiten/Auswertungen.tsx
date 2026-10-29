import { formatEuro } from '@buchhaltung/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAnlagenspiegel, useBilanz, useGeschaeftsjahre, useGuv, useUst } from '../api/hooks';
import { datumDe, zahl } from '../komponenten/anzeige';
import { bilanzAnteile, guvMitVorzeichen, guvSchritte } from '../komponenten/auswertungHelfer';
import { Anteilsbalken } from '../komponenten/diagramme/Anteilsbalken';
import { Wasserfall } from '../komponenten/diagramme/Wasserfall';
import { ExportKnoepfe } from '../komponenten/ExportKnoepfe';
import { GliederungTabelle } from '../komponenten/GliederungTabelle';
import { StatusText } from '../komponenten/ui/Chip';
import { Reiter } from '../komponenten/ui/Reiter';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

type ReiterWert = 'bilanz' | 'guv' | 'ust' | 'anlagenspiegel';
const REITER: { wert: ReiterWert; name: string }[] = [{ wert: 'bilanz', name: 'Bilanz' }, { wert: 'guv', name: 'GuV' }, { wert: 'ust', name: 'Umsatzsteuer' }, { wert: 'anlagenspiegel', name: 'Anlagenspiegel' }];
const istReiter = (w: string | null): w is ReiterWert => REITER.some((r) => r.wert === w);

function Ladefehler({ fehler }: { fehler: Error }) {
  return <p><StatusText ton="fehler">Auswertung konnte nicht geladen werden: {fehler.message}</StatusText></p>;
}

export function Auswertungen() {
  const { jahr } = useJahr();
  const [params, setParams] = useSearchParams();
  const reiterParam = params.get('reiter');
  const reiter: ReiterWert = istReiter(reiterParam) ? reiterParam : 'bilanz';
  const [vorjahr, setVorjahr] = useState(true);
  const [nullAusblenden, setNullAusblenden] = useState(true);
  const { data: jahre = [] } = useGeschaeftsjahre();
  const vorjahrDa = jahre.some((j) => j.jahr === jahr - 1);
  const mitVorjahr = vorjahr && vorjahrDa;

  return (
    <section>
      <Seitenkopf bereich="Bücher" titel={`Auswertungen ${jahr}`}>
        {reiter !== 'ust' && <ExportKnoepfe art={reiter} jahr={jahr} />}
      </Seitenkopf>
      <Reiter label="Auswertung" reiter={REITER} aktiv={reiter} onWahl={(w) => setParams({ reiter: w }, { replace: true })}>
        {(reiter === 'bilanz' || reiter === 'guv') && (
          <>
            {vorjahrDa && <label><input type="checkbox" checked={vorjahr} onChange={(e) => setVorjahr(e.target.checked)} /> Vorjahr</label>}
            <label><input type="checkbox" checked={nullAusblenden} onChange={(e) => setNullAusblenden(e.target.checked)} /> leere Posten ausblenden</label>
          </>
        )}
      </Reiter>
      {reiter === 'bilanz' && <BilanzAnsicht jahr={jahr} vorjahr={mitVorjahr} nullAusblenden={nullAusblenden} />}
      {reiter === 'guv' && <GuvAnsicht jahr={jahr} vorjahr={mitVorjahr} nullAusblenden={nullAusblenden} />}
      {reiter === 'ust' && <UstAnsicht jahr={jahr} />}
      {reiter === 'anlagenspiegel' && <AnlagenspiegelAnsicht jahr={jahr} />}
    </section>
  );
}

export function BilanzAnsicht({ jahr, vorjahr = false, nullAusblenden = false }: { jahr: number; vorjahr?: boolean; nullAusblenden?: boolean }) {
  const { data: b, isLoading, error } = useBilanz(jahr);
  const { data: vj } = useBilanz(jahr - 1, vorjahr);
  if (error) return <Ladefehler fehler={error} />;
  if (isLoading || !b) return <p>Lade …</p>;
  const anteile = bilanzAnteile(b);
  const anteilText = anteile.map((z) => `${z.name} ${z.teile.map((t) => `${t.name} ${zahl(t.cent)}`).join(', ')}`).join('; ');
  const vjDaten = vorjahr && vj;
  return (
    <div className="seite-stapel">
      <section className="karte">
        <div className="karte-kopf">
          <h2>Bilanz zum {datumDe(b.stichtag)}</h2>
          <span className="leise">verkürzt, § 266 HGB · Bilanzsumme {formatEuro(b.summeAktivaCent)}</span>
          {b.differenzCent === 0 ? <StatusText ton="ok">Aktiva = Passiva</StatusText> : <StatusText ton="fehler">Differenz {formatEuro(b.differenzCent)}</StatusText>}
        </div>
        <Anteilsbalken zeilen={anteile} label={`Zusammensetzung der Bilanz: ${anteilText}`} />
      </section>
      <div className="zeile oben">
        <section className="karte ohne-rand-innen tabelle-rahmen gliederung-karte">
          <GliederungTabelle titel="Aktiva" jahr={jahr} posten={b.aktiva} vorzeichen={1} summeLabel="Summe Aktiva" summeCent={b.summeAktivaCent} nullAusblenden={nullAusblenden} vorjahr={vjDaten ? { jahr: jahr - 1, posten: vjDaten.aktiva, summeCent: vjDaten.summeAktivaCent } : undefined} />
        </section>
        <section className="karte ohne-rand-innen tabelle-rahmen gliederung-karte">
          <GliederungTabelle titel="Passiva" jahr={jahr} posten={b.passiva} vorzeichen={-1} summeLabel="Summe Passiva" summeCent={b.summePassivaCent} nullAusblenden={nullAusblenden} vorjahr={vjDaten ? { jahr: jahr - 1, posten: vjDaten.passiva, summeCent: vjDaten.summePassivaCent } : undefined} />
        </section>
      </div>
      {b.nichtZugeordnet.length > 0 && <StatusText ton="fehler">Nicht zugeordnete Konten: {b.nichtZugeordnet.map((k) => `${k.konto} ${k.name}`).join(', ')}</StatusText>}
    </div>
  );
}

export function GuvAnsicht({ jahr, vorjahr = false, nullAusblenden = false }: { jahr: number; vorjahr?: boolean; nullAusblenden?: boolean }) {
  const { data: g, isLoading, error } = useGuv(jahr);
  const { data: vj } = useGuv(jahr - 1, vorjahr);
  if (error) return <Ladefehler fehler={error} />;
  if (isLoading || !g) return <p>Lade …</p>;
  const ergebnisLabel = g.jahresergebnisCent >= 0 ? 'Jahresüberschuss' : 'Jahresfehlbetrag';
  return (
    <div className="zeile oben">
      <section className="karte breit">
        <div className="karte-kopf"><h2>Vom Umsatz zum Ergebnis {jahr}</h2><span className="leise">Gesamtkostenverfahren, § 275 Abs. 5 HGB</span></div>
        <Wasserfall schritte={guvSchritte(g)} label={`Vom Umsatz zum Ergebnis ${jahr}: Erträge ${zahl(g.ertraegeCent)}, Aufwendungen ${zahl(-g.aufwendungenCent)}, ${ergebnisLabel} ${zahl(g.jahresergebnisCent)}`} />
      </section>
      <section className="karte ohne-rand-innen tabelle-rahmen gliederung-karte">
        <GliederungTabelle jahr={jahr} posten={guvMitVorzeichen(g.posten)} summeLabel={ergebnisLabel} summeCent={g.jahresergebnisCent} nullAusblenden={nullAusblenden} vorjahr={vorjahr && vj ? { jahr: jahr - 1, posten: guvMitVorzeichen(vj.posten), summeCent: vj.jahresergebnisCent } : undefined} />
      </section>
    </div>
  );
}

function UstAnsicht({ jahr }: { jahr: number }) {
  const { data: u, isLoading, error } = useUst(jahr);
  if (error) return <Ladefehler fehler={error} />;
  if (isLoading || !u) return <p>Lade …</p>;
  const max = Math.max(1, u.umsatzsteuerCent, u.vorsteuerCent, Math.abs(u.zahllastCent));
  const balken = (cent: number, klasse: string) => <div className="ust-spur"><div className={`ust-balken ${klasse}`} style={{ width: `${(Math.abs(cent) / max) * 100}%` }} /></div>;
  return (
    <div className="seite-stapel">
      <section className="karte">
        <div className="karte-kopf"><h2>{u.zahllastCent >= 0 ? 'Zahllast' : 'Erstattung'} {jahr}</h2></div>
        <div role="img" aria-label={`Umsatzsteuer ${zahl(u.umsatzsteuerCent)} minus Vorsteuer ${zahl(u.vorsteuerCent)} minus Vorauszahlungen ${zahl(u.vorauszahlungenCent)} ergibt ${zahl(u.zahllastCent)}`} className="ust-rechnung">
          <div className="ust-zeile"><span>Umsatzsteuer</span>{balken(u.umsatzsteuerCent, 'reihe-ertrag')}<strong>{zahl(u.umsatzsteuerCent)}</strong></div>
          <div className="ust-zeile"><span>− Vorsteuer</span>{balken(u.vorsteuerCent, 'reihe-ertrag-hell')}<strong>{zahl(u.vorsteuerCent)}</strong></div>
          <div className="ust-zeile"><span>− Vorauszahlungen</span>{balken(u.vorauszahlungenCent, 'reihe-ertrag-hell')}<strong>{zahl(u.vorauszahlungenCent)}</strong></div>
          <div className="ust-zeile summe"><span>= {u.zahllastCent >= 0 ? 'Zahllast' : 'Erstattung'}</span>{balken(u.zahllastCent, 'reihe-neutral')}<strong>{zahl(Math.abs(u.zahllastCent))}</strong></div>
        </div>
        <p className="leise">Saldo 1790 Umsatzsteuer Vorjahr zum 31.12.: {formatEuro(Math.abs(u.verrechnetCent))} {u.verrechnetCent < 0 ? 'H (Verbindlichkeit gegenüber dem Finanzamt)' : u.verrechnetCent > 0 ? 'S (Forderung)' : ''}</p>
      </section>
      <section className="karte ohne-rand-innen">
        <table>
          <thead><tr><th scope="col">Umsätze</th><th scope="col" className="zahl">Netto</th><th scope="col" className="zahl">Umsatzsteuer</th></tr></thead>
          <tbody>
            {u.umsaetze.map((x) => <tr key={x.code}><td>{x.code === 'FREI' ? 'steuerfrei' : `${x.satzProzent} %`}</td><td className="zahl">{zahl(x.nettoCent)}</td><td className="zahl">{zahl(x.steuerCent)}</td></tr>)}
            {u.igErwerbSteuerCent !== 0 && <tr><td>innergemeinschaftlicher Erwerb 19 % (Vorsteuer in gleicher Höhe)</td><td></td><td className="zahl">{zahl(u.igErwerbSteuerCent)}</td></tr>}
            {u.reverseCharge.eu.nettoCent !== 0 && <tr><td>§ 13b EU (Vorsteuer in gleicher Höhe)</td><td className="zahl">{zahl(u.reverseCharge.eu.nettoCent)}</td><td className="zahl">{zahl(u.reverseCharge.eu.steuerCent)}</td></tr>}
            {u.reverseCharge.drittland.nettoCent !== 0 && <tr><td>§ 13b Drittland (Vorsteuer in gleicher Höhe)</td><td className="zahl">{zahl(u.reverseCharge.drittland.nettoCent)}</td><td className="zahl">{zahl(u.reverseCharge.drittland.steuerCent)}</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function AnlagenspiegelAnsicht({ jahr }: { jahr: number }) {
  const { data: zeilen = [], isLoading, error } = useAnlagenspiegel(jahr);
  if (error) return <Ladefehler fehler={error} />;
  if (isLoading) return <p>Lade …</p>;
  if (zeilen.length === 0) return <p className="leerzustand">Keine Anlagen im Bestand {jahr}.</p>;
  const summe = (f: keyof (typeof zeilen)[number]) => zeilen.reduce((s, z) => s + (z[f] as number), 0);
  const spalten = ['anschaffungCent', 'zugangCent', 'abgangCent', 'buchwertBeginnCent', 'afaKumuliertBeginnCent', 'afaJahrCent', 'afaKumuliertEndeCent', 'buchwertEndeCent'] as const;
  return (
    <section className="karte ohne-rand-innen tabelle-rahmen">
      <table>
        <thead><tr><th scope="col">Anlage</th><th scope="col">Konto</th><th scope="col" className="zahl">AK</th><th scope="col" className="zahl">Zugang</th><th scope="col" className="zahl">Abgang</th><th scope="col" className="zahl">Buchwert 01.01.</th><th scope="col" className="zahl">AfA kum. 01.01.</th><th scope="col" className="zahl">AfA {jahr}</th><th scope="col" className="zahl">AfA kum. 31.12.</th><th scope="col" className="zahl">Buchwert 31.12.</th></tr></thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.anlageId}>
              <td>{z.bezeichnung}</td><td className="mono">{z.konto}</td>
              {spalten.map((s) => <td key={s} className="zahl">{zahl(z[s])}</td>)}
            </tr>
          ))}
        </tbody>
        <tfoot><tr><th colSpan={2}>Summe</th>{spalten.map((s) => <td key={s} className="zahl">{zahl(summe(s))}</td>)}</tr></tfoot>
      </table>
    </section>
  );
}
