// Match on the original UTF-16 text. Offsets into lowercased or normalized copies
// can point at the wrong character when Unicode case conversion changes length.
export function literalMatcher(value: string, wholeToken = false) {
  const term = value.trim();
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const left = wholeToken && /^[a-z0-9]/i.test(term);
  const right = wholeToken && /[a-z0-9]$/i.test(term);
  return (text: string, from = 0) => {
    if (!term) return;
    re.lastIndex = from;
    let hit;
    while ((hit = re.exec(text))) {
      const start = hit.index;
      const end = re.lastIndex;
      if (left && /[a-z0-9]/i.test(text[start - 1] ?? "")) continue;
      if (right && /[a-z0-9]/i.test(text[end] ?? "")) continue;
      return { start, end };
    }
  };
}

export function contextRange(text: string, hit: { start: number; end: number }, margin = 52) {
  let start = Math.max(0, hit.start - margin);
  let end = Math.min(text.length, hit.end + margin);
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start])) start--;
  if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end++;
  return { start, end };
}
