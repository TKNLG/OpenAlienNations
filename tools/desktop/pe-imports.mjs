// Lists the DLLs a Windows executable imports (normal and delay-loaded), from its PE headers.
// Used by the release workflow to check that the window host needs no DLL beyond Windows' own:
//
//   node tools/desktop/pe-imports.mjs <file.exe> [--forbid WebView2Loader.dll ...]
//
// Exits with 1 when the file imports a forbidden DLL (names compared without case).

import { readFileSync } from 'node:fs';

export function peImports(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (v.getUint16(0, true) !== 0x5a4d) throw new Error('not an executable (no MZ header)');
  const pe = v.getUint32(0x3c, true);
  if (v.getUint32(pe, true) !== 0x4550) throw new Error('no PE header');
  const sections = v.getUint16(pe + 6, true), optSize = v.getUint16(pe + 20, true), opt = pe + 24;
  const magic = v.getUint16(opt, true);
  const dirs = opt + (magic === 0x20b ? 112 : 96);
  const table = opt + optSize;
  const offsetOf = rva => {
    for (let i = 0; i < sections; i++) {
      const s = table + i * 40;
      const va = v.getUint32(s + 12, true), size = Math.max(v.getUint32(s + 8, true), v.getUint32(s + 16, true));
      if (rva >= va && rva < va + size) return rva - va + v.getUint32(s + 20, true);
    }
    throw new Error(`address 0x${rva.toString(16)} is in no section`);
  };
  const cstr = off => { let e = off; while (buf[e]) e++; return new TextDecoder().decode(buf.subarray(off, e)); };
  const names = [];
  // import directory (1): 20-byte descriptors, name at +12; delay imports (13): 32 bytes, name at +4
  for (const [dir, size, nameAt] of [[1, 20, 12], [13, 32, 4]]) {
    const rva = v.getUint32(dirs + dir * 8, true);
    if (!rva) continue;
    for (let d = offsetOf(rva); ; d += size) {
      const name = v.getUint32(d + nameAt, true);
      if (!name) break;
      names.push(cstr(offsetOf(name)));
    }
  }
  return [...new Set(names)];
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('pe-imports.mjs')) {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) { console.error('usage: pe-imports.mjs <file.exe> [--forbid name.dll ...]'); process.exit(2); }
  const forbid = rest.filter((a, i) => rest[i - 1] === '--forbid').map(s => s.toLowerCase());
  const names = peImports(readFileSync(file));
  console.log(names.join('\n'));
  const bad = names.filter(n => forbid.includes(n.toLowerCase()));
  if (bad.length) { console.error(`${file} imports ${bad.join(', ')}`); process.exit(1); }
}
