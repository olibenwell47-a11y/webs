const BRACKETED_SUFFIX_PATTERN = /\(([^)]*)\)|\[([^\]]*)\]/g;

const COMMON_SUFFIX_PATTERNS = [
  /\bofficial music video\b/gi,
  /\bofficial video\b/gi,
  /\bofficial\b/gi,
  /\blyrics?\b/gi,
  /\blyric video\b/gi,
  /\bvisualizer\b/gi,
  /\baudio\b/gi,
  /\bremaster(?:ed)?(?:\s*\d{2,4})?\b/gi,
  /\bhd\b/gi,
  /\b4k\b/gi,
  /\bvideo clip\b/gi,
  /\bclean\b/gi,
  /\bexplicit\b/gi,
];

function stripBracketedNoise(input: string): string {
  return input.replace(BRACKETED_SUFFIX_PATTERN, (_whole, groupA: string, groupB: string) => {
    const content = `${groupA ?? ""} ${groupB ?? ""}`.toLowerCase();
    if (
      /official|video|lyrics?|audio|remaster|live|cover|sped up|slowed|reaction|fan made/.test(
        content,
      )
    ) {
      return " ";
    }
    return " ";
  });
}

function removePunctuation(input: string): string {
  return input.replace(/[^\p{L}\p{N}\s]/gu, " ");
}

function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

export function stripCommonTrackSuffixes(input: string): string {
  let value = stripBracketedNoise(input);
  for (const pattern of COMMON_SUFFIX_PATTERNS) {
    value = value.replace(pattern, " ");
  }
  return collapseWhitespace(value);
}

export function normalizeTrackTitle(input: string): string {
  const stripped = stripCommonTrackSuffixes(input);
  return collapseWhitespace(removePunctuation(stripped).toLowerCase());
}

export function normalizeArtistName(input: string): string {
  return collapseWhitespace(removePunctuation(input).toLowerCase());
}

export function normalizeTrackArtistKey(params: {
  track: string;
  artist: string;
  allowLive?: boolean;
}): string {
  const track = normalizeTrackTitle(params.track);
  const artist = normalizeArtistName(params.artist);
  const mode = params.allowLive ? "live:1" : "live:0";
  return `${artist}|${track}|${mode}`;
}

export function tokenizeNormalized(input: string): string[] {
  return input.split(" ").map((part) => part.trim()).filter(Boolean);
}

export function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(tokenizeNormalized(a));
  const setB = new Set(tokenizeNormalized(b));
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function diceCoefficient(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const pairsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const pair = a.slice(i, i + 2);
    pairsA.set(pair, (pairsA.get(pair) ?? 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const pair = b.slice(i, i + 2);
    const count = pairsA.get(pair) ?? 0;
    if (count > 0) {
      pairsA.set(pair, count - 1);
      intersection += 1;
    }
  }

  return (2 * intersection) / (a.length + b.length - 2);
}

export function compositeSimilarity(a: string, b: string): number {
  const jaccard = jaccardSimilarity(a, b);
  const dice = diceCoefficient(a, b);
  return jaccard * 0.55 + dice * 0.45;
}
