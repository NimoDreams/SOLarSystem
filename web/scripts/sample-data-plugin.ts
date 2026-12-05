// Serves the sample snapshot (web/sample/data/v1/<path>.json.gz) at /data/v1/<path>.json,
// gzipped as the edge serves it, in `vite dev` and `vite preview` only. Never part of a build.
import { createReadStream, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import type { Connect, Plugin } from 'vite';

const PREFIX = '/data/v1/';
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** The sample file for a request URL, or null when the URL names none (or tries to leave `root`). */
export function sampleFileFor(url: string, root: string): string | null {
  const pathname = url.split(/[?#]/, 1)[0] ?? '';
  if (!pathname.startsWith(PREFIX)) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(pathname.slice(PREFIX.length));
  } catch {
    return null;
  }
  if (!rel.endsWith('.json')) return null;
  const segments = rel.split('/');
  if (!segments.every((s) => SEGMENT.test(s))) return null;
  const file = `${path.resolve(root, ...segments)}.gz`;
  const inside = path.relative(path.resolve(root), file);
  if (inside === '' || inside.startsWith('..') || path.isAbsolute(inside)) return null;
  return file;
}

function notFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Not found');
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function serveSample(root: string): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = req.url ?? '';
    if (!url.startsWith('/data/')) {
      next();
      return;
    }
    const file = sampleFileFor(url, root);
    if (file === null || !isFile(file)) {
      notFound(res);
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  };
}

/** The Vite plugin; `root` is the sample's data/v1 directory. */
export function sampleData(root: string): Plugin {
  return {
    name: 'solarsystem-sample-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(serveSample(root));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveSample(root));
    },
  };
}
