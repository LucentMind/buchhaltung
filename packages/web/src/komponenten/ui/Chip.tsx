import type { ReactNode } from 'react';
import type { Ton } from '../anzeige';
import { Icon, type IconName } from '../shell/Icon';

export function Chip({ ton = 'neutral', icon, children }: { ton?: Ton | 'akzent'; icon?: IconName; children: ReactNode }) {
  return <span className={ton === 'neutral' ? 'chip' : `chip chip-${ton}`}>{icon && <Icon name={icon} groesse={12} />}{children}</span>;
}

const STATUS_ICON: Record<Exclude<Ton, 'neutral'>, IconName> = { fehler: 'fehler', warnung: 'warnung', ok: 'ok' };

/** Status mit Icon und Text; Farbe allein trägt nie die Bedeutung. */
export function StatusText({ ton, children }: { ton: Ton; children: ReactNode }) {
  if (ton === 'neutral') return <span className="leise">{children}</span>;
  return <span className={`status-${ton}`}><Icon name={STATUS_ICON[ton]} groesse={15} />{children}</span>;
}
