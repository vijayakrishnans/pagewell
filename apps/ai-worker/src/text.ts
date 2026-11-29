// Text for chat with documents (PW8): pages into chunks, vectors to 8 bits and back, scoring,
// and picking the sentence that supports a citation. Pure functions; no document text is logged.

export interface PageText {
  page: number;
  text: string;
}

export interface Chunk {
  page: number;
  /** An exact slice of the page's text (so a quote from it can be found and highlighted). */
  text: string;
}

const TARGET = 800;
const HARD = 1200;

/** Sentence spans [start, end) of a text: ends at . ! ? followed by space (not 4,812.50), or at line breaks; long runs are cut at HARD. */
export function sentenceSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  const push = (start: number, end: number) => {
    while (end - start > HARD) {
      spans.push([start, start + HARD]);
      start += HARD;
    }
    if (text.slice(start, end).trim()) spans.push([start, end]);
  };
  const re = /[.!?]+(?=\s|$)\s*|\n+/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[0].length;
    push(start, end);
    start = end;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (start < text.length) push(start, text.length);
  return spans;
}

/** Cut each page into chunks of about 800 characters on sentence boundaries, one sentence overlapping. */
export function chunkPages(pages: PageText[], max = Infinity): { chunks: Chunk[]; truncated: boolean } {
  const chunks: Chunk[] = [];
  for (const p of pages) {
    const spans = sentenceSpans(p.text);
    let i = 0;
    while (i < spans.length) {
      const start = spans[i]![0];
      let j = i;
      while (j + 1 < spans.length && spans[j + 1]![1] - start <= TARGET) j++;
      const text = p.text.slice(start, spans[j]![1]).trim();
      if (text.length >= 3) chunks.push({ page: p.page, text });
      if (j === spans.length - 1) break;
      if (chunks.length >= max) return { chunks, truncated: true };
      // Overlap one sentence, unless the chunk was a single sentence.
      i = j > i ? j : j + 1;
    }
  }
  return { chunks, truncated: false };
}

/** A unit-length vector as 8-bit integers, base64 (768 dims → 1024 characters). */
export function quantize(v: number[]): string {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  const bytes = new Uint8Array(v.length);
  for (let i = 0; i < v.length; i++) bytes[i] = Math.max(-127, Math.min(127, Math.round((v[i]! / norm) * 127))) & 0xff;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function dequantize(s: string): Int8Array {
  const bin = atob(s);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
}

/** Cosine of two quantized unit vectors (≈ the cosine of the originals). */
export function cosine(a: Int8Array, b: Int8Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const STOP = new Set(
  "the a an and or of to in on at for from by with is are was were be been what which who whom whose when where why how does do did this that these those it its as about into than then there their they them can could should would will page document documents pdf".split(" "),
);

/** The words of a text worth matching: lower case, letters and digits, not stop words. */
export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.,$%-]*[\p{L}\p{N}%]|[\p{L}\p{N}]{2,}/gu) ?? []).map((w) => w.replace(/[.,]+$/, "")).filter((w) => w.length > 1 && !STOP.has(w));
}

/** Share of the question's terms that the chunk contains (exact names and numbers matter). */
export function overlap(questionTerms: string[], chunkText: string): number {
  if (!questionTerms.length) return 0;
  const have = new Set(terms(chunkText));
  return questionTerms.filter((t) => have.has(t)).length / questionTerms.length;
}

/** The sentence of a chunk sharing most words with `against` (the answer's sentence citing it). */
export function bestSentence(chunkText: string, against: string): string {
  const want = new Set(terms(against));
  let best = "";
  let bestScore = -1;
  for (const [s, e] of sentenceSpans(chunkText)) {
    const sentence = chunkText.slice(s, e).trim();
    if (!sentence) continue;
    const score = terms(sentence).filter((t) => want.has(t)).length;
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  }
  return (best || chunkText).slice(0, 300);
}
