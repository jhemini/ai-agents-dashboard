import type { IncomingMessage, ServerResponse } from 'node:http';
import { ALLOWED_ORIGINS, PORT } from './config';

export type Params = Record<string, string>;
export type Handler = (req: IncomingMessage, res: ServerResponse, params: Params, url: URL) => unknown | Promise<unknown>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function createRouter() {
  const routes: Route[] = [];

  const add = (method: string, path: string, handler: Handler) => {
    const keys: string[] = [];
    const pattern = new RegExp(
      '^' + path.replace(/:(\w+)/g, (_, key) => (keys.push(key), '([^/]+)')) + '$'
    );
    routes.push({ method, pattern, keys, handler });
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const origin = req.headers.origin;

    // Block DNS-rebinding: only answer requests addressed to localhost.
    const host = req.headers.host ?? '';
    if (host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}`) {
      return sendJson(res, 403, { error: 'Bad host' });
    }
    // Browser requests must come from the dashboard UI. Non-browser callers (curl, scripts) send no Origin.
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return sendJson(res, 403, { error: 'Origin not allowed' });
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE',
        'Access-Control-Allow-Headers': 'Content-Type, Last-Event-ID',
        'Access-Control-Max-Age': '600',
      });
      return res.end();
    }

    const url = new URL(req.url ?? '/', `http://${host}`);
    for (const route of routes) {
      if (route.method !== req.method) continue;
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
      try {
        const result = await route.handler(req, res, params, url);
        if (!res.headersSent && !res.writableEnded) sendJson(res, 200, result ?? { ok: true });
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 500;
        if (status === 500) console.error('[runner]', req.method, url.pathname, err);
        if (!res.headersSent) sendJson(res, status, { error: err instanceof Error ? err.message : 'Internal error' });
      }
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  };

  return {
    get: (p: string, h: Handler) => add('GET', p, h),
    post: (p: string, h: Handler) => add('POST', p, h),
    put: (p: string, h: Handler) => add('PUT', p, h),
    delete: (p: string, h: Handler) => add('DELETE', p, h),
    handle,
  };
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

export async function readJson<T>(req: IncomingMessage, maxBytes = 1_000_000): Promise<T> {
  // Requiring JSON forces a CORS preflight for cross-origin browser requests.
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'Expected application/json');
  }
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'Body too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}
