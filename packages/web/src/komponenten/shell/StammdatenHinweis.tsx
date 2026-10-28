import { Link } from 'react-router-dom';

/** Hinweis über dem Seiteninhalt, solange in den Stammdaten keine Firma steht. */
export function StammdatenHinweis() {
  return (
    <p className="stammdaten-hinweis" role="status">
      Noch keine Firmendaten hinterlegt. <Link to="/einstellungen?bereich=firma">Firma und Steuernummer eintragen</Link>
    </p>
  );
}
