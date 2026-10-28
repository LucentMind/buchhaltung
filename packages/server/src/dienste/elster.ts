import { ausfuellhilfeGewst, ausfuellhilfeKst, ausfuellhilfeUst, type Ausfuellhilfe, type ElsterArt } from '@buchhaltung/shared';
import type { Dienste } from '../app';
import { habenBewegung, nettoSollJeSchluessel, ustUebersicht } from './auswertungen';
import { guvSalden } from './salden';

const soll = (dienste: Dienste, konto: string, jahr: number) => -habenBewegung(dienste.db, konto, jahr);

export function ausfuellhilfe(dienste: Dienste, art: ElsterArt, jahr: number): Ausfuellhilfe {
  if (art === 'ust') {
    const u = ustUebersicht(dienste.db, jahr);
    const umsatz = (code: string) => u.umsaetze.find((x) => x.code === code);
    return ausfuellhilfeUst(jahr, {
      umsatz19Cent: umsatz('UST19')?.nettoCent ?? 0,
      umsatz7Cent: umsatz('UST7')?.nettoCent ?? 0,
      freiCent: umsatz('FREI')?.nettoCent ?? 0,
      igErwerbCent: nettoSollJeSchluessel(dienste.db, jahr, 'IGE19'),
      igErwerbSteuerCent: u.igErwerbSteuerCent,
      rcEuCent: u.reverseCharge.eu.nettoCent,
      rcDrittCent: u.reverseCharge.drittland.nettoCent,
      rcEuSteuerGebuchtCent: u.reverseCharge.eu.steuerCent,
      rcDrittSteuerGebuchtCent: u.reverseCharge.drittland.steuerCent,
      rcSteuerGebuchtCent: habenBewegung(dienste.db, '1787', jahr),
      ust19GebuchtCent: (umsatz('UST19')?.steuerCent ?? 0) + habenBewegung(dienste.db, '1770', jahr),
      ust7GebuchtCent: umsatz('UST7')?.steuerCent ?? 0,
      vorsteuerCent: soll(dienste, '1571', jahr) + soll(dienste, '1575', jahr) + soll(dienste, '1576', jahr),
      vorsteuerIgCent: soll(dienste, '1574', jahr),
      vorsteuer13bCent: soll(dienste, '1577', jahr),
      vorauszahlungenCent: u.vorauszahlungenCent,
    });
  }
  const h = dienste.abschluss.steuerHerleitung(jahr);
  if (art === 'kst') {
    const salden = guvSalden(dienste.db, jahr);
    const aufwand = (konto: string) => salden.find((s) => s.konto === konto)?.saldoCent ?? 0;
    return ausfuellhilfeKst(jahr, {
      ergebnisCent: h.ergebnisCent,
      kstCent: aufwand('2200'),
      solzCent: aufwand('2208'),
      gewstCent: aufwand('4320'),
      steuerlichesErgebnisCent: h.steuern.steuerlichesErgebnisCent,
      vortragVorCent: h.vortragKstVorCent,
      verlustabzugCent: h.steuern.kst.verlustabzugCent,
      zvECent: h.steuern.kst.zvECent,
      vortragNeuCent: h.steuern.kst.verlustvortragNeuCent,
    });
  }
  return ausfuellhilfeGewst(jahr, {
    steuerlichesErgebnisCent: h.steuern.steuerlichesErgebnisCent,
    vortragVorCent: h.vortragGewstVorCent,
    verlustabzugCent: h.steuern.gewst.verlustabzugCent,
    gewerbeertragCent: h.steuern.gewst.gewerbeertragCent,
    messbetragCent: h.steuern.gewst.messbetragCent,
    vortragNeuCent: h.steuern.gewst.verlustvortragNeuCent,
  });
}
