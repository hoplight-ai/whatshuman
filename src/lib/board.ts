import { supabase } from "@/lib/supabase";
import { getSessionId } from "@/lib/session";

// The leaderboard. No accounts: a player is this browser's session plus a name they pick. The
// database counts the scores from the guesses it already holds; nothing here sends one
// (supabase/migrations/20261227_leaderboard.sql).

export interface BoardRow {
  rank: number;
  name: string;
  accuracy: number;
  played: number;
  streak: number;
  me: boolean;
}

export interface Board {
  /** Guesses it takes to be listed. */
  qualify: number;
  /** Players listed. */
  players: number;
  /** This browser's saved guesses. */
  played: number;
  top: BoardRow[];
  me: BoardRow | null;
}

export async function fetchBoard(): Promise<Board> {
  const { data, error } = await supabase.rpc("whatshuman_board", { p_session: getSessionId() });
  if (error) throw error;
  if (!data || !Array.isArray((data as Board).top)) throw new Error("the leaderboard sent no list");
  return data as Board;
}

const WHY: Record<string, string> = {
  shape: "Use 2 to 20 letters, numbers or underscores, with no spaces.",
  blocked: "That name can't be used here. Try another.",
  taken: "Someone already has that name. Try another.",
  plays: "Finish a round first, then add your name.",
};

/** Takes a name for this browser. Returns null when it worked, or a sentence for the player. */
export async function joinBoard(name: string): Promise<string | null> {
  const failed = "Your name didn't save. Check your connection and try again.";
  try {
    const { data, error } = await supabase.rpc("whatshuman_join", {
      p_session: getSessionId(),
      p_name: name.trim(),
    });
    if (error) return failed;
    const answer = data as { ok: boolean; why?: string } | null;
    if (answer?.ok) return null;
    return WHY[answer?.why ?? ""] ?? failed;
  } catch {
    return failed;
  }
}
