import type { Cent } from './geld';
import type { AfaMethode } from './schemas';

export interface AfaAnlage {
  anschaffungDatum: string;
  anschaffungCent: Cent;
  nutzungsdauerMonate: number;
  methode: AfaMethode;
  restwertCent: Cent;
  abgangDatum: string | null;
  /** Buchwert zum 01.01. von buchwertStartJahr (nur migrierte oder nachgetragene Altanlagen). */
  buchwertStartCent: Cent | null;
  buchwertStartJahr: number | null;
}

export interface AfaJahr {
  jahr: number;
  /** Abschreibungsmonate in diesem Jahr. */
  monate: number;
  buchwertBeginnCent: Cent;
  afaCent: Cent;
  buchwertEndeCent: Cent;
}

const jahrAus = (iso: string): number => Number(iso.slice(0, 4));
const monatAus = (iso: string): number => Number(iso.slice(5, 7));

/**
 * AfA-Plan je Jahr. Linear monatsgenau ab Anschaffungsmonat (§ 7 Abs. 1 S. 4 EStG) mit
 * kumulierter Rundung, sodass das letzte Jahr den Rest erhält und der Buchwert genau auf dem
 * Restwert endet. Bei Abgang läuft die AfA bis einschließlich Abgangsmonat; der Restbuchwert
 * wird nicht ausgebucht (manuelle Abgangsbuchung).
 */
export function afaPlan(a: AfaAnlage, bisJahr: number): AfaJahr[] {
  const startJahr = jahrAus(a.anschaffungDatum);
  const startMonat = monatAus(a.anschaffungDatum);
  if (bisJahr < startJahr) return [];
  const abgangJahr = a.abgangDatum ? jahrAus(a.abgangDatum) : null;
  const abgangMonat = a.abgangDatum ? monatAus(a.abgangDatum) : null;
  const plan: AfaJahr[] = [];

  if (a.methode === 'gwg_sofort') {
    let buchwert = a.anschaffungCent;
    for (let jahr = startJahr; jahr <= bisJahr; jahr++) {
      const afaCent = jahr === startJahr ? Math.max(0, a.anschaffungCent - a.restwertCent) : 0;
      plan.push({ jahr, monate: jahr === startJahr ? 13 - startMonat : 0, buchwertBeginnCent: buchwert, afaCent, buchwertEndeCent: buchwert - afaCent });
      buchwert -= afaCent;
    }
    return plan;
  }

  let vonJahr = startJahr;
  let basisCent = a.anschaffungCent;
  let verbrauchteMonate = 0;
  if (a.buchwertStartCent !== null && a.buchwertStartJahr !== null && a.buchwertStartJahr > startJahr) {
    vonJahr = a.buchwertStartJahr;
    basisCent = a.buchwertStartCent;
    verbrauchteMonate = (a.buchwertStartJahr - startJahr) * 12 - (startMonat - 1);
  }
  const restMonate = Math.max(0, a.nutzungsdauerMonate - verbrauchteMonate);
  const abschreibbar = Math.max(0, basisCent - a.restwertCent);
  let kumMonate = 0;
  let kumAfa = 0;
  let buchwert = basisCent;
  for (let jahr = vonJahr; jahr <= bisJahr; jahr++) {
    const ersterMonat = jahr === startJahr ? startMonat : 1;
    let letzterMonat = 12;
    if (abgangJahr !== null && abgangMonat !== null) {
      if (jahr > abgangJahr) letzterMonat = 0;
      else if (jahr === abgangJahr) letzterMonat = abgangMonat;
    }
    const monate = Math.max(0, Math.min(letzterMonat - ersterMonat + 1, restMonate - kumMonate));
    const sollKumuliert = restMonate === 0 ? 0 : Math.round((abschreibbar * (kumMonate + monate)) / restMonate);
    const afaCent = sollKumuliert - kumAfa;
    plan.push({ jahr, monate, buchwertBeginnCent: buchwert, afaCent, buchwertEndeCent: buchwert - afaCent });
    kumMonate += monate;
    kumAfa += afaCent;
    buchwert -= afaCent;
  }
  return plan;
}
