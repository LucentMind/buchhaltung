import { formatEuro } from '@buchhaltung/shared';

export function Betrag({ cent, className }: { cent: number; className?: string }) {
  return <span className={`betrag ${cent < 0 ? 'negativ' : ''} ${className ?? ''}`.trim()}>{formatEuro(cent)}</span>;
}
