#!/usr/bin/env node
/**
 * drive-video-download — download a protected Google Drive video via active Brave session
 *
 * Usage:
 *   node download.mjs <drive-file-id-or-url> [output-path]
 *
 * Prerequisites:
 *   - Brave Browser running with remote debugging enabled
 *     (brave://inspect/#devices → toggle "Discover network targets")
 *   - You must be logged in to Google in Brave and able to view the file
 *
 * How it works:
 *   1. Connects to Brave via CDP (DevToolsActivePort file)
 *   2. Finds or opens the Drive file tab
 *   3. Intercepts the workspacevideo-pa manifest (audio-only m4a stream)
 *   4. Opens a same-origin tab at the videoplayback URL to obtain session cookies
 *   5. Downloads in 8 parallel chunks with exact browser headers
 *   6. Assembles and writes to output file
 */

import { readFileSync, existsSync, mkdirSync } from 'fs';
import { open } from 'fs/promises';
import { homedir } from 'os';
import { resolve } from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
const execFileP = promisify(execFile);

// ── Args ──────────────────────────────────────────────────────────────────────

const arg = process.argv[2];
if (!arg) {
  console.error('Usage: node download.mjs <drive-file-id-or-url> [output-path]');
  process.exit(1);
}

const FILE_ID = arg.match(/[-\w]{25,}/) ?
  (arg.includes('/d/') ? arg.match(/\/d\/([-\w]+)/)[1] : arg.match(/[-\w]{25,}/)[0])
  : (() => { console.error('Cannot parse file ID from:', arg); process.exit(1); })();

const OUTPUT = process.argv[3] || `/tmp/drive-${FILE_ID}.m4a`;
const DRIVE_URL = `https://drive.google.com/file/d/${FILE_ID}/view`;

console.error(`File ID : ${FILE_ID}`);
console.error(`Output  : ${OUTPUT}`);

// ── CDP helpers ───────────────────────────────────────────────────────────────

function findDevToolsPort() {
  const home = homedir();
  const candidates = [
    resolve(home, 'Library/Application Support/BraveSoftware/Brave-Browser/DevToolsActivePort'),
    resolve(home, 'Library/Application Support/BraveSoftware/Brave-Browser/Default/DevToolsActivePort'),
    resolve(home, 'Library/Application Support/Google/Chrome/DevToolsActivePort'),
    resolve(home, 'Library/Application Support/Chromium/DevToolsActivePort'),
    // Linux
    resolve(home, '.config/BraveSoftware/Brave-Browser/DevToolsActivePort'),
    resolve(home, '.config/google-chrome/DevToolsActivePort'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      const lines = readFileSync(p, 'utf8').trim().split('\n');
      if (lines.length >= 2) return { port: parseInt(lines[0]), path: lines[1] };
    }
  }
  throw new Error(
    'No DevToolsActivePort found.\n' +
    'Enable remote debugging in your browser:\n' +
    '  Brave:  brave://inspect/#devices → toggle the switch\n' +
    '  Chrome: chrome://inspect/#devices → toggle "Discover network targets"'
  );
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.cmdId = 1;
    this.pending = new Map();
    this.ws.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg);
        this.pending.delete(msg.id);
      }
    });
  }

  async open() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
    });
    return this;
  }

  send(method, params = {}, sessionId = null) {
    return new Promise(resolve => {
      const id = this.cmdId++;
      this.pending.set(id, resolve);
      const msg = { id, method, params };
      if (sessionId) msg.sessionId = sessionId;
      this.ws.send(JSON.stringify(msg));
    });
  }

  onEvent(sessionId, method, handler) {
    this.ws.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.method === method && (!sessionId || msg.sessionId === sessionId)) {
        handler(msg.params);
      }
    });
  }

  close() { this.ws.close(); }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const { port, path: wsPath } = findDevToolsPort();
  const WS_URL = `ws://127.0.0.1:${port}${wsPath}`;
  console.error(`CDP     : ${WS_URL}`);

  const cdp = await new CDP(WS_URL).open();

  // ── 1. List targets, find or open Drive file tab ──────────────────────────

  const { result: { targetInfos } } = await cdp.send('Target.getTargets');
  // Prefer the Drive file viewer tab (drive.google.com/file/d/<id>) over stale
  // videoplayback tabs that may also contain the file ID in their URL.
  let driveTarget = targetInfos.find(t => t.url?.includes('drive.google.com/file/d/') && t.url?.includes(FILE_ID))
    || targetInfos.find(t => t.url?.includes(FILE_ID));

  if (!driveTarget) {
    console.error('Drive tab not found — opening new tab...');
    const { result: { targetId } } = await cdp.send('Target.createTarget', { url: DRIVE_URL });
    await new Promise(r => setTimeout(r, 6000)); // wait for page load
    const { result: { targetInfos: updated } } = await cdp.send('Target.getTargets');
    driveTarget = updated.find(t => t.targetId === targetId);
  } else {
    console.error(`Drive tab: ${driveTarget.title.substring(0, 60)}`);
  }

  // ── 2. Attach to Drive tab, enable Network, intercept manifest ────────────

  const { result: { sessionId: driveSession } } = await cdp.send(
    'Target.attachToTarget', { targetId: driveTarget.targetId, flatten: true }
  );

  await cdp.send('Network.enable', {}, driveSession);

  const manifestPromise = new Promise((resolve, reject) => {
    const seen = new Map();

    cdp.onEvent(driveSession, 'Network.responseReceived', params => {
      if (params.response.url.includes('workspacevideo-pa') && params.response.url.includes('playback')) {
        seen.set(params.requestId, true);
      }
    });

    cdp.onEvent(driveSession, 'Network.loadingFinished', async params => {
      if (!seen.has(params.requestId)) return;
      try {
        const body = await cdp.send('Network.getResponseBody', { requestId: params.requestId }, driveSession);
        const raw = body.result.base64Encoded
          ? Buffer.from(body.result.body, 'base64').toString('utf8')
          : body.result.body;
        const data = JSON.parse(raw);
        const player = JSON.parse(data.mediaStreamingData.serializedHouseBrandPlayerResponse);
        // Prefer itag 140 (audio-only m4a ~128kbps) — smallest, best for transcription
        // Fall back to itag 18 (360p progressive video+audio)
        const fmt = player.streamingData.adaptiveFormats.find(f => f.itag === 140)
                 || player.streamingData.formats.find(f => f.itag === 18);
        if (!fmt) { reject(new Error('No suitable format found in manifest')); return; }
        resolve({ url: fmt.url, size: parseInt(fmt.contentLength), itag: fmt.itag, mime: fmt.mimeType });
      } catch (e) { reject(e); }
    });

    setTimeout(() => reject(new Error('Manifest timeout after 15s')), 15000);
  });

  console.error('Reloading Drive tab to capture manifest...');
  await cdp.send('Page.reload', { ignoreCache: false }, driveSession);

  const { url: AUDIO_URL, size: SIZE, itag, mime } = await manifestPromise;
  console.error(`Manifest: itag=${itag} mime="${mime}" size=${(SIZE/1024/1024).toFixed(1)}MB`);

  // ── 3. Get session cookies and user-agent from the Drive tab ─────────────
  // Cookies are browser-wide — no need to open a separate audio tab.

  const { result: { cookies } } = await cdp.send(
    'Network.getCookies',
    { urls: [new URL(AUDIO_URL).origin] },
    driveSession
  );
  const cookieStr = cookies.map(c => `${c.name}=${c.value}`).join('; ');
  console.error(`Cookies : ${cookies.length} cookies for ${new URL(AUDIO_URL).hostname}`);

  // Get actual Brave version from user-agent to use correct sec-ch-ua
  const { result: { result: { value: userAgent } } } = await cdp.send(
    'Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true }, driveSession
  );
  const chromeVersion = userAgent.match(/Chrome\/([\d.]+)/)?.[1]?.split('.')[0] || '146';
  console.error(`Browser : Chrome/${chromeVersion} (from user-agent)`);

  cdp.close();

  // ── 4. Download in 8 parallel chunks ──────────────────────────────────────

  const CHUNKS = 8;
  const CHUNK_SIZE = Math.floor(SIZE / CHUNKS);
  const headers = [
    '-H', `Referer: ${AUDIO_URL}`,
    '-H', `User-Agent: ${userAgent}`,
    '-H', `sec-ch-ua: "Chromium";v="${chromeVersion}", "Not-A.Brand";v="24", "Brave";v="${chromeVersion}"`,
    '-H', 'sec-ch-ua-mobile: ?0',
    '-H', 'sec-ch-ua-platform: "macOS"',
    '-b', cookieStr,
  ];

  console.error(`Downloading ${CHUNKS} chunks in parallel...`);
  const chunkFiles = [];

  const downloads = Array.from({ length: CHUNKS }, (_, i) => {
    const start = i * CHUNK_SIZE;
    const end = i === CHUNKS - 1 ? SIZE - 1 : (i + 1) * CHUNK_SIZE - 1;
    const outFile = `/tmp/drive-chunk-${i}.bin`;
    chunkFiles.push(outFile);

    return execFileP('curl', [
      '-s', '--max-time', '120',
      '--range', `${start}-${end}`,
      ...headers,
      '-o', outFile,
      AUDIO_URL
    ]).then(() => process.stderr.write(`  chunk ${i} ✓\n`))
      .catch(e => { throw new Error(`Chunk ${i} failed: ${e.message}`); });
  });

  await Promise.all(downloads);

  // ── 5. Assemble chunks ────────────────────────────────────────────────────

  console.error('Assembling...');
  const { readFile } = await import('fs/promises');
  const fd = await open(OUTPUT, 'w');
  for (const f of chunkFiles) {
    const chunk = await readFile(f);
    await fd.write(chunk);
  }
  await fd.close();

  const { statSync } = await import('fs');
  const { size: finalSize } = statSync(OUTPUT);
  if (finalSize < SIZE * 0.99) throw new Error(`Output too small: ${finalSize} vs expected ${SIZE}`);

  console.error(`\nDone: ${OUTPUT} (${(finalSize/1024/1024).toFixed(1)} MB)`);
  console.log(OUTPUT);
}

main().catch(e => { console.error('Error:', e.message); process.exit(1); });
