import { Link, NavLink } from 'react-router-dom';
import { Icon } from './Icon';
import { NAVIGATION, ZAEHLER_TEXT } from './navigation';
import type { NavZaehler } from './navZaehler';

export function Seitenleiste({ firma, zaehler }: { firma: string; zaehler: NavZaehler }) {
  return (
    <nav aria-label="Hauptnavigation" className="seitenleiste">
      <Link to="/" className="marke" title="Zur Übersicht">
        <span className="marke-logo" aria-hidden="true">{firma.slice(0, 1).toLowerCase()}</span>
        <span><strong>{firma}</strong><small>Buchhaltung · SKR03</small></span>
      </Link>
      {NAVIGATION.map((gruppe, i) => (
        <div key={gruppe.name ?? `gruppe-${i}`} className="nav-gruppe">
          {gruppe.name && <div className="nav-gruppe-name">{gruppe.name}</div>}
          {gruppe.ziele.map((ziel) => {
            const anzahl = ziel.zaehler ? zaehler[ziel.zaehler] : 0;
            return (
              <NavLink key={ziel.pfad} to={ziel.pfad} end={ziel.pfad === '/'} className="nav-ziel">
                <Icon name={ziel.icon} />
                <span className="nav-name">{ziel.name}</span>
                {ziel.zaehler && anzahl > 0 && (
                  <span className={ziel.zaehler === 'fehler' ? 'zaehler zaehler-fehler' : 'zaehler zaehler-warnung'} title={`${anzahl} ${ZAEHLER_TEXT[ziel.zaehler]}`}>
                    {ziel.zaehler === 'fehler' && <Icon name="fehler" groesse={12} />}
                    <span aria-hidden="true">{anzahl}</span>
                    <span className="unsichtbar">, {anzahl} {ZAEHLER_TEXT[ziel.zaehler]}</span>
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
