import dotenv from 'dotenv';
import express, {type Request, type Response} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;
const FETCH_TIMEOUT_MS = 9000;

interface CompactVideo {
  id: string;
  title: string;
  channel: string;
  duration: string;
  views: string;
  thumbnailUrl: string;
}

function sanitizeLimit(raw: unknown): number {
  const n = Number(raw);
  if (n === 10 || n === 20 || n === 30) return n;
  if (Number.isFinite(n) && n > 0) return Math.min(30, Math.max(1, Math.round(n)));
  return 10;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {...init, signal: controller.signal});
  } finally {
    clearTimeout(timer);
  }
}

function extractText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const record = node as {simpleText?: string; runs?: Array<{text?: string}>};
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (Array.isArray(record.runs)) {
    return record.runs.map((r) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

function extractInitialDataJson(html: string): unknown {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = html.indexOf('{', idx + marker.length);
    if (start === -1) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return JSON.parse(html.slice(start, i + 1));
        }
      }
    }
  }
  return null;
}

function collectVideoRenderers(node: unknown, out: CompactVideo[], seen: Set<string>, limit: number): void {
  if (!node || typeof node !== 'object' || out.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out, seen, limit);
      if (out.length >= limit) return;
    }
    return;
  }

  const record = node as Record<string, unknown>;

  // Explicitly skip Shorts shelves / ads / reels so the lite feed stays clean.
  if (record.reelShelfRenderer || record.adSlotRenderer || record.promotedSparklesWebRenderer) {
    return;
  }

  if (record.videoRenderer && typeof record.videoRenderer === 'object') {
    const vr = record.videoRenderer as Record<string, unknown>;
    const id = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (id && YOUTUBE_ID_RE.test(id) && !seen.has(id)) {
      const title = extractText(vr.title).trim();
      const channel = extractText(vr.ownerText || vr.longBylineText || vr.shortBylineText).trim();
      const duration = extractText(vr.lengthText).trim();
      const views = extractText(vr.shortViewCountText || vr.viewCountText).trim();
      if (title) {
        seen.add(id);
        out.push({
          id,
          title,
          channel: channel || 'YouTube',
          duration,
          views,
          thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        });
      }
    }
    return;
  }

  for (const val of Object.values(record)) {
    if (val && typeof val === 'object') {
      collectVideoRenderers(val, out, seen, limit);
      if (out.length >= limit) return;
    }
  }
}

async function searchViaCompactPage(query: string, limit: number): Promise<CompactVideo[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%3D%3D`;
  const res = await fetchWithTimeout(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+1',
    },
  });
  if (!res.ok) {
    throw new Error(`Upstream search returned ${res.status}`);
  }
  const html = await res.text();
  const data = extractInitialDataJson(html);
  if (!data) {
    throw new Error('Could not parse YouTube search results');
  }
  const results: CompactVideo[] = [];
  collectVideoRenderers(data, results, new Set<string>(), limit);
  return results;
}

function collectPlaylistRenderers(
  node: unknown,
  out: CompactVideo[],
  seen: Set<string>,
  limit: number
): void {
  if (!node || typeof node !== 'object' || out.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectPlaylistRenderers(item, out, seen, limit);
      if (out.length >= limit) return;
    }
    return;
  }

  const record = node as Record<string, unknown>;
  const pvr = (record.playlistVideoRenderer ||
    record.playlistPanelVideoRenderer ||
    record.videoWithContextRenderer) as Record<string, unknown> | undefined;

  if (pvr && typeof pvr === 'object') {
    const id = typeof pvr.videoId === 'string' ? pvr.videoId : '';
    if (id && YOUTUBE_ID_RE.test(id) && !seen.has(id)) {
      const title = extractText(pvr.title || pvr.headline).trim();
      const channel = extractText(pvr.shortBylineText || pvr.longBylineText || pvr.ownerText).trim();
      const duration = extractText(pvr.lengthText).trim();
      if (title) {
        seen.add(id);
        out.push({
          id,
          title,
          channel: channel || 'YouTube',
          duration,
          views: '',
          thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        });
      }
    }
    return;
  }

  const lvm = record.lockupViewModel as Record<string, unknown> | undefined;
  if (lvm && typeof lvm === 'object') {
    const id = typeof lvm.contentId === 'string' ? lvm.contentId : '';
    if (id && YOUTUBE_ID_RE.test(id) && !seen.has(id)) {
      const lockupMeta = (lvm.metadata as Record<string, unknown> | undefined)
        ?.lockupMetadataViewModel as Record<string, unknown> | undefined;
      const titleObj = lockupMeta?.title as {content?: string} | undefined;
      const title = typeof titleObj?.content === 'string' ? titleObj.content.trim() : '';

      const metaRows = (
        (lockupMeta?.metadata as Record<string, unknown> | undefined)
          ?.contentMetadataViewModel as Record<string, unknown> | undefined
      )?.metadataRows as Array<{metadataParts?: Array<{text?: {content?: string}}>}> | undefined;

      const channel = (metaRows?.[0]?.metadataParts?.[0]?.text?.content || '').trim();
      const viewsRaw = (metaRows?.[1]?.metadataParts?.[0]?.text?.content || '').trim();
      const overlays = (
        (lvm.contentImage as Record<string, unknown> | undefined)
          ?.thumbnailViewModel as Record<string, unknown> | undefined
      )?.overlays as Array<{
        thumbnailBottomOverlayViewModel?: {
          badges?: Array<{thumbnailBadgeViewModel?: {text?: string}}>;
        };
      }> | undefined;
      const duration =
        (overlays?.[0]?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text || '').trim();

      if (title) {
        seen.add(id);
        out.push({
          id,
          title,
          channel: channel || 'YouTube',
          duration,
          views: viewsRaw,
          thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        });
      }
    }
    return;
  }

  for (const val of Object.values(record)) {
    if (val && typeof val === 'object') {
      collectPlaylistRenderers(val, out, seen, limit);
      if (out.length >= limit) return;
    }
  }
}

async function fetchPlaylistViaCompactPage(
  listId: string,
  limit: number
): Promise<{title: string; items: CompactVideo[]}> {
  const url = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
  const res = await fetchWithTimeout(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+1',
    },
  });
  if (!res.ok) {
    throw new Error(`Upstream playlist returned ${res.status}`);
  }
  const html = await res.text();
  const data = extractInitialDataJson(html) as Record<string, unknown> | null;
  if (!data) {
    throw new Error('Could not parse YouTube playlist');
  }
  const meta = data.metadata as {playlistMetadataRenderer?: {title?: string}} | undefined;
  const title = (meta?.playlistMetadataRenderer?.title || '').trim() || 'Imported Playlist';
  const items: CompactVideo[] = [];
  collectPlaylistRenderers(data, items, new Set<string>(), limit);
  return {title, items};
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({limit: '64kb'}));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({status: 'ok'});
});

app.get('/api/video', async (req: Request, res: Response) => {
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  if (!YOUTUBE_ID_RE.test(id)) {
    res.status(400).json({error: 'Invalid YouTube video ID.'});
    return;
  }

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`;
    const upstream = await fetchWithTimeout(oembedUrl);
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).json({
        error: 'Video details could not be loaded. It may be private or removed.',
      });
      return;
    }
    const payload = (await upstream.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const item: CompactVideo = {
      id,
      title: (payload.title || 'YouTube Video').trim(),
      channel: (payload.author_name || 'YouTube').trim(),
      duration: '',
      views: '',
      thumbnailUrl: payload.thumbnail_url || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    };
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(item);
  } catch {
    res.status(502).json({
      error: 'Unable to reach YouTube right now. Try again in a moment.',
    });
  }
});

app.get('/api/search', async (req: Request, res: Response) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  const limit = sanitizeLimit(req.query.limit);
  if (!query) {
    res.status(400).json({error: 'Enter a search term.'});
    return;
  }

  try {
    const items = await searchViaCompactPage(query, limit);
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.json({items, source: 'compact-proxy'});
  } catch {
    res.status(502).json({
      error: 'Search is temporarily unavailable. You can still paste any YouTube link or ID directly.',
    });
  }
});

app.get('/api/playlist', async (req: Request, res: Response) => {
  const listId = typeof req.query.list === 'string' ? req.query.list.trim() : '';
  const limit = sanitizeLimit(req.query.limit ?? 30);
  if (!PLAYLIST_ID_RE.test(listId)) {
    res.status(400).json({error: 'Invalid YouTube playlist ID.'});
    return;
  }

  try {
    const payload = await fetchPlaylistViaCompactPage(listId, limit);
    if (payload.items.length === 0) {
      res.status(404).json({error: 'Playlist appears empty or private.'});
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(payload);
  } catch {
    res.status(502).json({
      error: 'Could not load playlist. Make sure it is public or unlisted.',
    });
  }
});

// Pure-Node CRC32 + STORE ZIP writer so downloading the standalone Android project needs zero extra packages.
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFilesRecursive(dir: string, baseDir: string, out: Array<{name: string; data: Buffer}>): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, {withFileTypes: true});
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'build' || entry.name === '.gradle') continue;
      collectFilesRecursive(full, baseDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      out.push({name: rel, data: fs.readFileSync(full)});
    }
  }
}

function buildZipBuffer(files: Array<{name: string; data: Buffer}>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = file.data;
    const sum = crc32(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, end]);
}

app.get('/api/android-bundle', (_req: Request, res: Response) => {
  const files: Array<{name: string; data: Buffer}> = [];
  collectFilesRecursive(path.join(__dirname, 'android'), __dirname, files);
  const workflowFile = path.join(__dirname, '.github', 'workflows', 'build-android-apk.yml');
  if (fs.existsSync(workflowFile)) {
    files.push({
      name: '.github/workflows/build-android-apk.yml',
      data: fs.readFileSync(workflowFile),
    });
  }
  if (files.length === 0) {
    res.status(404).json({error: 'Android project files not found.'});
    return;
  }
  const zip = buildZipBuffer(files);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="tubelite-android-project.zip"');
  res.setHeader('Content-Length', String(zip.length));
  res.setHeader('Cache-Control', 'no-cache');
  res.send(zip);
});

app.get('/api/android-bundle/info', (_req: Request, res: Response) => {
  const files: Array<{name: string; data: Buffer}> = [];
  collectFilesRecursive(path.join(__dirname, 'android'), __dirname, files);
  const workflowFile = path.join(__dirname, '.github', 'workflows', 'build-android-apk.yml');
  if (fs.existsSync(workflowFile)) {
    files.push({
      name: '.github/workflows/build-android-apk.yml',
      data: fs.readFileSync(workflowFile),
    });
  }
  const totalBytes = files.reduce((acc, f) => acc + f.data.length, 0);
  res.json({
    available: files.length > 0,
    fileCount: files.length,
    totalBytes,
    files: files.map((f) => f.name).sort(),
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // AI Studio Cloud Run proxies HTTP on port 3000 without exposing Vite's port 24678 HMR WebSocket.
    process.env.DISABLE_HMR = 'true';
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            /^\s*transport\.connect\(createHMRHandler\(handleMessage\)\);/m,
            '// HMR WebSocket disabled in Express middleware preview mode.'
          )
          .replace(
            /else\s+throw\s+new\s+SendBeforeConnectError\("send was called before connect"\);/,
            'else return;'
          );
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({error: 'Not found'});
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(500).send('Build output missing. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TubeLite server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
