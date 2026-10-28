import type { ReactNode } from 'react';

export function Kennzahl({ titel, wert, unter, children }: { titel: ReactNode; wert: ReactNode; unter?: ReactNode; children?: ReactNode }) {
  return (
    <div className="karte kennzahl">
      <div className="kennzahl-titel">{titel}</div>
      <div className="kennzahl-wert">{wert}</div>
      {unter && <div className="kennzahl-unter">{unter}</div>}
      {children}
    </div>
  );
}
