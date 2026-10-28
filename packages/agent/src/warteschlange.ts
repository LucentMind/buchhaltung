/**
 * Unbegrenzte asynchrone Warteschlange; der Streaming-Input des SDK liest sie als AsyncIterable.
 * Nur für genau einen Leser: es gibt einen einzigen wartenden Aufrufer von next(); ein zweiter,
 * gleichzeitiger next()-Aufruf würde den ersten überschreiben, der dann nie aufgelöst wird.
 */
export class Warteschlange<T> implements AsyncIterable<T> {
  private readonly elemente: T[] = [];
  private wartend: ((r: IteratorResult<T>) => void) | null = null;
  private geschlossen = false;

  push(element: T): void {
    if (this.geschlossen) return;
    if (this.wartend) {
      const w = this.wartend;
      this.wartend = null;
      w({ value: element, done: false });
    } else {
      this.elemente.push(element);
    }
  }

  schliessen(): void {
    this.geschlossen = true;
    if (this.wartend) {
      const w = this.wartend;
      this.wartend = null;
      w({ value: undefined as never, done: true });
    }
  }

  get laenge(): number {
    return this.elemente.length;
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const element = this.elemente.shift();
        if (element !== undefined) return Promise.resolve({ value: element, done: false });
        if (this.geschlossen) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise<IteratorResult<T>>((r) => { this.wartend = r; });
      },
    };
  }
}
