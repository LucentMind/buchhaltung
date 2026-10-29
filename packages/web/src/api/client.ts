export class ApiFehler extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    nachricht: string,
    public readonly details?: unknown,
  ) {
    super(nachricht);
    this.name = 'ApiFehler';
  }
}

export async function api<T>(pfad: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const h = new Headers(headers);
  if (json !== undefined) h.set('content-type', 'application/json');
  const res = await fetch(`/api${pfad}`, {
    ...rest,
    headers: h,
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  if (res.status === 204) return undefined as T;
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    const fehler = (body as { fehler?: { code?: string; nachricht?: string; details?: unknown } } | undefined)?.fehler;
    throw new ApiFehler(res.status, fehler?.code ?? 'UNBEKANNT', fehler?.nachricht ?? res.statusText, fehler?.details);
  }
  if (body === undefined) throw new ApiFehler(res.status, 'ANTWORT', 'Antwort ist kein JSON');
  return body as T;
}

/** Multipart-Upload ohne JSON-Header. */
export async function apiUpload<T>(pfad: string, formular: FormData, methode: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const res = await fetch(`/api${pfad}`, { method: methode, body: formular });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    const fehler = (body as { fehler?: { code?: string; nachricht?: string; details?: unknown } } | undefined)?.fehler;
    throw new ApiFehler(res.status, fehler?.code ?? 'UNBEKANNT', fehler?.nachricht ?? res.statusText, fehler?.details);
  }
  if (body === undefined) throw new ApiFehler(res.status, 'ANTWORT', 'Antwort ist kein JSON');
  return body as T;
}
