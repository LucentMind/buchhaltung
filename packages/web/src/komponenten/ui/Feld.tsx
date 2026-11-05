import { useCallback, useId, useState, type FocusEvent, type ReactNode } from 'react';

export interface EingabeProps {
  'data-feld': string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
  onBlur: (ev: FocusEvent<HTMLElement>) => void;
}

/**
 * Entscheidet, wann ein Fehler am Feld erscheint: nach dem Verlassen des Felds oder beim Speichern,
 * danach bis zur Korrektur live. `fehler` nennt je Feld die Meldung für den aktuellen Stand, etwa aus `feldFehler`.
 */
export function useFeldPruefung(fehler: Record<string, string | undefined>) {
  const praefix = useId();
  const [beruehrt, setBeruehrt] = useState<ReadonlySet<string>>(new Set());
  const [alle, setAlle] = useState(false);
  const zuruecksetzen = useCallback(() => { setBeruehrt(new Set()); setAlle(false); }, []);
  const hinweis = (name: string): string | undefined => (alle || beruehrt.has(name) ? fehler[name] : undefined);
  const hinweisId = (name: string) => `${praefix}-${name}`;
  return {
    fehler,
    hinweis,
    hinweisId,
    zuruecksetzen,
    eingabe: (name: string): EingabeProps => ({
      'data-feld': name,
      ...(hinweis(name) ? { 'aria-invalid': true as const, 'aria-describedby': hinweisId(name) } : {}),
      onBlur: (ev) => {
        // Ein neuer Hinweis würde „Abbrechen“ unter dem Mauszeiger wegschieben und den Klick verschlucken.
        if ((ev.relatedTarget as Element | null)?.matches('button[type="button"]')) return;
        setBeruehrt((alt) => new Set(alt).add(name));
      },
    }),
    /**
     * Beim Absenden: zeigt alle Hinweise und setzt den Fokus auf das erste fehlerhafte Feld.
     * Sind alle gültig, beginnt die Prüfung von vorn, damit ein danach geleertes Formular keine Hinweise zeigt.
     * Fehler in Feldern, die das Formular nicht zeigt, halten nicht auf: Dort antwortet der Server mit Klartext.
     */
    freigeben: (bereich: Element): boolean => {
      const erstes = [...bereich.querySelectorAll<HTMLElement>('[data-feld]')].find((el) => fehler[el.dataset.feld!]);
      if (!erstes) {
        zuruecksetzen();
        return true;
      }
      setAlle(true);
      const zugeklappt = erstes.closest('details');
      if (zugeklappt) zugeklappt.open = true;
      erstes.focus();
      return false;
    },
  };
}

export type FeldPruefung = ReturnType<typeof useFeldPruefung>;

/** Hinweis eines Felds ohne eigene Beschriftung, etwa in einer Tabellenzelle. */
export function FeldHinweis({ pruefung, name }: { pruefung: FeldPruefung; name: string }) {
  const text = pruefung.hinweis(name);
  return text ? <p className="feld-hinweis" id={pruefung.hinweisId(name)}>{text}</p> : null;
}

/** Beschriftetes Eingabefeld mit Hinweis darunter; das Eingabeelement bekommt `{...pruefung.eingabe(name)}`. */
export function Feld({ pruefung, name, label, className, children }: { pruefung: FeldPruefung; name: string; label: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={className ? `feld ${className}` : 'feld'}>
      <label>{label}{children}</label>
      <FeldHinweis pruefung={pruefung} name={name} />
    </div>
  );
}
