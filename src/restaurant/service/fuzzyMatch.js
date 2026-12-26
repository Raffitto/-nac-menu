function closeEnough(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (left.length > right.length) i += 1;
    else if (right.length > left.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (left.length - i) + (right.length - j) <= 1;
}

export function fuzzyMatch(text, query) {
  const haystack = String(text || "").trim().toLowerCase();
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return true;
  if (haystack.includes(needle)) return true;
  if (closeEnough(haystack, needle)) return true;
  return haystack.split(/\s+/).some((word) => closeEnough(word, needle));
}
