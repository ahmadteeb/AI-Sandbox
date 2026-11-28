// Warns (never fails) when placeholder icons are still in use.
import { existsSync, readFileSync } from 'node:fs';
import { placeholderPng, placeholderSvg } from './icons.mjs';

const checks = [
  ['media/icon.png', () => placeholderPng()],
  ['media/activitybar.svg', () => Buffer.from(placeholderSvg)],
];
for (const [file, make] of checks) {
  if (!existsSync(file)) console.warn(`warning: ${file} is missing — run "node scripts/gen-icons.mjs"`);
  else if (readFileSync(file).equals(make()))
    console.warn(`warning: ${file} is a placeholder — replace it with your own icon`);
}
