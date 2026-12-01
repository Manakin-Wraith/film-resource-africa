// Pure focus derivation: which editorial focus(es) an opportunity belongs to.
// Returns null when neither flag is set (the caller should reject the row).
export function deriveFocus({ africa, ai } = {}) {
  if (africa && ai) return 'both';
  if (africa) return 'africa';
  if (ai) return 'ai';
  return null;
}
