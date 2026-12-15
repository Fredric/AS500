// HTTP client for as500-docs — the retrieval half of AS500's document RAG.
//
// as500-docs ingests document_items and serves search, folder routing and page
// previews; the AS500 agent writes answers from what knowledge_* MCP tools return.
//
// Every call goes through here so that all of them:
//   - use the versioned /v1 routes (see DOCS_API_PREFIX in docsApi.types.ts), and
//   - send X-Docs-Ingest-Key. as500-docs trusts the user_id we pass, so it
//     rejects any call without the shared key when DOCS_INGEST_KEY is set there.
//
// Response shapes come from docsApi.types.ts, which as500-docs generates.

import { DOCS_API_PREFIX } from './docsApi.types.js';

export const DOCS_API_URL = (process.env.DOCS_API_URL ?? '').replace(/\/$/, '');
const DOCS_INGEST_KEY = process.env.DOCS_INGEST_KEY ?? '';

export function docsApiConfigured(): boolean {
  return DOCS_API_URL !== '';
}

/** Absolute URL for a service path, e.g. docsUrl('/search/documents'). */
export function docsUrl(path: string): string {
  return `${DOCS_API_URL}${DOCS_API_PREFIX}${path}`;
}

export function docsHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (DOCS_INGEST_KEY) headers['X-Docs-Ingest-Key'] = DOCS_INGEST_KEY;
  return headers;
}

export class DocsApiError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    body: string,
  ) {
    super(`as500-docs ${path} returned ${status}: ${body}`);
  }
}

/** Raw fetch against as500-docs (auth header added). Caller handles the response. */
export function docsFetch(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  if (!docsApiConfigured()) {
    throw new Error('DOCS_API_URL is not configured — as500-docs is unavailable.');
  }
  const { timeoutMs = 15_000, headers, ...rest } = init;
  return fetch(docsUrl(path), {
    ...rest,
    headers: docsHeaders(headers as Record<string, string> | undefined),
    signal: rest.signal ?? AbortSignal.timeout(timeoutMs),
  });
}

async function json<T>(path: string, res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new DocsApiError(path, res.status, text);
  }
  return (await res.json()) as T;
}

export async function docsGet<T>(path: string, timeoutMs = 15_000): Promise<T> {
  return json<T>(path, await docsFetch(path, { timeoutMs }));
}

export async function docsPost<T>(path: string, body: unknown, timeoutMs = 30_000): Promise<T> {
  const res = await docsFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    timeoutMs,
  });
  return json<T>(path, res);
}
