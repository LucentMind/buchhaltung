import type { JahrGesperrtDetails } from '@buchhaltung/shared';

export class AppFehler extends Error {
  constructor(
    public readonly code: string,
    nachricht: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(nachricht);
    this.name = 'AppFehler';
  }
}

export class ValidierungsFehler extends AppFehler {
  constructor(nachricht: string, details?: unknown) {
    super('VALIDIERUNG', nachricht, 400, details);
    this.name = 'ValidierungsFehler';
  }
}

export class NichtGefundenFehler extends AppFehler {
  constructor(was: string) {
    super('NICHT_GEFUNDEN', `${was} nicht gefunden`, 404);
    this.name = 'NichtGefundenFehler';
  }
}

export class JahrGesperrtFehler extends AppFehler {
  constructor(public readonly jahrDetails: JahrGesperrtDetails) {
    super('JAHR_GESPERRT', `Geschäftsjahr ${jahrDetails.jahr} ist abgeschlossen`, 423, jahrDetails);
    this.name = 'JahrGesperrtFehler';
  }
}

export class AbschlussbuchungFehler extends AppFehler {
  constructor() {
    super('ABSCHLUSSBUCHUNG', 'Abschlussbuchungen werden nur über den Abschlussablauf ersetzt', 409);
    this.name = 'AbschlussbuchungFehler';
  }
}

export class KonfliktFehler extends AppFehler {
  constructor(nachricht: string) {
    super('KONFLIKT', nachricht, 409);
    this.name = 'KonfliktFehler';
  }
}
