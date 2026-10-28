// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentProvider, useAgent } from './AgentKontext';

afterEach(() => { cleanup(); localStorage.clear(); });

function Anzeige() {
  const { offen } = useAgent();
  return <span data-testid="offen">{String(offen)}</span>;
}

describe('AgentProvider', () => {
  it('Alt+A schaltet über die physische Taste um, auch wenn key ein Sonderzeichen liefert (macOS)', () => {
    render(<AgentProvider><Anzeige /></AgentProvider>);
    expect(screen.getByTestId('offen').textContent).toBe('false');
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, key: 'å', code: 'KeyA', cancelable: true })); });
    expect(screen.getByTestId('offen').textContent).toBe('true');
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, key: 'a', code: 'KeyA', cancelable: true })); });
    expect(screen.getByTestId('offen').textContent).toBe('false');
  });

  it('ohne Alt oder mit anderer Taste passiert nichts', () => {
    render(<AgentProvider><Anzeige /></AgentProvider>);
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA' })); });
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, key: 'b', code: 'KeyB' })); });
    expect(screen.getByTestId('offen').textContent).toBe('false');
  });
});
