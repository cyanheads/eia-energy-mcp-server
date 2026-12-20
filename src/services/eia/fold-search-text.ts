/** @fileoverview Comparison form shared by search and facet value windows. */

/** Keep the original text for rendering, identifiers and legacy series lookup. */
export function foldSearchText(text: string): string {
  return text
    .replace(/\p{M}+/gu, '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\p{Pd}−]/gu, '-')
    .replace(/\bu\.s\.(?!\w)/g, 'us')
    .replace(/\s+/g, ' ')
    .trim();
}
