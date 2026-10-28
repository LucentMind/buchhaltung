import { describe, expect, it } from 'vitest';
import { schnellaktionenFuer } from './schnellaktionen';

describe('schnellaktionenFuer', () => {
  it('liefert je Seite drei Vorschläge und generische für unbekannte Routen', () => {
    expect(schnellaktionenFuer('/abschluss')).toEqual(['Erkläre mir die offenen Prüfungen.', 'Erkläre die Steuerherleitung dieses Jahres.', 'Was fehlt noch zum Jahresabschluss?']);
    expect(schnellaktionenFuer('/')).toHaveLength(3);
    expect(schnellaktionenFuer('/buchen')[0]).toMatch(/Buchung/);
    expect(schnellaktionenFuer('/gibt-es-nicht')).toEqual(schnellaktionenFuer('/protokoll'));
  });
});
