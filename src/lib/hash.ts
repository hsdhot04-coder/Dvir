/**
 * File and string fingerprinting, used to say "you already imported this exact
 * file on Mar 3" before doing any parsing work.
 *
 * Non-cryptographic on purpose: this is a "have I seen this before" check, not a
 * security boundary, and it must be fast and synchronous over a few MB.
 *
 * Implemented as two independent FNV-1a 32-bit passes with different offset
 * bases, concatenated into 64 bits. Doing it this way keeps every intermediate
 * value inside the 32-bit integer range that JS bitwise ops actually operate on
 * — a hand-rolled 64-bit multiply in floating point silently loses precision.
 */

const OFFSET_A = 0x811c9dc5;
const OFFSET_B = 0x01000193;

function fnv1a32(bytes: Uint8Array, offset: number): number {
  let h = offset >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    // h *= PRIME, done with shifts to stay in 32-bit integer space.
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}

/** 64-bit hex digest of a byte buffer. */
export function fnv1a64(bytes: Uint8Array): string {
  const a = fnv1a32(bytes, OFFSET_A);
  const b = fnv1a32(bytes, OFFSET_B * 2 + 1);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

export function hashString(s: string): string {
  return fnv1a64(new TextEncoder().encode(s));
}

/** Hash a File's contents. */
export async function hashFile(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  return fnv1a64(new Uint8Array(buf));
}
