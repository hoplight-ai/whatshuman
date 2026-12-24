import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

// A phone that loses its connection mid-request can wait forever for a reply. Give up after 12
// seconds, so the player gets the "couldn't save" message and a way on, not a stuck button.
const REQUEST_TIMEOUT_MS = 12_000;

async function fetchOnce(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  if (init.signal?.aborted) abort();
  init.signal?.addEventListener("abort", abort, { once: true });
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// One dropped request on a moving phone should not end the game: a data request that fails without
// a reply is tried once more. A repeat is safe; the database keeps one session row per player and
// one vote per phrase. Timeouts and sign-in requests are not repeated.
async function fetchForPhones(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetchOnce(input, init);
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === "AbortError";
    if (timedOut || !String(input).includes("/rest/v1/")) throw e;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return fetchOnce(input, init);
  }
}

// Only create a real client when env is set. Otherwise export a proxy that throws
// only if any method is actually called — module import stays safe.
export const supabase: SupabaseClient = supabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "hoai_auth",
      },
      global: { fetch: fetchForPhones },
    })
  : (new Proxy(
      {},
      {
        get() {
          throw new Error(
            "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env",
          );
        },
      },
    ) as unknown as SupabaseClient);


// Schema types matching the existing public.phrases table
export type SourceType = "human" | "ai";
export type Register = "academic" | "business" | "journalism" | "marketing" | "creative" | "casual" | "other";

export interface Phrase {
  id: string;
  text: string;
  word_count: number;
  source_type: SourceType;
  register: Register | null;
  human_source: string | null;
  human_source_url: string | null;
  human_era: string | null;
  ai_prompt_id: string | null;
  tell_density: number | null;
  tells_present: string[] | string | null;
  approved: boolean;
}
