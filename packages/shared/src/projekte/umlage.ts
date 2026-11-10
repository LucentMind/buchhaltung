import type { Cent } from '../geld';
import type { Kategorie } from './kategorien';

/** Summe gleichartiger GuV-Zeilen; wertCent: Ertrag positiv, Aufwand negativ (umgekehrt zum Kontosaldo). */
export interface UmlageZeile { monat: number; projektId: number | null; umsatz: boolean; kategorie: Kategorie; wertCent: Cent }

export interface UmlageJahrEingabe {
  jahr: number;
  /** Alle Projekte, die im Ergebnis erscheinen; aufsteigend nach id (bestimmt die Reihenfolge bei gleichen Rundungsresten). */
  projektIds: number[];
  /** GuV-Zeilen ohne Ertragsteuern und ohne die Ergebnisbuchung des Abschlusses. */
  zeilen: UmlageZeile[];
  /** Ertragsteuern des Jahres, Vorzeichen wie wertCent (Aufwand negativ). */
  ertragsteuerCent: Cent;
  /** false für Jahre vor dem Umlage-Startjahr. */
  verteilen: boolean;
}

export interface MonatsWert { einnahmenCent: Cent; ausgabenCent: Cent; umlageCent: Cent; ergebnisCent: Cent }
export interface KategorieWert { direktCent: Cent; umlageCent: Cent }

export interface ProjektJahr {
  projektId: number;
  umsatzCent: Cent;
  deckungsbeitragCent: Cent;
  /** Umsatz minus Deckungsbeitrag: direkte Kosten abzüglich direkter sonstiger Erträge. */
  direkteKostenCent: Cent;
  schluessel: number;
  umlageCent: Cent;
  ergebnisCent: Cent;
  monate: MonatsWert[];
  kategorien: Partial<Record<Kategorie, KategorieWert>>;
}

export interface UmlageJahr {
  jahr: number;
  gemeinkostenCent: Cent;
  nichtVerteiltCent: Cent;
  umsatzOhneProjektCent: Cent;
  ertragsteuerCent: Cent;
  jahresergebnisCent: Cent;
  projekte: ProjektJahr[];
  gemeinkostenKategorien: Partial<Record<Kategorie, Cent>>;
}

/** Teilt einen Betrag centgenau nach ganzzahligen Gewichten (Restverfahren, gleiche Reste an den vorderen Eintrag). */
export function verteile(betragCent: Cent, gewichte: number[]): Cent[] {
  const positiv = gewichte.map((g) => BigInt(Math.max(0, Math.trunc(g))));
  const summe = positiv.reduce((s, g) => s + g, 0n);
  if (summe === 0n || betragCent === 0) return gewichte.map(() => 0);
  const vz = betragCent < 0 ? -1 : 1;
  const abs = BigInt(Math.abs(betragCent));
  const teile = positiv.map((g) => (abs * g) / summe);
  const reste = positiv.map((g) => (abs * g) % summe);
  let rest = abs - teile.reduce((s, t) => s + t, 0n);
  const reihenfolge = reste.map((r, i) => ({ r, i })).sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of reihenfolge) {
    if (rest <= 0n) break;
    teile[i] = teile[i]! + 1n;
    rest -= 1n;
  }
  return teile.map((t) => vz * Number(t) || 0);
}

const leereMonate = (): MonatsWert[] => Array.from({ length: 12 }, () => ({ einnahmenCent: 0, ausgabenCent: 0, umlageCent: 0, ergebnisCent: 0 }));

export function umlageJahr(e: UmlageJahrEingabe): UmlageJahr {
  const projekte = new Map<number, ProjektJahr>(
    e.projektIds.map((id) => [id, { projektId: id, umsatzCent: 0, deckungsbeitragCent: 0, direkteKostenCent: 0, schluessel: 0, umlageCent: 0, ergebnisCent: 0, monate: leereMonate(), kategorien: {} }]),
  );
  let gemein = 0;
  let umsatzOhne = 0;
  let gesamt = 0;
  const gemeinMonat = Array.from({ length: 12 }, () => 0);
  const gemeinKat: Partial<Record<Kategorie, Cent>> = {};
  for (const zeile of e.zeilen) {
    gesamt += zeile.wertCent;
    if (zeile.projektId === null) {
      gemein += zeile.wertCent;
      gemeinMonat[zeile.monat - 1]! += zeile.wertCent;
      gemeinKat[zeile.kategorie] = (gemeinKat[zeile.kategorie] ?? 0) + zeile.wertCent;
      if (zeile.umsatz) umsatzOhne += zeile.wertCent;
      continue;
    }
    const p = projekte.get(zeile.projektId);
    if (!p) throw new Error(`Projekt ${zeile.projektId} fehlt in projektIds`);
    if (zeile.umsatz) p.umsatzCent += zeile.wertCent;
    p.deckungsbeitragCent += zeile.wertCent;
    const m = p.monate[zeile.monat - 1]!;
    if (zeile.wertCent >= 0) m.einnahmenCent += zeile.wertCent;
    else m.ausgabenCent -= zeile.wertCent;
    const k = (p.kategorien[zeile.kategorie] ??= { direktCent: 0, umlageCent: 0 });
    k.direktCent += zeile.wertCent;
  }

  const liste = [...projekte.values()];
  const gewichte = liste.map((p) => Math.max(0, p.umsatzCent));
  const summeGewichte = gewichte.reduce((s, g) => s + g, 0);
  const verteilt = e.verteilen && summeGewichte > 0;
  if (verteilt) {
    verteile(gemein, gewichte).forEach((a, i) => {
      liste[i]!.umlageCent = a;
      liste[i]!.schluessel = gewichte[i]! / summeGewichte;
    });
    // Monate: der letzte Monat mit Gemeinkosten gleicht die Rundung aus, damit Σ Monate = Jahr.
    let ausgleich = 11;
    while (ausgleich > 0 && gemeinMonat[ausgleich] === 0) ausgleich--;
    const bisher = liste.map(() => 0);
    gemeinMonat.forEach((wert, m) => {
      if (m === ausgleich) return;
      verteile(wert, gewichte).forEach((a, i) => {
        liste[i]!.monate[m]!.umlageCent = a;
        bisher[i]! += a;
      });
    });
    liste.forEach((p, i) => (p.monate[ausgleich]!.umlageCent = p.umlageCent - bisher[i]!));
    // Kategorien: die betragsmäßig größte gleicht die Rundung aus, damit Σ Kategorien = Umlage.
    const kats = (Object.entries(gemeinKat) as [Kategorie, Cent][]).filter(([, w]) => w !== 0);
    const groesste = kats.reduce<[Kategorie, Cent] | null>((m, k) => (m === null || Math.abs(k[1]) > Math.abs(m[1]) ? k : m), null);
    const katBisher = liste.map(() => 0);
    const setze = (p: ProjektJahr, k: Kategorie, cent: Cent) => {
      if (cent === 0) return;
      (p.kategorien[k] ??= { direktCent: 0, umlageCent: 0 }).umlageCent = cent;
    };
    for (const [k, wert] of kats) {
      if (groesste && k === groesste[0]) continue;
      verteile(wert, gewichte).forEach((a, i) => {
        setze(liste[i]!, k, a);
        katBisher[i]! += a;
      });
    }
    if (groesste) liste.forEach((p, i) => setze(p, groesste[0], p.umlageCent - katBisher[i]!));
  }
  for (const p of liste) {
    p.direkteKostenCent = p.umsatzCent - p.deckungsbeitragCent;
    p.ergebnisCent = p.deckungsbeitragCent + p.umlageCent;
    for (const m of p.monate) m.ergebnisCent = m.einnahmenCent - m.ausgabenCent + m.umlageCent;
  }
  return {
    jahr: e.jahr, gemeinkostenCent: gemein, nichtVerteiltCent: verteilt ? 0 : gemein, umsatzOhneProjektCent: umsatzOhne,
    ertragsteuerCent: e.ertragsteuerCent, jahresergebnisCent: gesamt + e.ertragsteuerCent, projekte: liste, gemeinkostenKategorien: gemeinKat,
  };
}

export interface ProjektSumme {
  projektId: number;
  umsatzCent: Cent;
  deckungsbeitragCent: Cent;
  direkteKostenCent: Cent;
  umlageCent: Cent;
  ergebnisCent: Cent;
  /** Anteil an allen umgelegten Gemeinkosten des Zeitraums (nur informativ). */
  umlageAnteil: number;
  kategorien: Partial<Record<Kategorie, KategorieWert>>;
}

export function kumuliere(jahre: UmlageJahr[]): { projekte: ProjektSumme[]; nichtVerteiltCent: Cent; ertragsteuerCent: Cent; jahresergebnisCent: Cent; umsatzOhneProjektCent: Cent } {
  const summen = new Map<number, ProjektSumme>();
  let nichtVerteilt = 0;
  let ertragsteuer = 0;
  let ergebnis = 0;
  let umsatzOhne = 0;
  for (const j of jahre) {
    nichtVerteilt += j.nichtVerteiltCent;
    ertragsteuer += j.ertragsteuerCent;
    ergebnis += j.jahresergebnisCent;
    umsatzOhne += j.umsatzOhneProjektCent;
    for (const p of j.projekte) {
      const s = summen.get(p.projektId) ?? { projektId: p.projektId, umsatzCent: 0, deckungsbeitragCent: 0, direkteKostenCent: 0, umlageCent: 0, ergebnisCent: 0, umlageAnteil: 0, kategorien: {} };
      s.umsatzCent += p.umsatzCent;
      s.deckungsbeitragCent += p.deckungsbeitragCent;
      s.direkteKostenCent += p.direkteKostenCent;
      s.umlageCent += p.umlageCent;
      s.ergebnisCent += p.ergebnisCent;
      for (const [k, w] of Object.entries(p.kategorien) as [Kategorie, KategorieWert][]) {
        const ziel = (s.kategorien[k] ??= { direktCent: 0, umlageCent: 0 });
        ziel.direktCent += w.direktCent;
        ziel.umlageCent += w.umlageCent;
      }
      summen.set(p.projektId, s);
    }
  }
  const projekte = [...summen.values()].sort((a, b) => a.projektId - b.projektId);
  const umlageGesamt = projekte.reduce((s, p) => s + p.umlageCent, 0);
  for (const p of projekte) p.umlageAnteil = umlageGesamt === 0 ? 0 : p.umlageCent / umlageGesamt;
  return { projekte, nichtVerteiltCent: nichtVerteilt, ertragsteuerCent: ertragsteuer, jahresergebnisCent: ergebnis, umsatzOhneProjektCent: umsatzOhne };
}
