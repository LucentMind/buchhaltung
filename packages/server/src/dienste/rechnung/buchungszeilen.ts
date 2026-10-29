import type { AnteilJeSatz, Cent, PositionBerechnet, RechnungSatz, Seite, SteuerschluesselCode, SteuerZeile, Versteuerung, ZeileEingabe } from '@buchhaltung/shared';

const SCHLUESSEL: Record<Versteuerung, Record<RechnungSatz, SteuerschluesselCode>> = {
  ist: { 19: 'UST19_NF', 7: 'UST7_NF', 0: 'FREI' },
  soll: { 19: 'UST19', 7: 'UST7', 0: 'FREI' },
};
const FAELLIG: Record<19 | 7, string> = { 19: '1776', 7: '1771' };
const NICHT_FAELLIG: Record<19 | 7, string> = { 19: '1766', 7: '1761' };
const VERLUST: Record<RechnungSatz, string> = { 19: '2406', 7: '2401', 0: '2400' };

const zeile = (konto: string, seite: Seite, betragCent: Cent, steuerschluessel: SteuerschluesselCode | null = null, erzeugtDurchSteuer = false): ZeileEingabe => ({ konto, seite, betragCent, steuerschluessel, erzeugtDurchSteuer });
const dreh = (s: Seite): Seite => (s === 'soll' ? 'haben' : 'soll');
/** Positive Beträge auf `seite`, negative auf der Gegenseite, null entfällt. */
const mitVorzeichen = (konto: string, seite: Seite, betrag: Cent, schluessel: SteuerschluesselCode | null = null, erzeugt = false): ZeileEingabe[] =>
  betrag === 0 ? [] : [zeile(konto, betrag > 0 ? seite : dreh(seite), Math.abs(betrag), schluessel, erzeugt)];

/** Forderung beim Festschreiben; `gegen` für Korrektur und Storno. Die Steuer eines Satzes folgt seinen Erlöszeilen. */
export function forderungsZeilen(p: { positionen: Pick<PositionBerechnet, 'erloeskonto' | 'steuersatz' | 'nettoCent'>[]; steuer: SteuerZeile[]; bruttoCent: Cent; versteuerung: Versteuerung; gegen: boolean }): ZeileEingabe[] {
  const forderungSeite: Seite = p.gegen ? 'haben' : 'soll';
  const erloesSeite = dreh(forderungSeite);
  const zeilen: ZeileEingabe[] = [zeile('1400', forderungSeite, p.bruttoCent)];
  for (const s of p.steuer) {
    const jeKonto = new Map<string, Cent>();
    for (const pos of p.positionen.filter((x) => x.steuersatz === s.satz)) jeKonto.set(pos.erloeskonto, (jeKonto.get(pos.erloeskonto) ?? 0) + pos.nettoCent);
    for (const [konto, netto] of jeKonto) zeilen.push(...mitVorzeichen(konto, erloesSeite, netto, SCHLUESSEL[p.versteuerung][s.satz]));
    if (s.satz !== 0) zeilen.push(...mitVorzeichen(p.versteuerung === 'ist' ? NICHT_FAELLIG[s.satz] : FAELLIG[s.satz], erloesSeite, s.steuerCent, null, true));
  }
  return zeilen;
}

/** 1766/1761 → 1776/1771 bei Ist; negative Anteile drehen die Richtung. */
export function umbuchungsZeilen(anteile: AnteilJeSatz[]): ZeileEingabe[] {
  return anteile.flatMap((a) => {
    if (a.satz === 0 || a.steuerCent === 0) return [];
    const von = NICHT_FAELLIG[a.satz];
    const nach = FAELLIG[a.satz];
    return a.steuerCent > 0 ? [zeile(von, 'soll', a.steuerCent), zeile(nach, 'haben', a.steuerCent)] : [zeile(nach, 'soll', -a.steuerCent), zeile(von, 'haben', -a.steuerCent)];
  });
}

export function zahlungsZeilen(p: { finanzkonto: string; betragCent: Cent; umbuchung: AnteilJeSatz[] | null }): ZeileEingabe[] {
  const geld = p.betragCent > 0
    ? [zeile(p.finanzkonto, 'soll', p.betragCent), zeile('1400', 'haben', p.betragCent)]
    : [zeile('1400', 'soll', -p.betragCent), zeile(p.finanzkonto, 'haben', -p.betragCent)];
  return [...geld, ...(p.umbuchung ? umbuchungsZeilen(p.umbuchung) : [])];
}

/** Rest oder Forderungsverlust ausbuchen. Bei Soll mindert der Schlüssel die Bemessungsgrundlage im Monat der Ausbuchung. */
export function ausbuchungsZeilen(p: { anteile: AnteilJeSatz[]; versteuerung: Versteuerung }): ZeileEingabe[] {
  const zeilen: ZeileEingabe[] = [];
  let summe = 0;
  for (const a of p.anteile) {
    summe += a.nettoCent + a.steuerCent;
    const schluessel = a.satz === 0 ? 'FREI' : p.versteuerung === 'soll' ? SCHLUESSEL.soll[a.satz] : null;
    zeilen.push(...mitVorzeichen(VERLUST[a.satz], 'soll', a.nettoCent, schluessel));
    if (a.satz !== 0) zeilen.push(...(p.versteuerung === 'ist' ? mitVorzeichen(NICHT_FAELLIG[a.satz], 'soll', a.steuerCent) : mitVorzeichen(FAELLIG[a.satz], 'soll', a.steuerCent, null, true)));
  }
  return [...zeilen, ...mitVorzeichen('1400', 'haben', summe)];
}
