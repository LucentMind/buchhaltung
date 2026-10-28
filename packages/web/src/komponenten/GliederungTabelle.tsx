import { JAHRESERGEBNIS_KONTO, type GliederungPosten } from '@buchhaltung/shared';
import { Fragment } from 'react';
import { zahl } from './anzeige';

interface Props {
  posten: GliederungPosten[];
  summeLabel?: string;
  summeCent?: number;
  /** Faktor vom Kontosaldo (Soll positiv, Haben negativ) zum Postenbetrag: Aktiva 1, Passiva -1.
   *  Ohne Angabe je Posten abgeleitet (GuV: Ertragsposten -1, Aufwandsposten 1). */
  vorzeichen?: 1 | -1;
  /** Kopf der ersten Spalte (z. B. „Aktiva“); Standard „Posten“. */
  titel?: string;
  /** Kopf der Betragsspalte; ohne Angabe „Betrag“. */
  jahr?: number;
  vorjahr?: { jahr: number; posten: GliederungPosten[]; summeCent?: number };
  /** Posten ohne Betrag und ohne Konten (auch im Vorjahr) ausblenden und darunter nennen. */
  nullAusblenden?: boolean;
}

/** Faktor des Postens: -1, wenn die Summe der Kontensalden und der Postenbetrag entgegengesetzte Vorzeichen haben. */
function postenFaktor(p: GliederungPosten): 1 | -1 {
  const summe = p.konten.reduce((s, k) => s + k.saldoCent, 0);
  return summe !== 0 && p.betragCent !== 0 && Math.sign(summe) !== Math.sign(p.betragCent) ? -1 : 1;
}

/** Bilanz- oder GuV-Posten mit den zugeordneten Konten darunter, alle Beträge in derselben Spalte;
 *  Kontenbeträge tragen ihr Vorzeichen relativ zum Posten (z. B. Verlustvortrag unter dem Eigenkapital negativ). */
export function GliederungTabelle({ posten, summeLabel, summeCent, vorzeichen, titel = 'Posten', jahr, vorjahr, nullAusblenden = false }: Props) {
  const vorjahrPosten = (schluessel: string) => vorjahr?.posten.find((p) => p.schluessel === schluessel);
  const leer = (p: GliederungPosten) => p.betragCent === 0 && p.konten.length === 0 && (vorjahrPosten(p.schluessel)?.betragCent ?? 0) === 0;
  const sichtbar = nullAusblenden ? posten.filter((p) => !leer(p)) : posten;
  const ausgeblendet = nullAusblenden ? posten.filter(leer) : [];
  const kontoVorjahr = (vp: GliederungPosten | undefined, konto: string) => {
    if (!vp) return null;
    const k = vp.konten.find((x) => x.konto === konto);
    return k ? (vorzeichen ?? postenFaktor(vp)) * k.saldoCent || 0 : null;
  };
  return (
    <>
      <table className="gliederung">
        <thead>
          <tr>
            <th scope="col">{titel}</th>
            <th scope="col" className="zahl">{jahr ?? 'Betrag'}</th>
            {vorjahr && <th scope="col" className="zahl vorjahr">{vorjahr.jahr}</th>}
          </tr>
        </thead>
        <tbody>
          {sichtbar.map((p) => {
            const faktor = vorzeichen ?? postenFaktor(p);
            const vp = vorjahrPosten(p.schluessel);
            return (
              <Fragment key={p.schluessel}>
                <tr className="posten">
                  <th scope="row">{p.bezeichnung}</th>
                  <td className="zahl">{zahl(p.betragCent)}</td>
                  {vorjahr && <td className="zahl vorjahr">{vp ? zahl(vp.betragCent) : '–'}</td>}
                </tr>
                {p.konten.map((k) => {
                  const vorher = kontoVorjahr(vp, k.konto);
                  return (
                    <tr key={`${p.schluessel}-${k.konto}`} className="konto unterzeile">
                      <td>{k.konto !== JAHRESERGEBNIS_KONTO && <span className="konto-nr">{k.konto}</span>}{k.name}</td>
                      <td className="zahl">{zahl(faktor * k.saldoCent || 0)}</td>
                      {vorjahr && <td className="zahl vorjahr">{vorher === null ? '–' : zahl(vorher)}</td>}
                    </tr>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
        {summeLabel !== undefined && summeCent !== undefined && (
          <tfoot>
            <tr>
              <th scope="row">{summeLabel}</th>
              <td className="zahl">{zahl(summeCent)}</td>
              {vorjahr && <td className="zahl vorjahr">{vorjahr.summeCent !== undefined ? zahl(vorjahr.summeCent) : '–'}</td>}
            </tr>
          </tfoot>
        )}
      </table>
      {ausgeblendet.length > 0 && <p className="fussnote">ausgeblendet: {ausgeblendet.map((p) => p.bezeichnung).join(', ')} ({ausgeblendet.length === 1 ? '0,00' : 'je 0,00'})</p>}
    </>
  );
}
