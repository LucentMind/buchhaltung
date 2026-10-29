/**
 * Ausprägungen von genInfo.report.id.revisionStatus laut GCD-Shell 6.8 (de-gcd-2024-04-01) und 6.9 (de-gcd-2025-04-01),
 * in beiden Versionen gleich. „K“ (Korrektur durch Finanzverwaltung) fehlt: laut Shell nicht zulässig für die Einreichung
 * an die Finanzverwaltung, die Finanzverwaltung setzt sie nur bei der Rückübermittlung.
 */
export const REVISIONS_STATUS_ARTEN = ['E', 'B', 'G', 'BG', 'I', 'sK'] as const;
export type RevisionsStatus = (typeof REVISIONS_STATUS_ARTEN)[number];

export const REVISIONS_STATUS_NAMEN: Record<RevisionsStatus, string> = {
  E: 'erstmalig',
  B: 'berichtigt',
  G: 'geändert',
  BG: 'berichtigt und geändert',
  I: 'identischer Abschluss mit differenzierteren Informationen',
  sK: 'sonstige Korrektur',
};
