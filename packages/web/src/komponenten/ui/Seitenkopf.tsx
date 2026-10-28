import type { ReactNode } from 'react';

export function Seitenkopf({ bereich, titel, children }: { bereich?: string; titel: ReactNode; children?: ReactNode }) {
  return (
    <div className="seitenkopf">
      <div className="seitenkopf-titel">
        {bereich && <div className="seitenkopf-bereich">{bereich}</div>}
        <h1>{titel}</h1>
      </div>
      {children && <div className="aktionen">{children}</div>}
    </div>
  );
}
