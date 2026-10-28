import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortFehler } from '../src/port';
import { ausfuehren } from '../src/werkzeuge/ergebnis';

afterEach(() => { vi.restoreAllMocks(); });

describe('ausfuehren', () => {
  it('unerwartete Fehler werden zu INTERN und mit Werkzeugname im Server-Log vermerkt', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fehler = new Error('Datenbank weg');
    const r = await ausfuehren('saldenliste', () => { throw fehler; });
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0]!.text)).toEqual({ code: 'INTERN', nachricht: 'Datenbank weg' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toContain('saldenliste');
    expect(log.mock.calls[0]).toContain(fehler);
  });

  it('fachliche Fehler landen nicht im Server-Log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await ausfuehren('buchung_erstellen', () => { throw new PortFehler('JAHR_GESPERRT', 'gesperrt', 423); });
    expect(JSON.parse(r.content[0]!.text)).toMatchObject({ code: 'JAHR_GESPERRT' });
    expect(log).not.toHaveBeenCalled();
  });
});
