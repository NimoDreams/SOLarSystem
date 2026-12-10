import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { frameFileFor, introMiddleware, introPlugin, LOGO_STEMS, logoFileFor, MAX_FRAME_BYTES } from '../../scripts/intro-plugin.js';
import { ROOT } from '../helpers.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
const HOST = 'localhost:5173';
const OWN = `http://${HOST}`;

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  next: boolean;
}

/** Drives the middleware with a fake request (a readable stream of `body`) and a fake response. */
function drive(handler: ReturnType<typeof introMiddleware>, o: { method: string; url: string; headers?: Record<string, string>; body?: Buffer }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = Object.assign(Readable.from(o.body === undefined ? [] : [o.body]), {
      method: o.method,
      url: o.url,
      headers: { host: HOST, ...(o.headers ?? {}) },
    }) as unknown as IncomingMessage;
    const headers: Record<string, string> = {};
    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = String(v);
      },
      end(chunk?: Buffer | string) {
        resolve({ status: res.statusCode, headers, body: chunk === undefined ? Buffer.alloc(0) : Buffer.from(chunk), next: false });
      },
    };
    try {
      handler(req, res as unknown as ServerResponse, () => resolve({ status: 0, headers, body: Buffer.alloc(0), next: true }));
    } catch (e) {
      reject(e);
    }
  });
}

describe('the intro plugin', () => {
  it('maps a logo request to a file inside logos/, and nothing else', () => {
    expect(logoFileFor('/__intro/logos/raydium.png', '/v/logos')).toBe('/v/logos/raydium.png');
    expect(logoFileFor('/__intro/logos/meteora-dbc.svg', '/v/logos')).toBe('/v/logos/meteora-dbc.svg');
    for (const bad of [
      '/__intro/logos/../audio/x.png',
      '/__intro/logos/%2e%2e/x.png',
      '/__intro/logos/raydium.gif',
      '/__intro/logos/a/b.png',
      '/__intro/logos/.png',
      '/__intro/logos/',
      '/__intro/logos/elsewhere.png',
      '/other',
    ]) {
      expect(logoFileFor(bad, '/v/logos'), bad).toBeNull();
    }
  });

  it("allows the four pads' logos and the followed coin's image, and no other name", () => {
    expect([...LOGO_STEMS].sort()).toEqual(['meteora-dbc', 'pump-fun', 'raydium', 'stonkfun', 'super-inu']);
    expect(logoFileFor('/__intro/logos/super-inu.png', '/v/logos')).toBe('/v/logos/super-inu.png');
    for (const bad of ['/__intro/logos/super-inu-2.png', '/__intro/logos/superinu.png', '/__intro/logos/super.png', '/__intro/logos/inu.png']) {
      expect(logoFileFor(bad, '/v/logos'), bad).toBeNull();
    }
  });

  it('maps a frame post to frames/NNNNN.png, zero-padded, and refuses anything out of range', () => {
    expect(frameFileFor('/__intro/frame/7', '/v/frames', 810)).toBe('/v/frames/00007.png');
    expect(frameFileFor('/__intro/frame/809', '/v/frames', 810)).toBe('/v/frames/00809.png');
    for (const bad of ['/__intro/frame/810', '/__intro/frame/-1', '/__intro/frame/1e2', '/__intro/frame/7/..', '/__intro/frame/', '/__intro/frame/0x7', '/__intro/frame/%37', '/__intro/frame/ 7', '/__intro/frame/7.0']) {
      expect(frameFileFor(bad, '/v/frames', 810), bad).toBeNull();
    }
  });

  it('is a serve-only plugin', () => {
    expect(introPlugin('/v').apply).toBe('serve');
  });

  describe('its middleware, over a folder inside the ignored .superpowers/', () => {
    let dir = '';
    let frames = '';
    let handler: ReturnType<typeof introMiddleware>;

    beforeAll(() => {
      mkdirSync(path.join(ROOT, '.superpowers'), { recursive: true });
      dir = mkdtempSync(path.join(ROOT, '.superpowers', 'intro-plugin-test-'));
      frames = path.join(dir, 'frames');
      mkdirSync(path.join(dir, 'logos'));
      writeFileSync(path.join(dir, 'logos', 'raydium.png'), PNG);
      writeFileSync(path.join(dir, 'logos', 'super-inu.png'), PNG);
      writeFileSync(path.join(dir, 'logos', 'stonkfun.svg'), SVG);
      writeFileSync(path.join(dir, 'logos', 'pump-fun.png'), Buffer.alloc(0));
      writeFileSync(path.join(dir, 'logos', 'meteora-dbc.png'), 'not an image at all');
      writeFileSync(path.join(dir, 'outside.png'), PNG);
      symlinkSync(path.join(dir, 'outside.png'), path.join(dir, 'logos', 'meteora-dbc.svg'));
      handler = introMiddleware(dir, 810);
    });

    afterAll(() => {
      if (dir !== '') rmSync(dir, { recursive: true, force: true });
    });

    it('passes on any other request', async () => {
      expect((await drive(handler, { method: 'GET', url: '/intro/' })).next).toBe(true);
      expect((await drive(handler, { method: 'GET', url: '/data/v1/meta.json' })).next).toBe(true);
    });

    it('serves a logo that is an image by its first bytes', async () => {
      const png = await drive(handler, { method: 'GET', url: '/__intro/logos/raydium.png' });
      expect(png.status).toBe(200);
      expect(png.headers['content-type']).toBe('image/png');
      expect(png.body.equals(PNG)).toBe(true);
      const token = await drive(handler, { method: 'GET', url: '/__intro/logos/super-inu.png' });
      expect(token.status).toBe(200);
      expect(token.headers['content-type']).toBe('image/png');
      const svg = await drive(handler, { method: 'GET', url: '/__intro/logos/stonkfun.svg' });
      expect(svg.status).toBe(200);
      expect(svg.headers['content-type']).toBe('image/svg+xml');
    });

    it('answers 404 for a logo that is absent, empty, not an image by its first bytes, or a link out of logos/', async () => {
      for (const url of [
        '/__intro/logos/raydium.svg',
        '/__intro/logos/pump-fun.png',
        '/__intro/logos/meteora-dbc.png',
        '/__intro/logos/meteora-dbc.svg',
        '/__intro/logos/../outside.png',
        '/__intro/logos/%2e%2e/outside.png',
        '/__intro/nothing',
      ]) {
        expect((await drive(handler, { method: 'GET', url })).status, url).toBe(404);
      }
      expect((await drive(handler, { method: 'POST', url: '/__intro/logos/raydium.png', headers: { origin: OWN }, body: PNG })).status).toBe(405);
    });

    it('writes a PNG body once, and refuses one that is not a PNG, one over MAX_FRAME_BYTES, a GET, and another origin', async () => {
      const post = (url: string, body: Buffer, headers: Record<string, string> = { origin: OWN, 'content-type': 'image/png' }) => drive(handler, { method: 'POST', url, headers, body });
      expect(existsSync(frames)).toBe(false);
      expect((await post('/__intro/frame/7', PNG)).status).toBe(201);
      expect(readFileSync(path.join(frames, '00007.png')).equals(PNG)).toBe(true);
      // Twice: refused, and the first stays.
      const other = Buffer.concat([PNG, Buffer.from([9, 9, 9])]);
      expect((await post('/__intro/frame/7', other)).status).toBe(409);
      expect(readFileSync(path.join(frames, '00007.png')).equals(PNG)).toBe(true);
      // Not a PNG.
      expect((await post('/__intro/frame/8', Buffer.from('GIF89a and more'))).status).toBe(415);
      expect((await post('/__intro/frame/8', Buffer.alloc(0))).status).toBe(415);
      // Too large, by its declared length and by what arrives.
      const big = Buffer.concat([PNG, Buffer.alloc(MAX_FRAME_BYTES)]);
      expect((await post('/__intro/frame/9', big)).status).toBe(413);
      expect((await post('/__intro/frame/9', PNG, { origin: OWN, 'content-length': String(MAX_FRAME_BYTES + 1) })).status).toBe(413);
      // A GET, another origin, no origin, out of range.
      expect((await drive(handler, { method: 'GET', url: '/__intro/frame/10' })).status).toBe(405);
      expect((await post('/__intro/frame/11', PNG, { origin: 'http://elsewhere.example.com' })).status).toBe(403);
      expect((await post('/__intro/frame/11', PNG, { origin: 'http://localhost:9999' })).status).toBe(403);
      expect((await post('/__intro/frame/11', PNG, {})).status).toBe(403);
      for (const url of ['/__intro/frame/810', '/__intro/frame/-1', '/__intro/frame/1e2', '/__intro/frame/7/..', '/__intro/frame/../../x']) {
        expect((await post(url, PNG)).status, url).toBe(404);
      }
      // Only the one frame was written, and nothing outside frames/.
      expect(readdirSync(frames)).toEqual(['00007.png']);
      expect(readdirSync(dir).sort()).toEqual(['frames', 'logos', 'outside.png']);
    });
  });
});
