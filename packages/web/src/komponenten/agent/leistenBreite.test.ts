import { describe, expect, it } from 'vitest';
import { begrenzeBreite, BREITE_MAX, BREITE_MIN } from './leistenBreite';

describe('begrenzeBreite', () => {
  it('hält Mindest- und Höchstbreite und lässt dem Inhalt 420 px neben der Navigation', () => {
    expect(begrenzeBreite(100, 1600)).toBe(BREITE_MIN);
    expect(begrenzeBreite(500.4, 1600)).toBe(500);
    expect(begrenzeBreite(2000, 1600)).toBe(1600 - 232 - 420);
    expect(begrenzeBreite(2000, 3000)).toBe(BREITE_MAX);
    expect(begrenzeBreite(600, 800)).toBe(BREITE_MIN); // zu schmales Fenster: Mindestbreite gewinnt
  });
});
