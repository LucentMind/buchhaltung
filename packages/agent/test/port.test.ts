import { describe, expect, it } from 'vitest';
import { PortFehler, istPortFehler } from '../src/port';

describe('PortFehler', () => {
  it('trägt Code, Status und Details', () => {
    const f = new PortFehler('JAHR_GESPERRT', 'Geschäftsjahr 2024 ist abgeschlossen', 423, { jahr: 2024 });
    expect(f.code).toBe('JAHR_GESPERRT');
    expect(f.status).toBe(423);
    expect(f.details).toEqual({ jahr: 2024 });
    expect(f.message).toBe('Geschäftsjahr 2024 ist abgeschlossen');
    expect(istPortFehler(f)).toBe(true);
    expect(istPortFehler(new Error('x'))).toBe(false);
  });
});
