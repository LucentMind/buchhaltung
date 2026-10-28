import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBuchungen, useKonten } from '../../api/hooks';
import { useJahr } from '../../kontext/JahrKontext';
import { Icon } from './Icon';
import { suche, type SuchTreffer } from './sucheHelfer';

/** Suche über Konten und die Buchungen des gewählten Jahres; Strg+K (Cmd+K) fokussiert. */
export function Suche() {
  const { jahr } = useJahr();
  const { data: buchungen = [] } = useBuchungen(jahr);
  const { data: konten = [] } = useKonten(true);
  const [q, setQ] = useState('');
  const [aktiv, setAktiv] = useState(0);
  const [offen, setOffen] = useState(false);
  const feld = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const treffer = useMemo(() => suche(q, buchungen, konten), [q, buchungen, konten]);

  useEffect(() => {
    const taste = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        feld.current?.focus();
        feld.current?.select();
      }
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  const oeffne = (t: SuchTreffer) => {
    navigate(t.ziel);
    setQ('');
    setOffen(false);
    feld.current?.blur();
  };
  const tasten = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAktiv((a) => Math.min(a + 1, treffer.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAktiv((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      const t = treffer[aktiv];
      if (t) {
        e.preventDefault();
        oeffne(t);
      }
    } else if (e.key === 'Escape') {
      setQ('');
      setOffen(false);
    }
  };
  const zeigeListe = offen && treffer.length > 0;

  return (
    <div className="suche">
      <div className="suche-feld">
        <Icon name="suche" groesse={16} />
        <input
          ref={feld} type="search" value={q} placeholder="Suchen: Beleg, Konto, Text, Betrag" aria-label="Suche"
          role="combobox" aria-expanded={zeigeListe} aria-controls="suche-treffer" aria-autocomplete="list"
          aria-activedescendant={zeigeListe ? `suche-treffer-${aktiv}` : undefined}
          onChange={(e) => { setQ(e.target.value); setAktiv(0); setOffen(true); }}
          onFocus={() => setOffen(true)}
          onBlur={() => setOffen(false)}
          onKeyDown={tasten}
        />
        <kbd aria-hidden="true">Strg K</kbd>
      </div>
      {zeigeListe && (
        <ul id="suche-treffer" role="listbox" aria-label="Treffer" className="suche-treffer">
          {treffer.map((t, i) => (
            <li key={t.schluessel} id={`suche-treffer-${i}`} role="option" aria-selected={i === aktiv} onMouseDown={(e) => { e.preventDefault(); oeffne(t); }}>
              <span>{t.titel}</span>
              <small>{t.unter}</small>
            </li>
          ))}
        </ul>
      )}
      {offen && q.trim().length >= 2 && treffer.length === 0 && <div className="suche-leer">Keine Treffer in GJ {jahr}</div>}
    </div>
  );
}
