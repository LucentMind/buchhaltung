export const SEITEN_ROUTEN: Record<string, string> = {
  Dashboard: '/', Buchen: '/buchen', Rechnungen: '/rechnungen', 'Offene Posten': '/offene-posten', 'Kunden & Artikel': '/kunden-artikel', 'Bank-Import': '/bank-import', Konten: '/konten', Anlagen: '/anlagen', Auswertungen: '/auswertungen', Projekte: '/projekte',
  Abschluss: '/abschluss', Exporte: '/exporte', ELSTER: '/elster', Protokoll: '/protokoll', Einstellungen: '/einstellungen',
};

/**
 * Verweise des Assistenten in Markdown-Links; schon verlinkte `[…](…)` bleiben unverändert. Es entstehen nur interne Routen.
 * Der Linktext behält das Substantiv („Seite Abschluss“), weil der Assistent den Verweis wie ein Wort in den Satz stellt.
 */
export function verweiseZuLinks(text: string): string {
  return text
    .replace(/\[Buchung (\d+)\](?!\()/g, (_, id: string) => `[Buchung ${id}](/buchen?beleg=${id})`)
    .replace(/\[Konto (\d{4})\](?!\()/g, (_, nr: string) => `[Konto ${nr}](/konten?konto=${nr})`)
    .replace(/\[Seite ([^\]]+)\](?!\()/g, (ganz: string, name: string) => (Object.hasOwn(SEITEN_ROUTEN, name) ? `[Seite ${name}](${SEITEN_ROUTEN[name]})` : ganz));
}
