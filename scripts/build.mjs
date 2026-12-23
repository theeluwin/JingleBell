import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { compile } from './compile.mjs';
import { dist, gameFiles } from './assets.mjs';

compile();
const files = await gameFiles();
await rm(dist, { recursive: true, force: true });
for (const [name, source] of files) {
  const target = join(dist, name);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);
}
console.log('Pages build: dist/');
