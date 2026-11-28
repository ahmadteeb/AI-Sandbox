// Creates placeholder icons ONLY when missing — never overwrites user icons.
import { existsSync, writeFileSync } from 'node:fs';
import { placeholderPng, placeholderSvg } from './icons.mjs';

for (const [file, make] of [
  ['media/icon.png', placeholderPng],
  ['media/activitybar.svg', () => placeholderSvg],
]) {
  if (existsSync(file)) console.log(`keep ${file} (exists)`);
  else {
    writeFileSync(file, make(), { flag: 'wx' });
    console.log(`created placeholder ${file}`);
  }
}
