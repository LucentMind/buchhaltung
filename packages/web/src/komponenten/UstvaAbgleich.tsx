import { formatEuro, zeitraumKurz, type UstvaAbgleich as Abgleich } from '@buchhaltung/shared';
import { saldoSH } from './anzeige';
import { StatusText } from './ui/Chip';

export function UstvaAbgleich({ jahr, abgleich: a }: { jahr: number; abgleich: Abgleich }) {
  return (
    <section className="karte ustva-abgleich" aria-label="Jahresabgleich">
      <h2>Jahresabgleich {jahr}</h2>
      {a.fehlend.length > 0
        ? <p><StatusText ton="warnung">Nicht als übermittelt markiert: {a.fehlend.map((z) => zeitraumKurz(jahr, z)).join(', ')}</StatusText></p>
        : a.kennzahlen.length === 0
          ? <p><StatusText ton="ok">Summe der Voranmeldungen entspricht den Jahreswerten.</StatusText></p>
          : (
            <div className="tabelle-rahmen">
              <table className="liste" aria-label="Voranmeldungen gegen Jahreswerte">
                <thead><tr><th>Kz</th><th>Bezeichnung</th><th className="zahl">Summe Voranmeldungen</th><th className="zahl">Jahr laut Büchern</th></tr></thead>
                <tbody>{a.kennzahlen.map((k) => <tr key={k.kennzahl}><td>{k.kennzahl}</td><td>{k.bezeichnung}</td><td className="zahl">{formatEuro(k.uebermitteltCent)}</td><td className="zahl">{formatEuro(k.jahrCent)}</td></tr>)}</tbody>
              </table>
              <p className="leise klein">Differenzen gleicht die Jahreserklärung aus oder eine berichtigte Voranmeldung; Abweichungen unter 1 € je Zeitraum entstehen durch Abrunden der Bemessungsgrundlagen.</p>
            </div>
          )}
      <table className="liste">
        <tbody>
          <tr><td>Vorauszahlungssoll ({a.vorauszahlungssollQuelle === 'ustva' ? 'aus den Voranmeldungen' : 'aus den Konten 1780/1781'})</td><td className="zahl">{formatEuro(a.vorauszahlungssollCent)}</td></tr>
          <tr><td>im Jahr gezahlt (1780, 1781)</td><td className="zahl">{formatEuro(a.gezahltCent)}</td></tr>
          <tr><td>offen zum 31.12. (im Folgejahr auf 1790 buchen)</td><td className="zahl">{formatEuro(a.offenCent)}</td></tr>
          <tr><td>1790 aus Vorjahren zum 31.12.</td><td className="zahl">{a.altbestand1790Cent === 0 ? '0,00 €' : saldoSH(a.altbestand1790Cent)}</td></tr>
        </tbody>
      </table>
      {a.altbestand1790Cent !== 0 && <p><StatusText ton="warnung">1790 enthält Beträge aus Vorjahren; Abschlussschritt „Umsatzsteuer-Verrechnung“ des Vorjahres und die Zahlungen prüfen.</StatusText></p>}
    </section>
  );
}
