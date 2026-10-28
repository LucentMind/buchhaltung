import type { ReactNode, Ref } from 'react';
import { useGeschaeftsjahre } from '../../api/hooks';
import { useJahr } from '../../kontext/JahrKontext';
import { DarstellungsWahl } from './DarstellungsWahl';
import { Icon } from './Icon';
import { JahrWechsler } from './JahrWechsler';

/** Schlanke Kopfleiste: Suche, Geschäftsjahr mit Status, die Hauptaktion „+ Buchung“ (öffnet die Erfassung auf jeder Seite) und ganz rechts der Zusatz-Slot (Assistent). */
export function Kopfleiste({ onMenue, onBuchung, menueOffen = false, menueRef, suche, rechts }: { onMenue: () => void; onBuchung: () => void; menueOffen?: boolean; menueRef?: Ref<HTMLButtonElement>; suche?: ReactNode; rechts?: ReactNode }) {
  const { jahr } = useJahr();
  const { data: jahre = [] } = useGeschaeftsjahre();
  const gesperrt = (jahre.find((j) => j.jahr === jahr)?.status ?? 'offen') !== 'offen';
  return (
    <header className="kopfleiste">
      <button type="button" ref={menueRef} className="icon menue-knopf" aria-label="Menü öffnen" aria-expanded={menueOffen} aria-controls="app-leiste" onClick={onMenue}><Icon name="menue" /></button>
      <div className="kopfleiste-suche">{suche}</div>
      <div className="kopfleiste-rechts">
        <DarstellungsWahl />
        <JahrWechsler />
        <button type="button" className="buchung-knopf" aria-label="Buchung" aria-keyshortcuts="N" onClick={onBuchung} title={gesperrt ? `GJ ${jahr} ist abgeschlossen; Änderungen öffnen einen Warn-Dialog` : 'Neue Buchung (Taste N)'}>
          <Icon name={gesperrt ? 'schloss' : 'plus'} /> <span className="schmal-versteckt">Buchung</span>
        </button>
        {rechts}
      </div>
    </header>
  );
}
