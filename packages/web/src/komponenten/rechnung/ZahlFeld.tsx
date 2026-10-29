import { useEffect, useState } from 'react';

/** Eingabefeld für Zahlen im deutschen Format: hält den getippten Text, meldet nur lesbare Werte und folgt Änderungen von außen (Artikelwahl, Entfernen einer Zeile). */
export function ZahlFeld({ label, wert, anzeige, lies, onWert }: { label: string; wert: number; anzeige: (n: number) => string; lies: (text: string) => number | null; onWert: (n: number) => void }) {
  const [text, setText] = useState(() => anzeige(wert));
  useEffect(() => {
    setText((alt) => (lies(alt) === wert ? alt : anzeige(wert)));
    // lies und anzeige sind je Feldart konstant
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wert]);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = lies(e.target.value);
        if (n !== null) onWert(n);
      }}
      onBlur={() => setText(anzeige(wert))}
    />
  );
}
