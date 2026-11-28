// Open VSX has no dry-run: build the same VSIX that `ovsx publish` would upload and validate it. Never publishes.
import { createVSIX } from '@vscode/vsce';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const problems = [];
if (!pkg.repository) problems.push('package.json has no repository (ovsx requires one)');
if (!pkg.license || !existsSync('LICENSE')) problems.push('missing license');
if (/!\[[^\]]*]\([^)]*\.svg\)/i.test(existsSync('README.md') ? readFileSync('README.md', 'utf8') : ''))
  problems.push('README contains SVG images');
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
mkdirSync('out', { recursive: true });
const packagePath = `out/${pkg.name}-${pkg.version}-openvsx.vsix`;
await createVSIX({ packagePath, dependencies: false });
console.log(
  `Open VSX package ready: ${packagePath} (publish manually with: npx ovsx publish ${packagePath})`,
);
