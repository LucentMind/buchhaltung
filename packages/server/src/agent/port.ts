import { PortFehler, type AnhangInfo, type BuchhaltungsPort, type BuchungsSuche } from '@buchhaltung/agent';
import {
  AbschlussSchrittSchema, AnlageEingabeSchema, BuchungEingabeSchema, BuchungNichtAusgeglichenFehler, EinstellungenSchema, KontoEingabeSchema, RueckstellungEingabeSchema,
  StammdatenSchema, VorlageEingabeSchema, ZeilenFehler,
} from '@buchhaltung/shared';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ZodError } from 'zod';
import type { Dienste } from '../app';
import { naechsteBelegnummer } from '../dienste/belegnummer';
import { bilanz, guv, ustUebersicht } from '../dienste/auswertungen';
import { leseArtikelListe } from '../dienste/rechnung/artikel';
import { kundeAnlegen, leseKunden } from '../dienste/rechnung/kunden';
import { offenePosten } from '../dienste/rechnung/offenePosten';
import { leseEinstellungen, schreibeEinstellungen } from '../dienste/einstellungen';
import { fristenUebersicht, setzeFristStatus } from '../dienste/fristen';
import { erledigeKlaerung, leseKlaerung, zaehleOffeneKlaerungen } from '../dienste/klaerung';
import { kontoAendern, kontoAnlegen, leseKonten } from '../dienste/konten';
import { leseProjekte, sammelZuordnen } from '../dienste/projekte';
import { Projektauswertung } from '../dienste/projektauswertung';
import { leseProtokoll } from '../dienste/protokoll';
import { zaehlePruefungen } from '../dienste/pruefungen';
import { jahresergebnis, kontenblatt, kontostaende, saldenliste } from '../dienste/salden';
import { leseStammdaten, schreibeStammdaten } from '../dienste/stammdaten';
import { ustvaDetail } from '../dienste/ustva';
import { ustvaJahresuebersicht } from '../dienste/ustvaJahr';
import { aendereVorlage, parseVorlageAenderung, erstelleVorlage, holeVorlage, leseVorlagen, loescheVorlage } from '../dienste/vorlagen';
import { AppFehler } from '../fehler';
import { betroffeneJahre } from '../migration/ergebnisuebernahme';
import { datumBerlin } from '../zeit';
import type { AgentSpeicher } from './speicher';

/**
 * AppFehler, Zod-Fehler und Zeilenfehler der Dienste als PortFehler, damit das Agent-Paket keine Server-Typen kennt.
 * Alles andere (Programmfehler, Datenbankfehler) läuft unverändert durch; die Werkzeug-Hülle macht daraus INTERN.
 */
function uebersetze<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PortFehler) throw e;
    if (e instanceof ZodError) throw new PortFehler('VALIDIERUNG', 'Eingabe ungültig', 400, e.flatten());
    if (e instanceof AppFehler) throw new PortFehler(e.code, e.message, e.status, e.details);
    if (e instanceof ZeilenFehler) throw new PortFehler('VALIDIERUNG', e.message, 400);
    if (e instanceof BuchungNichtAusgeglichenFehler) throw new PortFehler('NICHT_AUSGEGLICHEN', e.message, 400);
    throw e;
  }
}

/** Port für eine Unterhaltung: kennt deren Anhänge und versieht Buchungs- und Belegaktionen mit der Protokoll-Begründung. */
export function erstellePort(dienste: Dienste, speicher: AgentSpeicher, unterhaltungId: number): BuchhaltungsPort {
  const { db } = dienste;
  const begruendung = `Assistent · Unterhaltung ${unterhaltungId}`;
  const heute = () => datumBerlin(dienste.jetzt());
  const anhaenge = (): AnhangInfo[] =>
    speicher.anhaenge(unterhaltungId).map((a) => ({ id: a.id, dateiname: a.dateiname, mime: a.mime, groesseBytes: a.groesseBytes, pfad: speicher.anhang(a.id).pfad, belegSha256: a.belegSha256 }));

  return {
    geschaeftsjahre: () => uebersetze(() => dienste.jahre.alle()),
    konten: (nurAktive) => uebersetze(() => leseKonten(db, nurAktive)),
    saldenliste: (jahr) => uebersetze(() => saldenliste(db, jahr)),
    kontenblatt: (jahr, konto) => uebersetze(() => kontenblatt(db, konto, jahr)),
    buchungenSuchen: (s: BuchungsSuche) => uebersetze(() => {
      const text = s.text?.trim().toLowerCase();
      const treffer = dienste.buchungen.liste({ jahr: s.jahr }).filter((b) =>
        (!text || b.text.toLowerCase().includes(text) || b.belegnummer.toLowerCase().includes(text) || (b.notiz ?? '').toLowerCase().includes(text))
        && (!s.konto || b.zeilen.some((z) => z.konto === s.konto))
        && (!s.von || b.datum >= s.von)
        && (!s.bis || b.datum <= s.bis)
        && (s.betragCent === undefined || b.zeilen.some((z) => z.betragCent === s.betragCent)),
      );
      // Neueste zuerst; die Liste der Dienste ist nach Datum und Belegnummer aufsteigend sortiert.
      return treffer.slice(-s.limit).reverse();
    }),
    buchung: (id) => uebersetze(() => dienste.buchungen.hole(id)),
    belegnummerVorschlag: (datum) => uebersetze(() => naechsteBelegnummer(db, dienste.jahre.sicherstellen(Number(datum.slice(0, 4))).id, datum)),
    dashboard: (jahr) => uebersetze(() => {
      const pruefungen = dienste.abschluss.pruefungen(jahr);
      return {
        jahr,
        kontostaende: kontostaende(db, `${jahr}-12-31`),
        ergebnisCent: jahresergebnis(db, jahr),
        offeneKlaerungen: zaehleOffeneKlaerungen(db, jahr),
        ...zaehlePruefungen(pruefungen),
        ergebnisuebernahmeJahre: betroffeneJahre(db).map((j) => j.jahr),
      };
    }),
    pruefungen: (jahr) => uebersetze(() => dienste.abschluss.pruefungen(jahr)),
    abschlussStatus: (jahr) => uebersetze(() => {
      // Bilanz und GuV liefert `auswertung` einzeln; hier würden sie das Ergebnis nur aufblähen.
      const { bilanz: _b, guv: _g, ...rest } = dienste.abschluss.status(jahr);
      return rest;
    }),
    auswertung: (jahr, art) => uebersetze(() => {
      switch (art) {
        case 'bilanz': return bilanz(db, jahr);
        case 'guv': return guv(db, jahr);
        case 'ust': return ustUebersicht(db, jahr);
        case 'anlagenspiegel': return dienste.anlagen.anlagenspiegel(jahr);
      }
    }),
    vorlagen: () => uebersetze(() => leseVorlagen(db)),
    anlagen: () => uebersetze(() => dienste.anlagen.liste()),
    afaPlan: (id, bis) => uebersetze(() => dienste.anlagen.plan(id, bis)),
    klaerungen: (status) => uebersetze(() => leseKlaerung(db, status)),
    fristen: (jahr) => uebersetze(() => fristenUebersicht(db, heute()).filter((f) => f.jahr === jahr)),
    ustva: (jahr, zeitraum) => uebersetze(() => {
      dienste.jahre.holeOderFehler(jahr);
      return zeitraum ? ustvaDetail(db, jahr, zeitraum, heute()) : ustvaJahresuebersicht(db, jahr, heute());
    }),
    protokoll: (jahr, limit) => uebersetze(() => leseProtokoll(db, jahr).slice(0, limit)),
    einstellungen: () => uebersetze(() => leseEinstellungen(db)),
    stammdaten: () => uebersetze(() => leseStammdaten(db)),
    rechnungen: (f) => uebersetze(() => dienste.rechnungen.liste(f)),
    rechnung: (id) => uebersetze(() => dienste.rechnungen.hole(id)),
    offenePosten: (stichtag) => uebersetze(() => offenePosten(db, { stichtag: stichtag ?? heute() })),
    kunden: () => uebersetze(() => leseKunden(db, true)),
    artikel: () => uebersetze(() => leseArtikelListe(db, true)),
    anhaenge: () => uebersetze(anhaenge),
    heute,

    buchungErstellen: (e) => uebersetze(() => {
      const eingabe = BuchungEingabeSchema.parse(e);
      let herkunft: 'manuell' | 'vorlage' = 'manuell';
      if (eingabe.art === 'einfach' && eingabe.vorlageId !== null) {
        // Wie die Route: eine unbekannte Vorlage-ID ist ein Fehler, keine stille manuelle Buchung.
        holeVorlage(db, eingabe.vorlageId);
        herkunft = 'vorlage';
      }
      return dienste.buchungen.erstellen(eingabe, herkunft, null, { begruendung });
    }),
    buchungAendern: (id, e) => uebersetze(() => dienste.buchungen.aendern(id, BuchungEingabeSchema.parse(e), begruendung)),
    buchungStornieren: (id, datum) => uebersetze(() => dienste.buchungen.stornieren(id, datum, begruendung)),
    buchungLoeschen: (id) => uebersetze(() => {
      dienste.buchungen.loeschen(id, begruendung);
      dienste.belege.verwaisteLoeschen();
    }),
    belegAnhaengen: (buchungId, anhangId) => uebersetze(() => {
      const a = speicher.anhang(anhangId);
      if (a.unterhaltungId !== unterhaltungId) throw new PortFehler('NICHT_GEFUNDEN', `Anhang ${anhangId} nicht gefunden`, 404);
      let daten: Buffer;
      try {
        daten = readFileSync(a.pfad);
      } catch (e) {
        if ((e as { code?: string }).code === 'ENOENT') throw new PortFehler('NICHT_GEFUNDEN', `Datei des Anhangs ${anhangId} fehlt`, 404);
        throw e;
      }
      const belege = dienste.belege.anhaengen(buchungId, a.dateiname, daten, begruendung);
      speicher.anhangAlsBeleg(anhangId, createHash('sha256').update(daten).digest('hex'));
      return belege;
    }),
    belegEntfernen: (buchungId, sha256) => uebersetze(() => dienste.belege.entfernen(buchungId, sha256, begruendung)),
    kontoAnlegen: (e) => uebersetze(() => kontoAnlegen(db, KontoEingabeSchema.parse(e))),
    kontoAendern: (nummer, e) => uebersetze(() => kontoAendern(db, nummer, KontoEingabeSchema.parse(e))),
    vorlageAnlegen: (e) => uebersetze(() => erstelleVorlage(db, VorlageEingabeSchema.parse(e))),
    vorlageAendern: (id, e) => uebersetze(() => aendereVorlage(db, id, parseVorlageAenderung(db, id, e))),
    vorlageLoeschen: (id) => uebersetze(() => loescheVorlage(db, id)),
    anlageAnlegen: (e) => uebersetze(() => dienste.anlagen.erstellen(AnlageEingabeSchema.parse(e))),
    anlageAendern: (id, e) => uebersetze(() => dienste.anlagen.aendern(id, AnlageEingabeSchema.parse(e))),
    anlageLoeschen: (id) => uebersetze(() => dienste.anlagen.loeschen(id)),
    klaerungErledigen: (id) => uebersetze(() => erledigeKlaerung(db, id)),
    abschlussSchrittErzeugen: (jahr, schritt) => uebersetze(() => {
      const b = dienste.abschluss.ausfuehren(jahr, AbschlussSchrittSchema.parse(schritt));
      dienste.belege.verwaisteLoeschen();
      return b;
    }),
    rueckstellungSetzen: (jahr, werte) => uebersetze(() => {
      const b = dienste.abschluss.rueckstellungUeberschreiben(jahr, RueckstellungEingabeSchema.parse(werte));
      dienste.belege.verwaisteLoeschen();
      return b;
    }),
    jahrAbschliessen: (jahr) => uebersetze(() => dienste.abschluss.abschliessen(jahr)),
    fristErledigt: (jahr, art, erledigtAm, notiz) => uebersetze(() => setzeFristStatus(db, jahr, art, erledigtAm, notiz)),
    einstellungenSchreiben: (e) => uebersetze(() => schreibeEinstellungen(db, EinstellungenSchema.parse(e))),
    stammdatenSchreiben: (teil) => uebersetze(() => schreibeStammdaten(db, StammdatenSchema.parse({ ...leseStammdaten(db), ...teil }), heute())),
    rechnungEntwurfAnlegen: (e) => uebersetze(() => dienste.rechnungen.entwurfAnlegen(e)),
    rechnungEntwurfAendern: (id, e) => uebersetze(() => {
      // entwurfErsetzen ersetzt alles: nicht übergebene Felder behalten den Stand des Entwurfs.
      const r = dienste.rechnungen.hole(id);
      const bisher = {
        kundeId: r.kundeId, betreff: r.betreff, rechnungsdatum: r.rechnungsdatum, leistungVon: r.leistungVon, leistungBis: r.leistungBis, preisart: r.preisart,
        projektId: r.projektId ?? null,
        format: r.format, kaeuferreferenz: r.kaeuferreferenz, kopftext: r.kopftext, fusstext: r.fusstext, zahlungstext: r.zahlungstext,
        positionen: r.positionen.map((p) => ({
          artikelId: p.artikelId, text: p.text, mengeMilli: p.mengeMilli, einheit: p.einheit, preisCent: p.preisCent, steuersatz: p.steuersatz,
          befreiungsgrund: p.befreiungsgrund, erloeskonto: p.erloeskonto,
        })),
      };
      const aenderung = Object.fromEntries(Object.entries((e ?? {}) as Record<string, unknown>).filter(([, v]) => v !== undefined));
      return dienste.rechnungen.entwurfErsetzen(id, { ...bisher, ...aenderung });
    }),
    projekte: () => uebersetze(() => leseProjekte(db)),
    projektauswertung: (jahr, modus, projektId) => uebersetze(() => {
      const a = new Projektauswertung(db, dienste.anlagen);
      return projektId === undefined ? a.vergleich(jahr, modus) : a.detail(projektId, jahr, modus);
    }),
    projektZuordnen: (buchungIds, projektId) => uebersetze(() => sammelZuordnen(db, { buchungIds, projektId }, 'agent')),
    kundeAnlegen: (e) => uebersetze(() => kundeAnlegen(db, e, Number(heute().slice(0, 4)))),
  };
}
