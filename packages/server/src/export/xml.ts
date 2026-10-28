const ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
/** In XML 1.0 unzulässige Steuerzeichen (U+0000–U+001F außer Tab, LF, CR). */
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
/** Maskiert die XML-Sonderzeichen und entfernt unzulässige Steuerzeichen. */
export const xmlEscape = (s: string): string => s.replace(STEUERZEICHEN, '').replace(/[&<>"']/g, (c) => ESCAPE[c]!);

type Attribute = Record<string, string | undefined>;
const attrText = (a: Attribute): string =>
  Object.entries(a)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${xmlEscape(v!)}"`)
    .join('');

/** Minimaler, zeilenweiser XML-Writer mit zwei Leerzeichen Einrückung; reicht für eine XBRL-Instanz. */
export class XmlWriter {
  private readonly zeilen: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  private tiefe = 0;

  private zeile(text: string): void {
    this.zeilen.push(`${'  '.repeat(this.tiefe)}${text}`);
  }

  oeffne(name: string, attribute: Attribute = {}): this {
    this.zeile(`<${name}${attrText(attribute)}>`);
    this.tiefe++;
    return this;
  }

  schliesse(name: string): this {
    this.tiefe--;
    this.zeile(`</${name}>`);
    return this;
  }

  /** Element mit Text; `null` erzeugt ein leeres Element. */
  element(name: string, attribute: Attribute, text: string | null): this {
    this.zeile(text === null ? `<${name}${attrText(attribute)}/>` : `<${name}${attrText(attribute)}>${xmlEscape(text)}</${name}>`);
    return this;
  }

  toString(): string {
    return `${this.zeilen.join('\n')}\n`;
  }
}
