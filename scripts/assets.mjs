import { readdir, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './compile.mjs';

export const dist = resolve(root, 'dist');

export async function filesIn(folder, prefix = '') {
  const paths = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isSymbolicLink()) throw Error('Linked asset: ' + name);
    if (entry.isDirectory()) paths.push(...(await filesIn(join(folder, entry.name), name + '/')));
    else if (entry.isFile()) paths.push(name);
  }
  return paths;
}

// Development and Pages share this public file list. Only active music is served.
export async function gameFiles() {
  const game = join(root, 'game');
  const files = new Map();
  for (const file of await filesIn(game)) {
    if (/(^|\/)(\.|_qa-)/.test(file)) continue;
    if (file === 'index.html' || /\.(js|css)$/.test(file)) files.set(file, join(game, file));
  }
  files.set('audio/CREDITS.txt', join(game, 'generated/CREDITS.txt'));
  const catalog = pathToFileURL(join(game, 'generated/resources.js'));
  catalog.searchParams.set('mtime', (await lstat(catalog)).mtimeMs);
  const { default: music } = await import(catalog);
  for (const { sources } of Object.values(music.tracks)) {
    for (const source of sources) {
      const path = decodeURIComponent(source);
      if (!/^\.\/audio\/[\p{L}\p{N}_-][\p{L}\p{N}_. ()-]*\.(mp3|ogg|wav)$/u.test(path))
        throw Error('Invalid audio URL: ' + source);
      files.set(path.slice(2), join(root, 'resources/music', path.slice('./audio/'.length)));
    }
  }
  return files;
}
