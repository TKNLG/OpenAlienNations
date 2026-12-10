// Writes THIRD-PARTY.txt for the desktop window host (desktop/): every Rust crate compiled into
// OpenAlienNations.exe for the given target, with its license and the license texts the crates
// ship (each distinct text once), plus the Microsoft WebView2 loader that the MSVC build links in.
// Build-time-only crates (build scripts, procedural macros) are left out.
//
//   node tools/desktop/third-party.mjs <out.txt> [--target x86_64-pc-windows-msvc] [--offline]

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const args = process.argv.slice(2);
const out = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--target');
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : 'x86_64-pc-windows-msvc';
if (!out) { console.error('usage: third-party.mjs <out.txt> [--target <triple>] [--offline]'); process.exit(2); }

const meta = JSON.parse(execFileSync('cargo', [
  'metadata', '--format-version', '1', '--manifest-path', join(root, 'desktop', 'Cargo.toml'),
  '--filter-platform', target, ...(args.includes('--offline') ? ['--offline'] : []),
], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

const pkgs = new Map(meta.packages.map(p => [p.id, p]));
const nodes = new Map(meta.resolve.nodes.map(n => [n.id, n]));
// what is linked into the program: normal dependencies, reached through normal dependencies
const used = new Set();
const todo = [meta.resolve.root];
while (todo.length) {
  const id = todo.pop();
  if (used.has(id)) continue;
  used.add(id);
  for (const d of nodes.get(id).deps) if (d.dep_kinds.some(k => k.kind === null)) todo.push(d.pkg);
}
used.delete(meta.resolve.root);
const crates = [...used].map(id => pkgs.get(id))
  .filter(p => !p.targets.some(t => t.kind.includes('proc-macro')))
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** license text (whitespace collapsed) -> the text as first found and the crates that ship it */
const texts = new Map();
const add = (text, who) => {
  const key = text.replace(/\s+/g, ' ').trim();
  if (!texts.has(key)) texts.set(key, { text: text.replace(/\r/g, '').trim(), who: [] });
  texts.get(key).who.push(who);
};
const lines = [];
for (const p of crates) {
  const who = `${p.name} ${p.version}`;
  lines.push(`${who.padEnd(42)} ${p.license ?? '(no license stated)'}${p.repository ? `  ${p.repository}` : ''}`);
  const dir = dirname(p.manifest_path);
  const files = readdirSync(dir).filter(f => /^(licen[cs]e|copying|notice)/i.test(f)).sort();
  for (const f of files) add(readFileSync(join(dir, f), 'utf8'), `${who} (${f})`);
  if (!files.length) {
    // the package ships no license file: the stated license with a generic copyright line
    if (p.license !== 'MIT') throw new Error(`${who}: no license file and license ${p.license}; add its text here`);
    add(`MIT License\n\nCopyright (c) the ${p.name} authors${p.repository ? ` (${p.repository})` : ''}\n\n${MIT}`, `${who} (no license file in the package; MIT as stated)`);
  }
}
if (target.endsWith('-msvc')) {
  add(readFileSync(join(here, 'licenses', 'Microsoft.Web.WebView2.txt'), 'utf8'),
    'Microsoft WebView2 loader (WebView2LoaderStatic.lib, linked in by webview2-com-sys; from the Microsoft.Web.WebView2 SDK)');
}

let txt = `Third-party software in OpenAlienNations.exe (the desktop window)
==================================================================

OpenAlienNations itself is licensed under the GNU General Public License, version 3 or later
(LICENSE.txt). The window program is built from these Rust crates, each under the license named
here; their license texts follow.${target.endsWith('-msvc') ? ' It also contains the Microsoft WebView2 loader.' : ''}
backend.exe contains Node.js (https://nodejs.org, MIT license with the licenses of its bundled
components; https://github.com/nodejs/node/blob/main/LICENSE).

${lines.join('\n')}
`;
for (const { text, who } of texts.values()) {
  txt += `\n\n${'-'.repeat(98)}\nUsed by: ${who.join(', ')}\n${'-'.repeat(98)}\n\n${text}\n`;
}
writeFileSync(out, txt);
console.log(`${out}: ${crates.length} crates, ${texts.size} license texts, ${(txt.length / 1024).toFixed(0)} KB`);
