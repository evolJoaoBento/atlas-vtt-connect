// Generated boundary stand-in (scripts/sync-atlas-shared.mjs). Atlas's utils/hashing.ts is not copied: `fnv1a32` is lifted from it unchanged.

/**
 * 32-bit FNV-1a over the UTF-16 code units of `text`, unsigned, not
 * cryptographic: the same text always gives the same number. Names
 * thumbnails and seeds dice throws.
 */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
