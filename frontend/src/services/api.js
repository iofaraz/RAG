import { normalizeNutrientKey } from "@/lib/utils";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
// Slightly longer than the backend's own deadline (25 s) so its error wins.
const REQUEST_TIMEOUT_MS = 35000;
export const MAX_QUESTION_LENGTH = 500;
const ANSWER_SOURCES = new Set(["database", "llm", "retrieved_facts", "none"]);

function normalizeSource(source, index) {
  const nutrition = {};
  for (const [key, value] of Object.entries(source?.nutrition ?? {})) {
    const number = Number(value);
    if (value !== null && value !== "" && Number.isFinite(number)) {
      nutrition[normalizeNutrientKey(key)] = number;
    }
  }
  const foodId = source?.food_id ?? null;
  return {
    // Stable React key; never shown to the user as an ID.
    key: foodId != null ? `food-${foodId}` : `source-${index}-${source?.name ?? ""}`,
    food_id: foodId,
    food_name: source?.name ?? "Nutrition source",
    food_type: source?.food_type ?? null,
    nutrition,
    detail: source?.detail ?? null,
    score: typeof source?.score === "number" ? source.score : null,
    basis: source?.basis ?? null,
    source: source?.source ?? null,
  };
}

/**
 * Send a nutrition question to the FastAPI backend.
 * `history` = earlier questions in this conversation (oldest first), used by
 * the backend only to resolve short follow-ups such as "What about iron?".
 */
export async function askQuestion(question, history = []) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;

  try {
    response = await fetch(`${API_BASE_URL}/api/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: question, history: history.slice(-5) }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("The nutrition service took too long to respond. Please try again.");
    }
    throw new Error("The nutrition service is unavailable. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 504) {
      throw new Error("The answer took too long to prepare. Please try again.");
    }
    if (response.status >= 500) {
      throw new Error("The nutrition service is temporarily unavailable. Please try again shortly.");
    }
    if (response.status === 422) {
      throw new Error(`Please enter a question of 1 to ${MAX_QUESTION_LENGTH} characters.`);
    }
    throw new Error("We couldn't process that question. Please check it and try again.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The nutrition service returned an invalid response. Please try again.");
  }

  return {
    question: data.query ?? question,
    resolvedQuestion: typeof data.resolved_query === "string" && data.resolved_query ? data.resolved_query : null,
    answer: typeof data.answer === "string" ? data.answer : "",
    answerSource: ANSWER_SOURCES.has(data.answer_source) ? data.answer_source : "llm",
    sources: Array.isArray(data.sources) ? data.sources.map(normalizeSource) : [],
    warnings: Array.isArray(data.warnings) ? data.warnings.filter((w) => typeof w === "string") : [],
  };
}

/** Place a question on the website's embedding map (POST /api/map/locate). */
export async function locateOnMap(query) {
  const response = await fetch(`${API_BASE_URL}/api/map/locate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  if (!response.ok) throw new Error(`map locate failed: ${response.status}`);
  return response.json();
}

/**
 * Like askQuestion, but hands back the untouched API response plus the measured
 * round-trip time. Used by the home page to show what the backend really returned.
 * Errors carry `kind`: "offline" (nothing answered), "timeout" or "http".
 */
export async function askRaw(question) {
  const request = { query: question, history: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const started = performance.now();
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch (error) {
    const err = new Error(error?.name === "AbortError" ? "The kitchen took too long." : "The kitchen is closed.");
    err.kind = error?.name === "AbortError" ? "timeout" : "offline";
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const err = new Error(`The kitchen sent back an error (${response.status}).`);
    err.kind = "http";
    throw err;
  }
  const data = await response.json();
  return { data, request, ms: performance.now() - started };
}
