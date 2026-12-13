import type { LookupAddress } from "node:dns";
import type { IncomingMessage } from "node:http";
import type { LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import { isPrivateAddress } from "./addresses.ts";

export class PrivateAddressError extends Error {
  constructor() { super("The host does not resolve to a public address"); this.name = "PrivateAddressError"; }
}
export type Resolve = (host: string) => Promise<LookupAddress[]>;
const system: Resolve = async (host) => (await import("node:dns/promises")).lookup(host, { all: true });

/** Every address a name has, or an error when there is none or any of them is private. */
export async function publicAddresses(host: string, resolve: Resolve = system): Promise<LookupAddress[]> {
  const found = await resolve(host).catch(() => []);
  if (found.length === 0 || found.some((a) => isPrivateAddress(a.address))) throw new PrivateAddressError();
  return found;
}

/**
 * Looks a name up for the connection itself. A check made before the download can be answered differently from the download that follows,
 * so the address that was checked has to be the one that is connected to.
 */
export const publicLookup = (resolve: Resolve = system): LookupFunction => (host, options, done) => {
  publicAddresses(host, resolve).then(
    (found) => (options.all ? done(null, found) : done(null, found[0]!.address, found[0]!.family)),
    (e: Error) => done(e, "", 4),
  );
};

export interface PublicResponse { status: number; headers: IncomingMessage["headers"]; body: Readable }
/** One GET to a public address, without following redirects. The address in `url` must have passed assertPublicUrl: names are checked here, plain numbers are not. */
export async function getPublic(url: URL, signal: AbortSignal, resolve?: Resolve): Promise<PublicResponse> {
  const [{ request }, zlib] = await Promise.all([url.protocol === "https:" ? import("node:https") : import("node:http"), import("node:zlib")]);
  const res = await new Promise<IncomingMessage>((done, fail) => {
    // A connection that is kept open could be reused without a new lookup
    request(url, { signal, agent: false, lookup: publicLookup(resolve), headers: { accept: "*/*", "accept-encoding": "gzip, deflate, br", "user-agent": "Mozilla/5.0 (compatible)" } }, done).on("error", fail).end();
  });
  const packed = res.headers["content-encoding"]?.toLowerCase();
  const unpack = packed === "gzip" || packed === "x-gzip" ? zlib.createGunzip() : packed === "br" ? zlib.createBrotliDecompress() : packed === "deflate" ? zlib.createInflate() : null;
  if (unpack) res.on("error", (e) => unpack.destroy(e)).pipe(unpack);
  return { status: res.statusCode ?? 0, headers: res.headers, body: unpack ?? res };
}
