// A resync's world on the wire (docs/architecture/multiplayer.md "Resync"): the JSON text
// gzip-compressed, in base64, cut into parts that each fit one lobby message (the server and the
// desktop relay refuse messages over ws.ts MAX_MESSAGE, 64 KiB). Web APIs only, so it runs in the
// page and in Node's tests alike.

/** characters of base64 per part: with the message around it well under 64 KiB */
export const STATE_PART = 48 * 1024;
/** most parts a resync may have (the server's limit too): 6 MiB of base64, far above any world */
export const STATE_PARTS_MAX = 128;

/** `json` packed into parts of at most STATE_PART characters */
export async function packState(json: string): Promise<string[]> {
  const gz = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let bin = '';
  for (let i = 0; i < gz.length; i += 0x8000) bin += String.fromCharCode(...gz.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  const parts: string[] = [];
  for (let i = 0; i < b64.length; i += STATE_PART) parts.push(b64.slice(i, i + STATE_PART));
  return parts.length ? parts : [''];
}

/** the JSON text of packed parts; throws on damaged data */
export async function unpackState(parts: string[]): Promise<string> {
  const bin = atob(parts.join(''));
  const gz = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
  return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
