import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { joinBoard } from "@/lib/board";

/** One field and one button: a name for the leaderboard. */
export function JoinBoard({ onJoined }: { onJoined: () => void }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    const why = await joinBoard(name);
    setSaving(false);
    if (why) setProblem(why);
    else onJoined();
  }

  return (
    <form onSubmit={submit} className="text-left">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor="board-name" className="text-sm font-medium text-foreground">
          Put your name on the leaderboard
        </label>
        {/* A new tab, because leaving the results screen loses the round. */}
        <Link
          to="/privacy"
          target="_blank"
          className="shrink-0 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Privacy
        </Link>
      </div>
      <div className="mt-2 flex gap-2">
        <input
          id="board-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={20}
          required
          placeholder="Pick a name"
          aria-describedby="board-name-note"
          aria-invalid={problem !== null}
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-base text-foreground focus:border-foreground focus:outline-none"
        />
        <button
          type="submit"
          disabled={saving}
          className="shrink-0 rounded-md border border-foreground bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Add me"}
        </button>
      </div>
      <p
        id="board-name-note"
        role={problem ? "alert" : undefined}
        className={`mt-2 text-xs ${problem ? "text-destructive" : "text-muted-foreground"}`}
      >
        {problem ??
          "Everyone can see it. No email or password; your place is kept in this browser."}
      </p>
    </form>
  );
}
