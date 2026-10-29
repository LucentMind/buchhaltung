import { bestaetigungFuer, type ArchivInfo, type ArchivPruefung, type Manifest, type PruefErgebnis, type SicherungAnlass, type SicherungLauf, type SicherungStatus, type WiederherstellungVorschau } from '@buchhaltung/shared';
import { randomBytes } from 'node:crypto';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Db } from '../db/connect';
import { AppFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { datumBerlin } from '../zeit';
import { ArchivFehler, entpacke, leseKennzahlen, leseManifest } from './archiv';
import { zuLoeschen } from './aufbewahrung';
import { freierArchivName, leseArchivName } from './namen';
import { pruefeDaten } from './pruefung';
import { erstelleArchiv, sicherheitssicherungAnlegen, type SicherheitsAnlass, type SicherungsKontext } from './sichern';
import { leseStatusDatei, schreibeStatusDatei, type StatusDatei } from './status';
import { pruefeEntpackt, spieleEin } from './wiederherstellen';

const TAG_MS = 86_400_000;
const STUNDE_MS = 3_600_000;

export interface DatensicherungOptionen {
  db: Db;
  datenOrdner: string;
  /** Pfad der laufenden DB-Datei; ohne (In-Memory-DB) ist Wiederherstellen gesperrt. */
  dbPfad: string | null;
  /** Dateiname der DB im Archiv. */
  dbDatei: string;
  jetzt: () => number;
  /** Beendet laufende Assistenten-Sitzungen vor dem Wiederherstellen. */
  beendeAssistent: () => void;
  /** Nach einem eingespielten Stand (Wiederherstellung oder Rückfall), z. B. Entsperrungen der Jahre aufheben. */
  nachEinspielen: () => void;
}

/** Liegt `innen` in `aussen` oder ist es derselbe Ordner? */
function liegtIn(innen: string, aussen: string): boolean {
  const r = relative(resolve(aussen), resolve(innen));
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}

const zielVorhanden = (pfad: string): boolean => {
  try {
    return statSync(pfad).isDirectory();
  } catch {
    return false;
  }
};

/** Schreibprobe mit einer Testdatei; zuverlässiger als accessSync unter Windows. */
function schreibbar(pfad: string): boolean {
  const probe = join(pfad, `.buchhaltung-schreibtest-${randomBytes(4).toString('hex')}`);
  try {
    writeFileSync(probe, '');
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

const wartungFehler = (): AppFehler => new AppFehler('WARTUNG', 'Wiederherstellung läuft, bitte kurz warten', 503);

/** Texte der nicht rückgängig gemachten Schritte eines gescheiterten Einspielens (sie sagen, wo Daten liegen). */
function rueckgaengigTexte(e: unknown): string {
  const liste = (e as { rueckgaengigFehler?: Array<{ text: string }> }).rueckgaengigFehler;
  return liste?.length ? ` [${liste.map((r) => r.text).join('; ')}]` : '';
}

/**
 * Übersetzt einen Fehler eines Sicherungslaufs. Fehlende Datei oder fehlende Rechte gelten nur als „Zielordner nicht
 * erreichbar“, wenn der betroffene Pfad im Zielordner liegt; im Datenordner ist es ein allgemeiner Sicherungsfehler.
 */
export function alsAppFehler(e: unknown, ziel: string | null): AppFehler {
  if (e instanceof AppFehler) return e;
  const { code, path, dest } = e as NodeJS.ErrnoException & { dest?: string };
  const text = (e as Error).message;
  if (code === 'ENOSPC') return new AppFehler('ZIEL_VOLL', 'Im Zielordner ist nicht genug Platz', 507);
  const imZiel = ziel !== null && [path, dest].some((p) => typeof p === 'string' && liegtIn(p, ziel));
  if ((code === 'ENOENT' || code === 'EACCES' || code === 'EPERM') && imZiel) return new AppFehler('ZIEL_NICHT_ERREICHBAR', `Zielordner nicht erreichbar: ${text}`, 409);
  return new AppFehler('SICHERUNG_FEHLGESCHLAGEN', `Sicherung fehlgeschlagen: ${text}`, 500);
}

interface Vorbereitung {
  ordner: string;
  neu: string;
  manifest: Manifest;
  vorschau: WiederherstellungVorschau;
}

export class Datensicherung {
  protected datei: StatusDatei;
  /** Kette aller Läufe: Sicherungen laufen nie parallel. */
  protected kette: Promise<unknown> = Promise.resolve();
  private autoVorgemerkt = false;
  private laeuft = false;
  protected wartungAn = false;
  private pruefung: PruefErgebnis | null = null;
  private schreibTimer: NodeJS.Timeout | null = null;
  private readonly vorbereitungen = new Map<string, Vorbereitung>();
  /** Einspielen einer entpackten Sicherung; in Tests ersetzbar. */
  einspielen: typeof spieleEin = spieleEin;
  /** Entfernt den Vorbereitungsordner nach Erfolg; best-effort, in Tests ersetzbar. */
  ordnerLoeschen: (pfad: string) => void = (pfad) => rmSync(pfad, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  /** Löscht eine Datei im Zielordner (Aufbewahrung, Temp-Reste); in Tests ersetzbar. */
  dateiLoeschen: (pfad: string) => void = (pfad) => rmSync(pfad, { force: true });

  constructor(protected readonly opt: DatensicherungOptionen) {
    this.datei = leseStatusDatei(opt.datenOrdner, opt.jetzt());
  }

  get wartung(): boolean {
    return this.wartungAn;
  }

  protected get kontext(): SicherungsKontext {
    return { db: this.opt.db, datenOrdner: this.opt.datenOrdner, dbDatei: this.opt.dbDatei, jetzt: this.opt.jetzt };
  }

  protected iso(): string {
    return new Date(this.opt.jetzt()).toISOString();
  }

  status(): SicherungStatus {
    const z = this.datei.zielordner;
    return {
      zielordner: z,
      zielErreichbar: z !== null && zielVorhanden(z),
      letzteSicherung: this.datei.letzteSicherung,
      letzterFehler: this.datei.letzterFehler,
      letzteAenderung: this.datei.letzteAenderung,
      laeuft: this.laeuft,
      wartung: this.wartungAn,
      pruefung: this.pruefung,
      wiederherstellungen: this.datei.wiederherstellungen,
    };
  }

  zielordnerSetzen(eingabe: string): SicherungStatus {
    const pfad = eingabe.trim();
    if (pfad === '') {
      this.datei = { ...this.datei, zielordner: null };
    } else {
      if (!isAbsolute(pfad)) throw new ValidierungsFehler('Bitte einen absoluten Pfad angeben, z. B. E:\\Sicherung\\Buchhaltung');
      if (!zielVorhanden(pfad)) throw new ValidierungsFehler(`Ordner ${pfad} existiert nicht`);
      if (liegtIn(pfad, this.opt.datenOrdner) || liegtIn(this.opt.datenOrdner, pfad)) throw new ValidierungsFehler('Der Zielordner darf nicht im Datenordner liegen und ihn nicht enthalten');
      if (!schreibbar(pfad)) throw new ValidierungsFehler(`In ${pfad} kann nicht geschrieben werden`);
      this.datei = { ...this.datei, zielordner: resolve(pfad) };
    }
    this.speichernSofort();
    return this.status();
  }

  /** Vom onResponse-Hook: eine schreibende Anfrage war erfolgreich. Geschrieben wird höchstens einmal je Sekunde. */
  aenderungMerken(): void {
    this.datei = { ...this.datei, letzteAenderung: this.iso() };
    if (this.schreibTimer) return;
    this.schreibTimer = setTimeout(() => {
      this.schreibTimer = null;
      try {
        this.speichernSofort();
      } catch {
        // Datenordner weg (etwa am Ende eines Tests); der Stand wird beim nächsten Schreiben nachgeholt.
      }
    }, 1000);
    this.schreibTimer.unref();
  }

  protected speichernSofort(): void {
    if (this.schreibTimer) {
      clearTimeout(this.schreibTimer);
      this.schreibTimer = null;
    }
    schreibeStatusDatei(this.opt.datenOrdner, this.datei);
  }

  /** Beim Schließen der App: ausstehenden Stand schreiben. */
  schliessen(): void {
    if (!this.schreibTimer) return;
    try {
      this.speichernSofort();
    } catch {
      // siehe aenderungMerken
    }
  }

  geaendertSeitSicherung(): boolean {
    const { letzteAenderung, letzteSicherung } = this.datei;
    return letzteAenderung !== null && (letzteSicherung === null || letzteAenderung > letzteSicherung.zeitpunkt);
  }

  protected inKette<T>(f: () => Promise<T>): Promise<T> {
    const p = this.kette.then(f);
    this.kette = p.catch(() => undefined);
    return p;
  }

  /** Wartet, bis keine Sicherung mehr läuft oder vorgemerkt ist. */
  async leerlauf(): Promise<void> {
    await this.kette;
  }

  /** Knopf „Jetzt sichern“: läuft auch ohne Änderung; während eines Laufs startet er danach. */
  sichern(anlass: SicherungAnlass = 'manuell'): Promise<SicherungLauf> {
    if (this.wartungAn) return Promise.reject(wartungFehler());
    return this.inKette(() => this.laufe(anlass));
  }

  /** Automatischer Auslöser: nur mit Zielordner und Änderung seit der letzten Sicherung; höchstens ein Lauf vorgemerkt. */
  anstossen(anlass: SicherungAnlass): void {
    if (this.wartungAn || !this.datei.zielordner || this.autoVorgemerkt || !this.geaendertSeitSicherung()) return;
    this.autoVorgemerkt = true;
    this.inKette(async () => {
      this.autoVorgemerkt = false;
      if (this.geaendertSeitSicherung()) await this.laufe(anlass);
    }).catch(() => undefined);
  }

  private async laufe(anlass: SicherungAnlass): Promise<SicherungLauf> {
    const beginn = this.opt.jetzt();
    this.laeuft = true;
    try {
      const ziel = this.datei.zielordner;
      if (!ziel) throw new AppFehler('KEIN_ZIEL', 'Kein Zielordner eingerichtet', 409);
      if (!zielVorhanden(ziel)) throw new AppFehler('ZIEL_NICHT_ERREICHBAR', `Zielordner ${ziel} ist nicht erreichbar`, 409);
      const name = freierArchivName(ziel, beginn);
      const manifest = await erstelleArchiv(this.kontext, join(ziel, name), anlass);
      this.aufbewahren(ziel);
      const lauf: SicherungLauf = { zeitpunkt: new Date(beginn).toISOString(), datei: name, anlass, befunde: manifest.pruefung.befunde };
      this.datei = { ...this.datei, letzteSicherung: lauf, letzterFehler: null };
      this.pruefung = { zeitpunkt: lauf.zeitpunkt, art: 'voll', befunde: lauf.befunde };
      this.speichernSofort();
      return lauf;
    } catch (e) {
      const fehler = alsAppFehler(e, this.datei.zielordner);
      this.datei = { ...this.datei, letzterFehler: { zeitpunkt: new Date(beginn).toISOString(), anlass, nachricht: fehler.message } };
      this.speichernSofort();
      throw fehler;
    } finally {
      this.laeuft = false;
    }
  }

  /** Temp-Archive im Ziel, älter als einen Tag; best effort, je Datei. */
  private zielTmpAufraeumen(ziel: string): void {
    const jetzt = this.opt.jetzt();
    for (const name of readdirSync(ziel)) {
      if (!/^\.buchhaltung-.*\.zip\.tmp$/.test(name)) continue;
      const p = join(ziel, name);
      try {
        if (jetzt - statSync(p).mtimeMs > TAG_MS) this.dateiLoeschen(p);
      } catch {
        // gesperrt oder schon weg: der nächste Lauf versucht es erneut
      }
    }
  }

  /** Aufbewahrung und Temp-Reste nach erfolgreichem Schreiben; best effort, ein Fehler macht die Sicherung nicht ungültig. */
  private aufbewahren(ziel: string): void {
    try {
      for (const name of zuLoeschen(readdirSync(ziel), this.opt.jetzt())) {
        try {
          this.dateiLoeschen(join(ziel, name));
        } catch {
          // gesperrt (Synchronisierungsdienst, Virenscanner): beim nächsten Lauf erneut
        }
      }
      this.zielTmpAufraeumen(ziel);
    } catch {
      // Ziel nach dem Schreiben nicht mehr lesbar: die Sicherung selbst liegt bereits vollständig dort.
    }
  }

  /** Beim Beenden des Servers: Sicherung ins Ziel, wenn seit der letzten etwas geändert wurde; höchstens `zeitlimitMs`. */
  async beimHerunterfahren(zeitlimitMs = 20_000): Promise<void> {
    this.speichernSofort();
    if (this.wartungAn || !this.datei.zielordner || !this.geaendertSeitSicherung()) return;
    let timer: NodeJS.Timeout | undefined;
    const lauf = this.sichern('herunterfahren').then(() => 'fertig' as const, () => 'fehler' as const);
    const frist = new Promise<'zeit'>((r) => {
      timer = setTimeout(() => r('zeit'), zeitlimitMs);
    });
    const ergebnis = await Promise.race([lauf, frist]);
    clearTimeout(timer);
    if (ergebnis === 'zeit') {
      this.datei = { ...this.datei, letzterFehler: { zeitpunkt: this.iso(), anlass: 'herunterfahren', nachricht: 'Zeitlimit beim Herunterfahren überschritten' } };
      this.speichernSofort();
    }
  }

  /** Vor riskanten Schritten; liefert den Pfad relativ zum Datenordner. Scheitert sie, darf der Schritt nicht laufen. */
  sicherheitssicherung(anlass: SicherheitsAnlass): Promise<string> {
    if (this.wartungAn) return Promise.reject(wartungFehler());
    return this.inKette(async () => {
      try {
        return await this.sicherheitssicherungJetzt(anlass);
      } catch (e) {
        throw new AppFehler('SICHERHEITSSICHERUNG', `Sicherheitssicherung fehlgeschlagen (${(e as Error).message}); es wurde nichts geändert`, 500);
      }
    });
  }

  /** Lokal in sicherungen/, zusätzlich eine Kopie ins Ziel, wenn es erreichbar ist (die Kopie ist ein Zusatz). */
  protected async sicherheitssicherungJetzt(anlass: SicherheitsAnlass): Promise<string> {
    const { relativ } = await sicherheitssicherungAnlegen(this.kontext, anlass);
    const ziel = this.datei.zielordner;
    if (ziel && zielVorhanden(ziel)) {
      try {
        const name = freierArchivName(ziel, this.opt.jetzt());
        const tmp = join(ziel, `.${name}.tmp`);
        copyFileSync(join(this.opt.datenOrdner, ...relativ.split('/')), tmp);
        renameSync(tmp, join(ziel, name));
        this.aufbewahren(ziel);
      } catch {
        // lokal liegt die Sicherheitssicherung sicher
      }
    }
    return relativ;
  }

  pruefen(): PruefErgebnis {
    this.pruefung = { zeitpunkt: this.iso(), art: 'voll', befunde: pruefeDaten(this.opt.db, join(this.opt.datenOrdner, 'belege'), 'voll') };
    return this.pruefung;
  }

  /** Beim Serverstart: quick_check und fehlende Belegdateien, ohne Hashen. */
  startpruefung(): PruefErgebnis {
    this.pruefung = { zeitpunkt: this.iso(), art: 'start', befunde: pruefeDaten(this.opt.db, join(this.opt.datenOrdner, 'belege'), 'schnell') };
    return this.pruefung;
  }

  /** Verwaiste Belegdateien und Temp-Reste älter als eine Stunde entfernen, danach neu prüfen. */
  verwaisteEntfernen(belege: { verwaisteLoeschen(): number }): { entfernt: number } {
    let entfernt = belege.verwaisteLoeschen();
    const ordner = join(this.opt.datenOrdner, 'belege');
    if (existsSync(ordner)) {
      for (const name of readdirSync(ordner)) {
        const p = join(ordner, name);
        if (name.includes('.tmp-') && this.opt.jetzt() - statSync(p).mtimeMs > STUNDE_MS) {
          rmSync(p, { force: true });
          entfernt++;
        }
      }
    }
    this.pruefen();
    return { entfernt };
  }

  async archive(): Promise<ArchivInfo[]> {
    const ziel = this.datei.zielordner;
    if (!ziel || !zielVorhanden(ziel)) return [];
    const liste = readdirSync(ziel)
      .flatMap((n) => {
        const a = leseArchivName(n);
        return a ? [a] : [];
      })
      .sort((a, b) => b.schluessel.localeCompare(a.schluessel));
    const infos: ArchivInfo[] = [];
    for (const a of liste) {
      const pfad = join(ziel, a.name);
      let bytes: number;
      try {
        bytes = statSync(pfad).size;
      } catch (e) {
        // Inzwischen verschwunden (Aufbewahrung, Synchronisierung): nicht auflisten.
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw e;
      }
      try {
        const m = await leseManifest(pfad);
        infos.push({ name: a.name, bytes, lesbar: true, erstellt: m.erstellt, anlass: m.anlass, jahre: m.jahre, belege: m.belege, pruefungOk: m.pruefung.ok });
      } catch {
        infos.push({ name: a.name, bytes, lesbar: false, erstellt: null, anlass: null, jahre: [], belege: null, pruefungOk: null });
      }
    }
    return infos;
  }

  /** Pfad eines Archivs im Zielordner; nur Namen nach dem Muster, sonst 404. */
  protected archivPfad(name: string): string {
    const ziel = this.datei.zielordner;
    if (!ziel || !leseArchivName(name) || !existsSync(join(ziel, name))) throw new NichtGefundenFehler(`Sicherung ${name}`);
    return join(ziel, name);
  }

  /** Entpackt in einen Temp-Ordner und prüft wie vor dem Wiederherstellen, ohne etwas zu ändern. */
  async archivPruefen(name: string): Promise<ArchivPruefung> {
    const pfad = this.archivPfad(name);
    const ordner = join(this.opt.datenOrdner, '.wiederherstellung', `pruefung-${randomBytes(4).toString('hex')}`);
    try {
      const manifest = await entpacke(pfad, ordner);
      return { name, ...pruefeEntpackt(ordner, manifest, this.opt.db) };
    } catch (e) {
      if (e instanceof ArchivFehler) return { name, befunde: [], sperrgrund: e.message };
      throw e;
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  }

  async vorbereitenAusZiel(name: string): Promise<WiederherstellungVorschau> {
    return this.vorbereiten(randomBytes(8).toString('hex'), this.archivPfad(name), name);
  }

  /**
   * Hochgeladenes Archiv direkt auf die Platte, dann wie aus dem Ziel. `abgeschnitten` meldet nach dem Schreiben,
   * ob der Upload die Größengrenze überschritten hat (der Multipart-Parser kürzt dann stillschweigend).
   */
  async vorbereitenAusUpload(strom: Readable, dateiname: string, abgeschnitten: () => boolean = () => false): Promise<WiederherstellungVorschau> {
    const id = randomBytes(8).toString('hex');
    const ordner = join(this.opt.datenOrdner, '.wiederherstellung', id);
    mkdirSync(ordner, { recursive: true });
    const zip = join(ordner, 'upload.zip');
    try {
      await pipeline(strom, createWriteStream(zip));
      if (abgeschnitten()) throw new AppFehler('DATEI_ZU_GROSS', 'Die Datei ist größer als 2 GB', 413);
    } catch (e) {
      rmSync(ordner, { recursive: true, force: true });
      throw e;
    }
    return this.vorbereiten(id, zip, basename(dateiname) || 'upload.zip');
  }

  private async vorbereiten(id: string, zip: string, quelle: string): Promise<WiederherstellungVorschau> {
    if (this.wartungAn) throw wartungFehler();
    const ordner = join(this.opt.datenOrdner, '.wiederherstellung', id);
    const neu = join(ordner, 'neu');
    try {
      const manifest = await entpacke(zip, neu);
      const { befunde, sperrgrund } = pruefeEntpackt(neu, manifest, this.opt.db);
      const k = leseKennzahlen(this.opt.db);
      const aktuell = { firma: k.firma, jahre: k.jahre, belege: k.belege, letzteAenderung: k.letzteAenderung };
      const erstelltDatum = datumBerlin(manifest.erstellt);
      const warnungen: string[] = [];
      if (aktuell.letzteAenderung && (!manifest.letzteAenderung || aktuell.letzteAenderung > manifest.letzteAenderung)) warnungen.push(`Änderungen seit ${bestaetigungFuer(erstelltDatum)} gehen verloren.`);
      if (manifest.firma && aktuell.firma && manifest.firma !== aktuell.firma) warnungen.push(`Die Firma in der Sicherung („${manifest.firma}“) weicht vom aktuellen Stand („${aktuell.firma}“) ab.`);
      if (befunde.some((b) => b.schwere === 'fehler')) warnungen.push('Die Sicherung enthält Prüfbefunde.');
      const vorschau: WiederherstellungVorschau = {
        id,
        quelle,
        erstellt: manifest.erstellt,
        erstelltDatum,
        anlass: manifest.anlass,
        archiv: { firma: manifest.firma, jahre: manifest.jahre, belege: manifest.belege, letzteAenderung: manifest.letzteAenderung },
        aktuell,
        befunde,
        warnungen,
        sperrgrund: sperrgrund ?? (this.opt.dbPfad ? null : 'Ohne Datenbankdatei (In-Memory) ist kein Wiederherstellen möglich.'),
      };
      this.vorbereitungen.set(id, { ordner, neu, manifest, vorschau });
      return vorschau;
    } catch (e) {
      rmSync(ordner, { recursive: true, force: true });
      throw e;
    }
  }

  verwerfen(id: string): void {
    if (this.wartungAn) throw wartungFehler();
    const v = this.vorbereitungen.get(id);
    if (!v) throw new NichtGefundenFehler(`Wiederherstellung ${id}`);
    rmSync(v.ordner, { recursive: true, force: true });
    this.vorbereitungen.delete(id);
  }

  /**
   * Wartungsmodus, laufende Sicherung abwarten, Assistent beenden, Sicherheitssicherung, einspielen. Scheitert das
   * Einspielen, wird die Sicherheitssicherung eingespielt (außer es wurde nachweislich nichts geändert); scheitert
   * auch das, bleibt der Wartungsmodus an.
   */
  async ausfuehren(id: string, bestaetigung: string): Promise<SicherungStatus> {
    const v = this.vorbereitungen.get(id);
    if (!v) throw new NichtGefundenFehler(`Wiederherstellung ${id}`);
    if (v.vorschau.sperrgrund || !this.opt.dbPfad) throw new AppFehler('WIEDERHERSTELLUNG_GESPERRT', v.vorschau.sperrgrund ?? 'Wiederherstellen ist gesperrt', 409);
    const erwartet = bestaetigungFuer(v.vorschau.erstelltDatum);
    if (bestaetigung.trim() !== erwartet) throw new AppFehler('BESTAETIGUNG', `Zur Bestätigung das Datum der Sicherung (${erwartet}) eintippen`, 400);
    if (this.wartungAn) throw wartungFehler();
    const einspielen = { db: this.opt.db, datenOrdner: this.opt.datenOrdner, dbPfad: this.opt.dbPfad };
    this.wartungAn = true;
    let wartungHalten = false;
    try {
      await this.kette;
      this.opt.beendeAssistent();
      let sicher: string;
      try {
        sicher = await this.sicherheitssicherungJetzt('vor_wiederherstellung');
      } catch (e) {
        throw new AppFehler('SICHERHEITSSICHERUNG', `Sicherheitssicherung fehlgeschlagen (${(e as Error).message}); es wurde nichts geändert`, 500);
      }
      try {
        await this.einspielen(einspielen, v.neu, v.manifest.datenbankDatei, join(v.ordner, 'alt'));
      } catch (fehler) {
        // Der Ordner bleibt liegen (kann noch Daten enthalten), die Vorbereitung gilt aber als verbraucht: neu vorbereiten.
        this.vorbereitungen.delete(id);
        // Nachweislich nichts geändert: kein Rückfall nötig (er wäre selbst ein Risiko).
        if ((fehler as { nichtsGeaendert?: boolean }).nichtsGeaendert) {
          throw new AppFehler('WIEDERHERSTELLUNG_FEHLGESCHLAGEN', `Wiederherstellung fehlgeschlagen (${(fehler as Error).message}); es wurde nichts geändert.`, 500);
        }
        try {
          const rueck = join(v.ordner, `rueckfall-${randomBytes(4).toString('hex')}`);
          const m = await entpacke(join(this.opt.datenOrdner, ...sicher.split('/')), join(rueck, 'neu'));
          await this.einspielen(einspielen, join(rueck, 'neu'), m.datenbankDatei, join(rueck, 'alt'));
          this.opt.nachEinspielen();
        } catch (fehler2) {
          wartungHalten = true;
          const nachricht = `Wiederherstellung fehlgeschlagen (${(fehler as Error).message}${rueckgaengigTexte(fehler)}) und Rückfall fehlgeschlagen (${(fehler2 as Error).message}${rueckgaengigTexte(fehler2)}). Daten ggf. in .wiederherstellung/${id}. Server stoppen und nach README „Notweg“ aus ${sicher} wiederherstellen.`;
          this.datei = { ...this.datei, letzterFehler: { zeitpunkt: this.iso(), anlass: 'vor_wiederherstellung', nachricht } };
          this.speichernSofort();
          throw new AppFehler('WIEDERHERSTELLUNG_FEHLGESCHLAGEN', nachricht, 500);
        }
        throw new AppFehler('WIEDERHERSTELLUNG_FEHLGESCHLAGEN', `Wiederherstellung fehlgeschlagen (${(fehler as Error).message}); der vorherige Stand ist wieder eingespielt.`, 500);
      }
      this.vorbereitungen.delete(id);
      this.pruefung = null;
      this.opt.nachEinspielen();
      const jetzt = this.iso();
      this.datei = {
        ...this.datei,
        letzteAenderung: jetzt,
        wiederherstellungen: [...this.datei.wiederherstellungen, { zeitpunkt: jetzt, quelle: v.vorschau.quelle, quelleErstellt: v.vorschau.erstellt, sicherheitssicherung: sicher }],
      };
      this.speichernSofort();
      try {
        this.ordnerLoeschen(v.ordner);
      } catch {
        // aufraeumen() beim nächsten Start
      }
    } finally {
      if (!wartungHalten) this.wartungAn = false;
    }
    return this.status();
  }

  /**
   * Beim Serverstart: Schnappschuss-Reste und Wiederherstellungsordner älter als einen Tag, alte Temp-Archive im Ziel.
   * Best effort: gesperrte Dateien (Windows) oder ein unerreichbares Ziel dürfen den Start nicht verhindern.
   */
  aufraeumen(): void {
    const jetzt = this.opt.jetzt();
    const versuche = (ordner: string, nurAlte: boolean): void => {
      let namen: string[];
      try {
        namen = existsSync(ordner) ? readdirSync(ordner) : [];
      } catch {
        return;
      }
      for (const name of namen) {
        const p = join(ordner, name);
        try {
          if (!nurAlte || jetzt - statSync(p).mtimeMs > TAG_MS) this.ordnerLoeschen(p);
        } catch {
          // Rest bleibt liegen; der nächste Start versucht es erneut.
        }
      }
    };
    versuche(join(this.opt.datenOrdner, '.sicherung-tmp'), false);
    versuche(join(this.opt.datenOrdner, '.wiederherstellung'), true);
    try {
      const ziel = this.datei.zielordner;
      if (ziel && zielVorhanden(ziel)) this.zielTmpAufraeumen(ziel);
    } catch {
      // Ziel nicht erreichbar oder Datei gesperrt: kein Grund, den Start abzubrechen.
    }
  }
}
