import { migrate, openDb, type Db } from '../src/db/connect';
import { seed } from '../src/db/seed';
import { MUSTER_STAMMDATEN } from '../src/demo/stammdaten';
import { schreibeStammdaten } from '../src/dienste/stammdaten';

export { MUSTER_STAMMDATEN };

export function testDb(): Db {
  const db = openDb(':memory:');
  migrate(db);
  seed(db);
  return db;
}

/** Vollständige Stammdaten der Muster GmbH, z. B. für E-Bilanz und Exporte. */
export function setzeMusterStammdaten(db: Db): void {
  schreibeStammdaten(db, MUSTER_STAMMDATEN);
}
