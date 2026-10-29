import { STEUERSCHLUESSEL, formatEuro, parseBetrag, type Konto, type SteuerschluesselCode, type ZeileEingabe } from '@buchhaltung/shared';
import { STEUER_KURZ } from './anzeige';
import { Icon } from './shell/Icon';

export interface ZeileEntwurf {
  konto: string;
  seite: 'soll' | 'haben';
  betrag: string;
  steuerschluessel: SteuerschluesselCode | '';
  /** Vom Steuerschlüssel erzeugte Zeile (Vorsteuer, Umsatzsteuer); bleibt beim Bearbeiten als solche markiert. */
  automatisch?: boolean;
}

export const leereZeile = (seite: 'soll' | 'haben' = 'soll'): ZeileEntwurf => ({ konto: '', seite, betrag: '', steuerschluessel: '' });

function centOderNull(betrag: string): number | null {
  try {
    const c = parseBetrag(betrag);
    return c > 0 ? c : null;
  } catch {
    return null;
  }
}

export function summen(entwuerfe: ZeileEntwurf[]): { sollCent: number; habenCent: number; differenzCent: number } {
  let sollCent = 0;
  let habenCent = 0;
  for (const z of entwuerfe) {
    const c = centOderNull(z.betrag);
    if (c === null) continue;
    if (z.seite === 'soll') sollCent += c;
    else habenCent += c;
  }
  return { sollCent, habenCent, differenzCent: sollCent - habenCent };
}

/** Wandelt die Entwürfe in Buchungszeilen; der erste Fehler wird als Text geliefert. */
export function entwurfZuZeilen(entwuerfe: ZeileEntwurf[]): { zeilen: ZeileEingabe[]; fehler: string | null } {
  if (entwuerfe.length < 2) return { zeilen: [], fehler: 'Mindestens zwei Zeilen' };
  const zeilen: ZeileEingabe[] = [];
  for (const [i, z] of entwuerfe.entries()) {
    if (!z.konto) return { zeilen: [], fehler: `Zeile ${i + 1}: Konto wählen` };
    const c = centOderNull(z.betrag);
    if (c === null) return { zeilen: [], fehler: `Zeile ${i + 1}: Betrag ungültig` };
    zeilen.push({ konto: z.konto, seite: z.seite, betragCent: c, steuerschluessel: z.steuerschluessel === '' ? null : z.steuerschluessel, erzeugtDurchSteuer: z.automatisch === true });
  }
  const s = summen(entwuerfe);
  if (s.differenzCent !== 0) return { zeilen: [], fehler: `Soll und Haben weichen um ${formatEuro(s.differenzCent)} ab` };
  return { zeilen, fehler: null };
}

export function zeilenZuEntwurf(zeilen: { konto: string; seite: 'soll' | 'haben'; betragCent: number; steuerschluessel: SteuerschluesselCode | null; erzeugtDurchSteuer?: boolean }[]): ZeileEntwurf[] {
  return zeilen.map((z) => ({
    konto: z.konto, seite: z.seite, betrag: (z.betragCent / 100).toFixed(2).replace('.', ','), steuerschluessel: z.steuerschluessel ?? '',
    ...(z.erzeugtDurchSteuer ? { automatisch: true } : {}),
  }));
}

interface Props {
  konten: Konto[];
  zeilen: ZeileEntwurf[];
  onChange: (zeilen: ZeileEntwurf[]) => void;
}

/** Buchungszeilen wie im T-Konto: Betrag in die Soll- oder die Haben-Spalte; der Steuerschlüssel steht klein unter dem Konto. */
export function ZeilenEditor({ konten, zeilen, onChange }: Props) {
  const setze = (i: number, patch: Partial<ZeileEntwurf>) => onChange(zeilen.map((z, j) => (j === i ? { ...z, ...patch } : z)));
  const s = summen(zeilen);
  const betragFeld = (z: ZeileEntwurf, i: number, seite: 'soll' | 'haben') => (
    <input
      aria-label={`${seite === 'soll' ? 'Soll' : 'Haben'} Zeile ${i + 1}`} inputMode="decimal" placeholder={seite === 'soll' ? 'Soll' : 'Haben'}
      value={z.seite === seite ? z.betrag : ''} onChange={(e) => setze(i, { seite, betrag: e.target.value })}
    />
  );
  return (
    <div className="zeilen-editor voll">
      <table>
        <colgroup><col /><col className="sp-betrag" /><col className="sp-betrag" /><col className="sp-entfernen" /></colgroup>
        <thead>
          <tr><th scope="col">Konto</th><th scope="col" className="zahl">Soll</th><th scope="col" className="zahl">Haben</th><th scope="col"><span className="unsichtbar">Entfernen</span></th></tr>
        </thead>
        <tbody>
          {zeilen.map((z, i) => (
            <tr key={i} className={z.automatisch ? 'automatisch' : undefined}>
              <td>
                <select aria-label={`Konto Zeile ${i + 1}`} value={z.konto} onChange={(e) => setze(i, { konto: e.target.value })}>
                  <option value="">– Konto wählen –</option>
                  {konten.map((k) => <option key={k.nummer} value={k.nummer}>{k.nummer} {k.name}</option>)}
                </select>
                <div className="zeilen-steuer">
                  {z.automatisch ? (
                    <span className="chip">Steuer · automatisch</span>
                  ) : (
                    <select
                      className={z.steuerschluessel ? 'steuer-wahl gesetzt' : 'steuer-wahl'} aria-label={`Steuerschlüssel Zeile ${i + 1}`} value={z.steuerschluessel}
                      onChange={(e) => setze(i, { steuerschluessel: e.target.value as SteuerschluesselCode | '' })}
                    >
                      <option value="">+ Steuerschlüssel</option>
                      {STEUERSCHLUESSEL.filter((st) => !st.nurRechnung).map((st) => <option key={st.code} value={st.code} title={st.bezeichnung}>{STEUER_KURZ[st.code]}</option>)}
                    </select>
                  )}
                </div>
              </td>
              <td className="zahl">{betragFeld(z, i, 'soll')}</td>
              <td className="zahl">{betragFeld(z, i, 'haben')}</td>
              <td>
                <button type="button" className="icon zeile-entfernen" aria-label={`Zeile ${i + 1} entfernen`} title="Zeile entfernen" onClick={() => onChange(zeilen.filter((_, j) => j !== i))}>
                  <Icon name="schliessen" groesse={16} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              Summe{' '}
              <span data-testid="zeilen-differenz" className={s.differenzCent === 0 ? 'chip chip-ok' : 'chip chip-fehler'}>
                {s.differenzCent === 0 ? 'ausgeglichen' : `Differenz ${formatEuro(Math.abs(s.differenzCent))}`}
              </span>
            </th>
            <td className="zahl">{formatEuro(s.sollCent)}</td>
            <td className="zahl">{formatEuro(s.habenCent)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <button type="button" className="text" onClick={() => onChange([...zeilen, leereZeile(s.differenzCent > 0 ? 'haben' : 'soll')])}>
        <Icon name="plus" groesse={16} /> Zeile hinzufügen
      </button>
    </div>
  );
}
