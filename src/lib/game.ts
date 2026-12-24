import { supabase, type Phrase, type SourceType, type Register } from "./supabase";
import { readStored, writeStored } from "./storage";

const envLen = Number(import.meta.env.VITE_ROUND_LENGTH);
export const ROUND_LENGTH = Number.isFinite(envLen) && envLen > 0 ? Math.floor(envLen) : 10;
export const MAX_ROUND_LENGTH = 30;
export const ROUND_INCREMENT = 5;

export function nextRoundLength(current: number): number {
  return Math.min(current + ROUND_INCREMENT, MAX_ROUND_LENGTH);
}

const PAGE = 1000; // the database returns at most this many rows a reply
const idCache = new Map<SourceType, string[]>();

// Every approved phrase id on one side, read once a visit. The whole list is needed to draw fairly:
// a limited query returns the same first rows of the table every time.
async function approvedIds(source: SourceType): Promise<string[]> {
  const cached = idCache.get(source);
  if (cached) return cached;
  const ids: string[] = [];
  for (;;) {
    const { data, count, error } = await supabase
      .from("phrases")
      .select("id", { count: "exact" })
      .eq("approved", true)
      .eq("source_type", source)
      .order("id")
      .range(ids.length, ids.length + PAGE - 1);
    if (error) throw error;
    ids.push(...(data ?? []).map((r) => r.id as string));
    if (!data?.length || ids.length >= (count ?? 0)) break;
  }
  if (ids.length > 0) idCache.set(source, ids);
  return ids;
}

// Phrases this browser has voted on. A session gets one vote per phrase, so showing one again
// throws the second vote away.
const SEEN_KEY = "hoai_seen_phrases";

function seenIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(readStored(SEEN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function markSeen(phraseId: string): void {
  const seen = seenIds();
  if (!seen.includes(phraseId)) writeStored(SEEN_KEY, JSON.stringify([...seen, phraseId]));
}

// Pre-fetch the round's phrases once: balance ~50/50 human/AI, unseen phrases first.
export async function fetchRoundPhrases(length = ROUND_LENGTH): Promise<Phrase[]> {
  const [humanIds, aiIds] = await Promise.all([approvedIds("human"), approvedIds("ai")]);
  const seen = new Set(seenIds());
  const unseenFirst = (ids: string[]) => [
    ...shuffle(ids.filter((id) => !seen.has(id))),
    ...shuffle(ids.filter((id) => seen.has(id))),
  ];
  const humans = unseenFirst(humanIds);
  const ais = unseenFirst(aiIds);

  const picked: string[] = [];
  let hi = 0;
  let ai = 0;
  while (picked.length < length && (hi < humans.length || ai < ais.length)) {
    if (hi < humans.length && (picked.length % 2 === 0 || ai >= ais.length)) {
      picked.push(humans[hi++]);
    } else {
      picked.push(ais[ai++]);
    }
  }
  if (picked.length === 0) return [];

  const { data, error } = await supabase
    .from("phrases")
    // Never ask for ai_model_internal: the model behind the phrases stays out of the browser
    // (CLAUDE.md corpus rule 4; held by scripts/served-head.test.mjs and console-clean.test.mjs).
    .select(
      "id, text, word_count, source_type, register, human_source, human_source_url, human_era, ai_prompt_id, tell_density, tells_present, approved",
    )
    .eq("approved", true)
    .in("id", picked);
  if (error) throw error;
  return shuffle((data ?? []) as Phrase[]);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface CommunitySplit {
  human_pct: number;
  ai_pct: number;
  total: number;
}

// Read community split via the votes table. Column is `vote` (not `vote_value`).
export async function getCommunitySplit(phraseId: string): Promise<CommunitySplit> {
  const [humanRes, aiRes] = await Promise.all([
    supabase
      .from("votes")
      .select("id", { count: "exact", head: true })
      .eq("phrase_id", phraseId)
      .eq("vote", "human"),
    supabase
      .from("votes")
      .select("id", { count: "exact", head: true })
      .eq("phrase_id", phraseId)
      .eq("vote", "ai"),
  ]);
  if (humanRes.error) throw humanRes.error;
  if (aiRes.error) throw aiRes.error;
  const human = humanRes.count ?? 0;
  const ai = aiRes.count ?? 0;
  const total = human + ai;
  if (total === 0) return { human_pct: 50, ai_pct: 50, total: 0 };
  const human_pct = Math.round((human / total) * 100);
  return { human_pct, ai_pct: 100 - human_pct, total };
}

export interface VoteRecord {
  session_id: string;
  phrase_id: string;
  vote: SourceType;
  was_correct: boolean;
}

// Insert a vote. Returns the inserted row's id so callers can attach
// follow-up records (e.g. vote_explanations) via FK. Throws with full
// Supabase error on failure so the caller can log details and surface a UI warning.
export async function recordVote(v: VoteRecord): Promise<string | null> {
  const { data, error } = await supabase.from("votes").insert(v).select("id").single();
  if (error) {
    // Treat unique_violation (Postgres 23505 / HTTP 409) as success — the row is already there.
    const status = (error as { status?: number; code?: string }).status;
    if (error.code === "23505" || status === 409) {
      console.debug("[recordVote] vote already recorded — treating as success");
      return null;
    }
    // Log full error object (code, message, details, hint) for diagnosis.
    console.error("[recordVote] Supabase insert failed:", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
      payload: v,
    });
    throw error;
  }
  return data.id as string;
}

export interface VoteExplanation {
  vote_id: string;
  clicked_word_indices: number[];
  qualitative_text: string | null;
}

// Insert a vote explanation. Errors are logged but never thrown — the caller
// treats failure as a no-op and continues to the next phrase.
export async function recordVoteExplanation(e: VoteExplanation): Promise<void> {
  const { error } = await supabase.from("vote_explanations").insert(e);
  if (error) {
    console.error("[recordVoteExplanation] Supabase insert failed:", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
      payload: e,
    });
  }
}

// Aggregate the most-clicked word indices across correct votes for a phrase.
// Returns the set of word indices that fall in the top `topPct` fraction
// (by frequency). Errors are swallowed and an empty set is returned.
export async function getTopClickedWordIndices(
  phraseId: string,
  topPct = 0.3,
): Promise<Set<number>> {
  try {
    // Joined in the database: listing every vote id in the address breaks once a phrase is popular.
    const { data: explRows, error: explErr } = await supabase
      .from("vote_explanations")
      .select("clicked_word_indices, votes!inner(phrase_id, was_correct)")
      .eq("votes.phrase_id", phraseId)
      .eq("votes.was_correct", true);
    if (explErr) throw explErr;

    const counts = new Map<number, number>();
    for (const row of explRows ?? []) {
      const indices = (row.clicked_word_indices as number[] | null) ?? [];
      for (const i of indices) {
        counts.set(i, (counts.get(i) ?? 0) + 1);
      }
    }
    if (counts.size === 0) return new Set();

    // Top 30% by frequency: take the indices whose count >= threshold
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const cutoff = Math.max(1, Math.ceil(sorted.length * topPct));
    return new Set(sorted.slice(0, cutoff).map(([idx]) => idx));
  } catch (e) {
    console.error("[getTopClickedWordIndices] failed:", e);
    return new Set();
  }
}

export interface SessionRow {
  id: string;
  age_bucket?: string | null;
  primary_register?: Register | null;
}

// Creates the session row. Insert-only on purpose: the browser never needs to read or rewrite a
// session, so the database can refuse both. A row that is already there counts as success.
export async function createSession(s: SessionRow) {
  const { error } = await supabase.from("sessions").insert(s);
  if (error && error.code !== "23505") {
    console.error("[createSession] Supabase insert failed:", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    throw error;
  }
}
