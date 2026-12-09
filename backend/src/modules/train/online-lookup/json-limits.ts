// RailCore's response envelope contains a mostly flat station list. Allow
// 1,000 route points with up to 40 fields on average, plus envelope headroom.
export const railJsonLimits = {
  depth: 16,
  entries: 50_000,
  array: 1_000,
  object: 128,
} as const;

type Container = { close: "}" | "]"; entries: number };

export function withinRailJsonLimits(text: string) {
  const stack: Container[] = [];
  let total = 0;
  const stringMarker = /["\\]/g;

  for (let index = 0; index < text.length; index++) {
    const token = text[index];
    const current = stack.at(-1);
    if (token === "}" || token === "]") {
      if (stack.pop()?.close !== token) return false;
      continue;
    }
    if (token === " " || token === "\r" || token === "\n" || token === "\t")
      continue;
    if (current && (current.entries === 0 || token === ",")) {
      current.entries++;
      if (
        ++total > railJsonLimits.entries ||
        current.entries >
          (current.close === "]" ? railJsonLimits.array : railJsonLimits.object)
      )
        return false;
    }
    if (token === '"') {
      // Skip plain string content in the regex engine, keeping escaped quotes
      // out of the structural count even for malformed JSON.
      stringMarker.lastIndex = index + 1;
      let marker = stringMarker.exec(text);
      while (marker?.[0] === "\\") {
        stringMarker.lastIndex++;
        marker = stringMarker.exec(text);
      }
      if (!marker) return false;
      index = marker.index;
    }
    if (token === "{" || token === "[") {
      if (stack.length === railJsonLimits.depth) return false;
      stack.push({ close: token === "{" ? "}" : "]", entries: 0 });
    }
  }
  // JSON.parse still verifies the grammar after the structural preflight.
  return stack.length === 0;
}
