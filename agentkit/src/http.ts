/**
 * How every x402 Bazaar package asks the API: with a time limit, without following
 * redirects, and with the answer bounded and cleaned before an agent reads it.
 *
 * The agentkit, eliza, sdk and solana-agent-kit packages each carry a copy of this file.
 * Keep the copies identical: agentkit/test/http.test.mjs compares them.
 */

/** Just above the API's own 60 s limit, so that a paid answer is never cut off. */
export const REQUEST_TIMEOUT_MS = 65_000;
export const MAX_RESPONSE_BYTES = 524_288;
const MAX_TEXT_LENGTH = 500;
const MAX_REASONS = 20;
const MAX_DEPTH = 12;

/** A fetch with a time limit that refuses redirects. */
export const boundedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

/** Read a JSON body, and give up once it is larger than MAX_RESPONSE_BYTES. */
export async function readJson(res: Response): Promise<unknown> {
  const reader = res.body?.getReader?.();
  let text = "";
  if (reader) {
    const decoder = new TextDecoder();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("the answer is too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } else {
    // An injected fetch may return a response without a stream.
    text = typeof res.text === "function" ? await res.text() : JSON.stringify(await res.json());
    if (text.length > MAX_RESPONSE_BYTES) throw new Error("the answer is too large");
  }
  try {
    return JSON.parse(text);
  } catch {
    // The parser's own message quotes the body.
    throw new Error("the answer is not valid JSON");
  }
}

/** Control, bidi, zero-width, private-use and broken surrogate characters: invisible to a person, not to a model. */
const INVISIBLE = /\p{Cc}|\p{Cf}|\p{Co}|\p{Cs}/gu;

/** A text without invisible characters, at most 500 long. Anything that is not a string is "". */
export function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(INVISIBLE, "").trim().slice(0, MAX_TEXT_LENGTH) : "";
}

/**
 * Clean every text in an answer and cap the prose. A string without a space (an address,
 * calldata, a base64 transaction) keeps its full length.
 */
export function cleanAnswer(value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    const text = value.replace(INVISIBLE, "");
    return /\s/.test(text) ? cleanText(text) : text;
  }
  if (typeof value !== "object" || value === null) return value;
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((v) => cleanAnswer(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [cleanText(k), cleanAnswer(v, depth + 1)]));
}

/** The result of a call, without the { data } the free tier wraps it in. */
export function unwrap(body: unknown): Record<string, unknown> {
  const outer = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const data = outer.data ?? outer;
  return (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
}

/**
 * GET a cleaned JSON answer. Never throws: a network error, a time-out or a body that
 * cannot be read comes back as { ok: false, body: { error } }, with status 0 when there
 * was no usable response.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ask(get: typeof fetch, url: string): Promise<{ ok: boolean; status: number; body: any }> {
  let status = 0;
  try {
    const res = await get(url, { method: "GET" });
    status = res.status;
    return { ok: res.ok, status, body: cleanAnswer(await readJson(res)) ?? {} };
  } catch (e) {
    return { ok: false, status: status === 200 ? 0 : status, body: { error: cleanText(e instanceof Error ? e.message : String(e)) || "the request failed" } };
  }
}

export const VERDICTS = ["SAFE", "CAUTION", "AVOID", "UNKNOWN"] as const;

/** What an agent should read when an answer holds no verdict, as after the free daily call. */
export const NO_VERDICT =
  "x402 Bazaar sent no verdict, so the token is NOT verified. The free daily call may be used up (1 per day per IP): pay per call, or try again tomorrow.";

/** The fields of a token verdict an agent gets to read. */
export interface CleanVerdict {
  address?: string;
  mint?: string;
  chain?: string;
  verdict: (typeof VERDICTS)[number];
  confidence: "high" | "medium" | "low";
  headline: string;
  reasons: string[];
  recommendedMaxSizeUsd: number | null;
  cardUrl?: string;
  checkedAt?: string;
}

/** Pick the known fields out of a verdict answer and drop the rest. Null when it holds no verdict. */
export function pickVerdict(body: unknown): CleanVerdict | null {
  const raw = unwrap(body);
  const verdict = VERDICTS.find((v) => v === raw.verdict);
  if (!verdict) return null;
  const size = raw.recommendedMaxSizeUsd;
  const text = (k: "address" | "mint" | "chain" | "checkedAt") => (cleanText(raw[k]) ? { [k]: cleanText(raw[k]) } : {});
  const cardUrl = cleanText(raw.cardUrl);
  return {
    ...text("address"),
    ...text("mint"),
    ...text("chain"),
    verdict,
    confidence: (["high", "medium"] as const).find((c) => c === raw.confidence) ?? "low",
    headline: cleanText(raw.headline),
    reasons: (Array.isArray(raw.reasons) ? raw.reasons : []).slice(0, MAX_REASONS).map(cleanText).filter(Boolean),
    recommendedMaxSizeUsd: typeof size === "number" && size >= 0 ? size : null,
    ...(cardUrl.startsWith("https://402.com.tr/") ? { cardUrl } : {}),
    ...text("checkedAt"),
  };
}
