// Check the actual Pages artifact in memory. A server rooted at "/" can hide
// accidental site-root links that break once the game lives under /repo/.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { dist as root, filesIn } from './assets.mjs';

assert(vm.SourceTextModule, 'Use node --experimental-vm-modules scripts/validate-pages.mjs');
const files = new Set(await filesIn(root));
const text = new Map();
const soundFile = /^audio\/.+\.(?:mp3|ogg|wav)$/;
for (const file of files) {
  assert(
    !/(^|\/)(?:\.|_qa-|(?:scripts|design|lab|tests|node_modules)\/)/i.test(file),
    `Private path in Pages artifact: ${file}`
  );
  assert(
    file === 'index.html' ||
      /\.(?:js|css)$/.test(file) ||
      soundFile.test(file) ||
      file === 'audio/CREDITS.txt',
    `Unexpected Pages file: ${file}`
  );
  const disk = resolve(root, file);
  const info = await stat(disk);
  assert(info.isFile() && info.size, `Missing or empty Pages asset: ${file}`);
  if (/\.(?:js|css|html)$/.test(file)) text.set(file, await readFile(disk, 'utf8'));
}

const html = text.get('index.html')?.replace(/<!--[\s\S]*?-->/g, '');
assert(html && !/<base\b/i.test(html), 'Pages needs index.html with document-relative URLs');
// The game ships plain HTML, stylesheets and static ES modules. Follow only
// resource-bearing attributes, including the user-visible credits link.
const links = [...html.matchAll(/<(script|a|link|img|source|use)\b[^>]*>/gi)].flatMap(([tag, type]) => {
  const ref = /\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  if (!ref) return [];
  return [{ tag, type: type.toLowerCase(), url: ref[1] ?? ref[2] ?? ref[3] }];
});

async function verify(base, entry) {
  const documentURL = new URL(entry, base);
  const seen = new Set(['index.html']);
  const modules = new Map();
  const styles = new Set();
  let webfont = false;
  const mount = new URL(base).pathname;
  function locate(ref, parent) {
    const message = `${parent} → ${ref}`;
    assert(
      typeof ref === 'string' &&
        ref.trim() &&
        !/^(?:\/|[a-z][\w+.-]*:)/i.test(ref.trim()) &&
        !/\\|%2f|%5c/i.test(ref),
      `Use a relative asset URL: ${message}`
    );
    const url = new URL(ref, parent);
    assert(url.href.startsWith(base), `Escapes Pages base: ${message}`);
    // The URL may carry a content revision. Match its decoded path against the
    // exact case on disk so that Korean filenames and encoded spaces also work.
    const file = decodeURIComponent(url.pathname.slice(mount.length));
    assert(files.has(file), `Missing Pages resource: ${message}`);
    seen.add(file);
    return { file, url };
  }

  function stylesheet(file, url) {
    if (styles.has(file)) return;
    styles.add(file);
    const css = text.get(file).replace(/\/\*[\s\S]*?\*\//g, '');
    const refs = /(?:url\(\s*|@import\s+(?=["']))(?:"([^"]+)"|'([^']+)'|([^\s'")]+))/gi;
    for (const [, a, b, c] of css.matchAll(refs)) {
      const ref = a ?? b ?? c;
      if (ref.startsWith('#')) continue;
      if (
        file === 'font.css' &&
        ref.startsWith('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@') &&
        ref.endsWith('.woff2')
      ) {
        webfont = true;
        continue;
      }
      const next = locate(ref, url);
      if (next.file.endsWith('.css')) stylesheet(next.file, next.url);
    }
  }

  // Link, but do not execute, the browser entry point. Node checks imported
  // names as well as file presence. A modulepreload alone is not an import.
  function moduleFor({ file, url }) {
    assert(file.endsWith('.js'), `Invalid module URL: ${url}`);
    if (!modules.has(file)) {
      modules.set(file, new vm.SourceTextModule(text.get(file), { identifier: url.href }));
    }
    return modules.get(file);
  }
  let app;
  let credits = false;
  for (const { tag, type, url } of links) {
    if (url.startsWith('#')) continue;
    const next = locate(url, documentURL);
    if (type === 'script' && next.file === 'app.js') {
      assert(/\stype\s*=\s*["']?module\b/i.test(tag), 'app.js must load as an ES module');
      app = moduleFor(next);
    }
    if (type === 'a' && next.file === 'audio/CREDITS.txt') credits = true;
    if (type === 'link' && /\srel\s*=\s*["']?stylesheet\b/i.test(tag)) {
      assert(next.file.endsWith('.css'), 'Expected a CSS stylesheet');
      stylesheet(next.file, next.url);
    }
  }
  assert(app, 'No app.js script in index.html');
  assert(credits, 'Missing link to audio/CREDITS.txt');
  assert(webfont, 'Missing Pretendard webfont');
  await app.link((specifier, parent) => {
    assert(
      /^\.{1,2}\//.test(specifier),
      `Use a relative JS import: ${parent.identifier} → ${specifier}`
    );
    return moduleFor(locate(specifier, parent.identifier));
  });

  // Read the runtime track catalog from the built graph, without consulting
  // authoring YAML, the source tree or a local server. fetch() is page-relative.
  const music = modules.get('music.js');
  assert(music, 'The game entry point does not import music.js');
  await music.evaluate();
  const tracks = Object.entries(music.namespace.MUSIC_TRACKS);
  assert(tracks.length, 'No music tracks found');
  for (const [id, { sources }] of tracks) {
    assert(Array.isArray(sources) && sources.length, `No audio source for ${id}`);
    for (const source of sources) {
      const { file } = locate(source, documentURL);
      assert(soundFile.test(file), `Invalid music URL for ${id}: ${source}`);
    }
  }
  for (const file of files) {
    if (file.endsWith('.js')) assert(modules.has(file), `Unreachable Pages module: ${file}`);
    if (file.endsWith('.css')) assert(styles.has(file), `Unreachable stylesheet: ${file}`);
    assert(seen.has(file), `Unreferenced file in Pages artifact: ${file}`);
  }
}

const paths = ['/', '/jingle-bell/', '/projects/winter/jingle-bell/'];
for (const path of paths) {
  for (const entry of ['', 'index.html']) await verify('https://example.github.io' + path, entry);
}
console.log(`Validated Pages: ${files.size} assets, ${paths.length * 2} root and subpath entry URLs.`);
