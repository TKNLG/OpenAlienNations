// Which builds can play together (docs/architecture/desktop-client.md 5.5). The server and the
// page both import this file, so a page an old build left in a browser cache is refused as well
// as an old server.

/** bump when a message changes in a way that older builds cannot read */
export const PROTOCOL_VERSION = 1;

/** the build's version: build.mjs writes package.json's version here; run from the sources it
 *  stays 'dev' (as the server's own version does) */
export const BUILD_VERSION: string = 'dev';

/** true when a peer's `hello` or `welcome` comes from a build this one can play with */
export function compatible(m: { version?: unknown; proto?: unknown }): boolean {
  return m.proto === PROTOCOL_VERSION && m.version === BUILD_VERSION;
}
