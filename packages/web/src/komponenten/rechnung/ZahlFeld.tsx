import { useEffect, useState } from 'react';
import type { EingabeProps } from '../ui/Feld';

/**
 * Eingabefeld für Zahlen im deutschen Format: hält den getippten Text und folgt Änderungen von außen (Artikelwahl, Entfernen einer Zeile).
 * Unlesbarer Text bleibt stehen und wird als NaN gemeldet, damit das Formular ihn am Feld beanstandet, statt den alten Wert still zu behalten.
 */
export function ZahlFeld({ label, wert, anzeige, lies, onWert, eingabe }: { label: string; wert: number; anzeige: (n: number) => string; lies: (text: string) => number | null; onWert: (n: number) => void; eingabe?: EingabeProps }) {
  const [text, setText] = useState(() => anzeige(wert));
  useEffect(() => {
    setText((alt) => (Number.isNaN(wert) || lies(alt) === wert ? alt : anzeige(wert)));
    // lies und anzeige sind je Feldart konstant
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wert]);
  return (
    <input
      {...eingabe}
      aria-label={label}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onWert(lies(e.target.value) ?? Number.NaN);
      }}
      onBlur={(e) => {
        if (!Number.isNaN(wert)) setText(anzeige(wert));
        eingabe?.onBlur(e);
      }}
    />
  );
}
