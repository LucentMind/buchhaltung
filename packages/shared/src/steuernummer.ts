/** Bundesländer mit eigenem Steuernummernformat. */
export const BUNDESLAENDER = ['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'] as const;
export type Bundesland = (typeof BUNDESLAENDER)[number];

interface Regel {
  name: string;
  /** Eingabeform, wie sie auf Bescheiden steht (F Finanzamt, B Bezirk, U Unterscheidungsnummer, P Prüfziffer). */
  form: string;
  /** Länge der drei Ziffernblöcke; Trenner sind Schrägstrich oder Leerzeichen. */
  bloecke: [number, number, number];
  /** Feste erste Ziffer des Finanzamtsblocks, wenn das Land sie vorgibt. */
  fuehrend?: string;
  /** 13-stellige ELSTER-Form aus den drei Blöcken. */
  elster: (fa: string, bezirk: string, rest: string) => string;
  beispiel: string;
}

const REGELN: Record<Bundesland, Regel> = {
  BW: { name: 'Baden-Württemberg', form: 'FF/BBB/UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `28${f}0${b}${u}`, beispiel: '93/815/08152' },
  BY: { name: 'Bayern', form: 'FFF/BBB/UUUUP', bloecke: [3, 3, 5], elster: (f, b, u) => `9${f}0${b}${u}`, beispiel: '181/815/08155' },
  BE: { name: 'Berlin', form: 'FF/BBB/UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `11${f}0${b}${u}`, beispiel: '21/815/08150' },
  BB: { name: 'Brandenburg', form: '0FF/BBB/UUUUP', bloecke: [3, 3, 5], fuehrend: '0', elster: (f, b, u) => `3${f}0${b}${u}`, beispiel: '048/815/08155' },
  HB: { name: 'Bremen', form: 'FF BBB UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `24${f}0${b}${u}`, beispiel: '75 815 08152' },
  HH: { name: 'Hamburg', form: 'FF/BBB/UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `22${f}0${b}${u}`, beispiel: '02/815/08156' },
  HE: { name: 'Hessen', form: '0FF BBB UUUUP', bloecke: [3, 3, 5], fuehrend: '0', elster: (f, b, u) => `26${f.slice(1)}0${b}${u}`, beispiel: '013 815 08153' },
  MV: { name: 'Mecklenburg-Vorpommern', form: '0FF/BBB/UUUUP', bloecke: [3, 3, 5], fuehrend: '0', elster: (f, b, u) => `4${f}0${b}${u}`, beispiel: '079/815/08151' },
  NI: { name: 'Niedersachsen', form: 'FF/BBB/UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `23${f}0${b}${u}`, beispiel: '24/815/08151' },
  NW: { name: 'Nordrhein-Westfalen', form: 'FFF/BBBB/UUUP', bloecke: [3, 4, 4], elster: (f, b, u) => `5${f}0${b}${u}`, beispiel: '133/8150/8159' },
  RP: { name: 'Rheinland-Pfalz', form: 'FF/BBB/UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `27${f}0${b}${u}`, beispiel: '22/815/08154' },
  SL: { name: 'Saarland', form: 'FF/BBB/UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `10${f}0${b}${u}`, beispiel: '10/815/08182' },
  SN: { name: 'Sachsen', form: '2FF/BBB/UUUUP', bloecke: [3, 3, 5], fuehrend: '2', elster: (f, b, u) => `3${f}0${b}${u}`, beispiel: '201/123/12340' },
  ST: { name: 'Sachsen-Anhalt', form: '1FF/BBB/UUUUP', bloecke: [3, 3, 5], fuehrend: '1', elster: (f, b, u) => `3${f}0${b}${u}`, beispiel: '101/815/08154' },
  SH: { name: 'Schleswig-Holstein', form: 'FF BBB UUUUP', bloecke: [2, 3, 5], elster: (f, b, u) => `21${f}0${b}${u}`, beispiel: '29 815 08158' },
  TH: { name: 'Thüringen', form: '1FF/BBB/UUUUP', bloecke: [3, 3, 5], fuehrend: '1', elster: (f, b, u) => `4${f}0${b}${u}`, beispiel: '151/815/08156' },
};

export const BUNDESLAND_NAMEN = Object.fromEntries(BUNDESLAENDER.map((l) => [l, REGELN[l].name])) as Record<Bundesland, string>;

function teile(eingabe: string, land: Bundesland): [string, string, string] | null {
  const r = REGELN[land];
  const [a, b, c] = r.bloecke;
  let text = eingabe.trim().replace(/\s+/g, ' ');
  // Saarland: Bescheide drucken den Finanzamtsblock auch mit führender Null (0FF/BBB/UUUUP).
  if (land === 'SL') text = text.replace(/^0(\d{2})(?=[/ ])/, '$1');
  const m = new RegExp(`^(\\d{${a}})[/ ](\\d{${b}})[/ ](\\d{${c}})$`).exec(text);
  if (!m) return null;
  if (r.fuehrend && !m[1]!.startsWith(r.fuehrend)) return null;
  return [m[1]!, m[2]!, m[3]!];
}

/** Prüft nur die Form, nicht die Prüfziffer. */
export function pruefeSteuernummer(eingabe: string, land: Bundesland): boolean {
  return teile(eingabe, land) !== null;
}

export function steuernummerForm(land: Bundesland): string {
  return REGELN[land].form;
}

export function steuernummerBeispiel(land: Bundesland): string {
  return REGELN[land].beispiel;
}

/** 13-stellige ELSTER-Steuernummer (bundeseinheitliches Format). */
export function steuernummer13(eingabe: string, land: Bundesland): string {
  const t = teile(eingabe, land);
  if (!t) throw new Error(`Steuernummer „${eingabe}“ hat nicht die Form ${REGELN[land].form} (${REGELN[land].name})`);
  return REGELN[land].elster(...t);
}

/** Vierstellige Bundesfinanzamtsnummer: die ersten vier Stellen der 13-stelligen Form. */
export function bundesfinanzamtsnummer(eingabe: string, land: Bundesland): string {
  return steuernummer13(eingabe, land).slice(0, 4);
}
