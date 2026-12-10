// Compares two players' desync reports, the files of "Bericht speichern" in the desync box
// (src/net/desync-report.ts, docs/architecture/multiplayer.md): the machines, the commands,
// the first checkpoint whose hash differs with the parts behind it, and the snapshot fields.
//
//   node --experimental-strip-types --no-warnings tools/desync-diff.ts <a.json.gz> <b.json.gz> [fields]
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { compareReports, REPORT_FORMAT, type DesyncReport } from '../src/net/desync-report.ts';

function load(file: string): DesyncReport {
  let bytes = new Uint8Array(readFileSync(file));
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  const r = JSON.parse(new TextDecoder().decode(bytes)) as DesyncReport;
  if (r.format !== REPORT_FORMAT) throw new Error(`${file}: not a desync report`);
  return r;
}

const [fa, fb, fields] = process.argv.slice(2);
if (!fa || !fb) { console.error('usage: desync-diff.ts <report A> <report B> [fields to list, default 40]'); process.exit(2); }
console.log(compareReports(load(fa), load(fb), Number(fields) || 40).join('\n'));
