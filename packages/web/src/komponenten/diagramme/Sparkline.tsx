/** Mini-Verlauf ohne Achsen für Kennzahl-Kacheln. */
export function Sparkline({ werte, label }: { werte: number[]; label: string }) {
  if (werte.length < 2) return null;
  const min = Math.min(...werte);
  const max = Math.max(...werte);
  const spanne = max - min || 1;
  const punkte = werte.map((w, i) => `${((i / (werte.length - 1)) * 200).toFixed(1)},${(2 + ((max - w) / spanne) * 32).toFixed(1)}`).join(' ');
  return (
    <svg role="img" aria-label={label} viewBox="0 0 200 36" preserveAspectRatio="none" className="sparkline">
      <polyline points={punkte} />
    </svg>
  );
}
