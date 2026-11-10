import type { IconName } from './Icon';
import type { NavZaehler } from './navZaehler';

export interface NavZiel { pfad: string; name: string; icon: IconName; zaehler?: keyof NavZaehler }
export interface NavGruppe { name: string | null; ziele: NavZiel[] }

/** Gruppiert nach Arbeitsrhythmus: laufend, Bücher, Jahresabschluss, System. */
export const NAVIGATION: NavGruppe[] = [
  { name: null, ziele: [{ pfad: '/', name: 'Übersicht', icon: 'uebersicht' }] },
  { name: 'Laufend', ziele: [{ pfad: '/buchen', name: 'Buchen & Journal', icon: 'buchen' }, { pfad: '/rechnungen', name: 'Rechnungen', icon: 'rechnung' }, { pfad: '/offene-posten', name: 'Offene Posten', icon: 'posten', zaehler: 'ueberfaellig' }, { pfad: '/belegeingang', name: 'Belegeingang', icon: 'eingang', zaehler: 'belege' }, { pfad: '/bank-import', name: 'Bank-Import', icon: 'bank', zaehler: 'klaerungen' }, { pfad: '/voranmeldung', name: 'USt-Voranmeldung', icon: 'elster' }] },
  { name: 'Bücher', ziele: [{ pfad: '/kunden-artikel', name: 'Kunden & Artikel', icon: 'kunden' }, { pfad: '/konten', name: 'Konten', icon: 'konten' }, { pfad: '/anlagen', name: 'Anlagen', icon: 'anlagen' }, { pfad: '/auswertungen', name: 'Auswertungen', icon: 'auswertungen' }, { pfad: '/projekte', name: 'Projekte', icon: 'projekte' }] },
  { name: 'Jahresabschluss', ziele: [{ pfad: '/abschluss', name: 'Abschluss', icon: 'abschluss', zaehler: 'fehler' }, { pfad: '/exporte', name: 'Fristen & Exporte', icon: 'fristen', zaehler: 'fristen' }, { pfad: '/elster', name: 'ELSTER-Anleitung', icon: 'elster' }] },
  { name: 'System', ziele: [{ pfad: '/protokoll', name: 'Protokoll', icon: 'protokoll' }, { pfad: '/einstellungen', name: 'Einstellungen', icon: 'einstellungen' }] },
];

export const ZAEHLER_TEXT: Record<keyof NavZaehler, string> = { fehler: 'Fehler', fristen: 'überfällig', klaerungen: 'offene Klärungen', belege: 'Belege im Eingang', ueberfaellig: 'überfällige Rechnungen' };
