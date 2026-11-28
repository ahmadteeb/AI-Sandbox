// Checks every catalog extension against Marketplace and Open VSX and reports mismatches with `registries`.
// Network required; run manually when editing catalog.json: node scripts/verify-catalog.mjs
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync('src/catalog/catalog.json', 'utf8'));
const onOpenVsx = async (id) => (await fetch(`https://open-vsx.org/api/${id.replace('.', '/')}`)).ok;
async function onMarketplace(id) {
  const r = await fetch('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=3.0-preview.1' },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: id }] }], flags: 0 }),
  });
  return ((await r.json()).results?.[0]?.extensions ?? []).length > 0;
}
let bad = 0;
for (const e of catalog.filter((x) => x.kind === 'extension')) {
  const actual = [
    (await onMarketplace(e.extensionId)) && 'marketplace',
    (await onOpenVsx(e.extensionId)) && 'openvsx',
  ].filter(Boolean);
  const ok = JSON.stringify(actual) === JSON.stringify(e.registries);
  if (!ok) bad++;
  console.log(
    `${ok ? 'ok ' : 'FIX'} ${e.extensionId}: catalog=${e.registries.join(',')} actual=${actual.join(',') || 'none'}`,
  );
}
process.exit(bad ? 1 : 0);
