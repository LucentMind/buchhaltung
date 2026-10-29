import { ausfuellhilfeGewst, ausfuellhilfeKst, ausfuellhilfeUst, type Ausfuellhilfe, type ElsterArt } from '@buchhaltung/shared';
import type { Dienste } from '../app';
import { STANDJAHR_HINWEIS } from './abschluss';
import { ustWerte } from './auswertungen';
import { guvSalden } from './salden';
import { vorauszahlungssoll } from './ustvaJahr';

export function ausfuellhilfe(dienste: Dienste, art: ElsterArt, jahr: number): Ausfuellhilfe {
  if (art === 'ust') {
    const soll = vorauszahlungssoll(dienste.db, jahr);
    return ausfuellhilfeUst(jahr, { ...ustWerte(dienste.db, `${jahr}-01-01`, `${jahr}-12-31`), vorauszahlungenCent: soll.cent }, soll);
  }
  const h = dienste.abschluss.steuerHerleitung(jahr);
  const hinweise = h.gueltig ? [] : [STANDJAHR_HINWEIS];
  if (art === 'kst') {
    const salden = guvSalden(dienste.db, jahr);
    const aufwand = (konto: string) => salden.find((s) => s.konto === konto)?.saldoCent ?? 0;
    const hilfe = ausfuellhilfeKst(jahr, {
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
    hilfe.warnungen.push(...hinweise);
    return hilfe;
  }
  const hilfe = ausfuellhilfeGewst(jahr, {
    steuerlichesErgebnisCent: h.steuern.steuerlichesErgebnisCent,
    vortragVorCent: h.vortragGewstVorCent,
    verlustabzugCent: h.steuern.gewst.verlustabzugCent,
    gewerbeertragCent: h.steuern.gewst.gewerbeertragCent,
    messbetragCent: h.steuern.gewst.messbetragCent,
    vortragNeuCent: h.steuern.gewst.verlustvortragNeuCent,
  });
  hilfe.warnungen.push(...hinweise);
  return hilfe;
}
