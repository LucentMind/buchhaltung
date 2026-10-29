/** Ersetzt {name} durch werte[name]; unbekannte Platzhalter bleiben stehen. */
export const ersetzePlatzhalter = (text: string, werte: Record<string, string>): string =>
  text.replace(/\{([a-z_]+)\}/g, (ganz, name: string) => werte[name] ?? ganz);
