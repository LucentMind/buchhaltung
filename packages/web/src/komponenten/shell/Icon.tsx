/** Linien-Icons (24er-Raster, Strichstärke 1,8), immer dekorativ: der Text daneben oder ein aria-label trägt die Bedeutung. */
const PFADE = {
  uebersicht: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 9h8V3h-8z',
  buchen: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  eingang: 'M3 13h5l1.5 3h5L16 13h5M5.5 5h13L21 13v6H3v-6z',
  bank: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z',
  konten: 'M4 6h16M4 12h16M4 18h10',
  anlagen: 'M3 7l9-4 9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4',
  auswertungen: 'M5 20V11M11 20V5M17 20v-7M3 20h18',
  projekte: 'M3 7h7l2 2h9v10H3z M8 13h8 M8 16h5',
  abschluss: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  fristen: 'M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  elster: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  rechnung: 'M6 2h9l5 5v15H6zM15 2v5h5M9 12h8M9 16h8M9 8h3',
  posten: 'M4 6h10M4 12h10M4 18h6M18 13v8M14 17h8',
  kunden: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  protokoll: 'M12 7v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  einstellungen: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  suche: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
  schloss: 'M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V7a4 4 0 0 1 8 0v4',
  warnung: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  fehler: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v6M12 16.5h.01',
  ok: 'M5 12l5 5 9-10',
  menue: 'M4 7h16M4 12h16M4 17h16',
  schliessen: 'M6 6l12 12M18 6L6 18',
  mehr: 'M5 12h.01M12 12h.01M19 12h.01',
  bueroklammer: 'M21 12l-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8',
  hochladen: 'M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  pfeilLinks: 'M15 6l-6 6 6 6',
  pfeilRechts: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  sonne: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  mond: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  bildschirm: 'M3 5h18v11H3zM8 20h8M12 16v4',
  storno: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  loeschen: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  herunterladen: 'M12 3v12M7 10l5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  assistent: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z',
  senden: 'M12 19V5M5 12l7-7 7 7',
  stopp: 'M7 7h10v10H7z',
} as const;

export type IconName = keyof typeof PFADE;

export function Icon({ name, groesse = 18 }: { name: IconName; groesse?: number }) {
  return (
    <svg aria-hidden="true" width={groesse} height={groesse} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'mehr' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" className="icon-svg">
      <path d={PFADE[name]} />
    </svg>
  );
}
