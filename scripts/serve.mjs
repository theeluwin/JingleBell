import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { root, compile } from './compile.mjs';
import { dist, filesIn, gameFiles } from './assets.mjs';

const { values } = parseArgs({
  options: {
    port: { type: 'string' },
    host: { type: 'string', default: '127.0.0.1' },
    preview: { type: 'boolean' },
  },
});
const base = values.preview ? '/jingle-bell/' : '/';
const port = Number(values.port ?? process.env.PORT ?? (values.preview ? 4174 : 4173));
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port');

const mime = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.txt': 'text/plain',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

async function developmentFiles() {
  compile();
  const files = await gameFiles();
  files.set('lab/', join(root, 'scripts/lab/index.html'));
  files.set('lab/lab.js', join(root, 'scripts/lab/lab.js'));
  return files;
}

let files;
if (values.preview) {
  files = new Map((await filesIn(dist)).map((name) => [name, join(dist, name)]));
} else {
  files = await developmentFiles();
  let timer;
  for (const dir of ['design', 'resources']) {
    watch(join(root, dir), { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          files = await developmentFiles();
          console.log('Ready. Refresh the page.');
        } catch (error) {
          files = null;
          console.error(error.message);
        }
      }, 180);
    });
  }
}

createServer(async (req, res) => {
  function reply(code, message) {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(message);
  }
  if (!['GET', 'HEAD'].includes(req.method)) return reply(405, 'Method not allowed');
  if (!files) return reply(503, 'Invalid design. Check the terminal.');
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (values.preview && path === base.slice(0, -1)) {
      res.writeHead(308, { Location: base });
      return res.end();
    }
    const file = path.startsWith(base) && files.get(path.slice(base.length) || 'index.html');
    if (!file) return reply(404, 'Not found');
    const type = mime[extname(file)];
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type,
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    reply(400, 'Invalid request');
  }
}).listen(port, values.host, () => console.log('http://' + values.host + ':' + port + base));
