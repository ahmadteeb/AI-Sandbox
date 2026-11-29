// Prints the CHANGELOG.md section for a version: node scripts/release-notes.mjs 1.2.3
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function notesFor(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex(
    (l) =>
      l
        .trim()
        .replace(/^##\s*\[?v?/, '')
        .replace(/\].*$/, '') === version && l.startsWith('##'),
  );
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join('\n')
    .trim();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const version = process.argv[2];
  if (!version) {
    console.error('usage: release-notes.mjs <version>');
    process.exit(1);
  }
  const notes = notesFor(readFileSync('CHANGELOG.md', 'utf8'), version);
  console.log(notes || `Release ${version}. See the commit history for details.`);
}
