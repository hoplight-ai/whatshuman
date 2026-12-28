import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { JoinBoard } from "@/components/join-board";
import { fetchBoard, type Board, type BoardRow } from "@/lib/board";

export const Route = createFileRoute("/leaderboard")({
  head: () => ({
    meta: [
      { title: "Leaderboard: What's Human?" },
      {
        name: "description",
        content: "The players who are best at telling human writing from AI writing.",
      },
      { property: "og:title", content: "Leaderboard: What's Human?" },
      { property: "og:description", content: "Who can tell human writing from AI writing." },
    ],
  }),
  component: LeaderboardPage,
});

function LeaderboardPage() {
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    fetchBoard().then(setBoard, (e) => {
      console.error("[leaderboard] failed:", e);
      setFailed(true);
    });
  }, []);
  useEffect(load, [load]);

  const me = board?.me ?? null;
  const toGo = board ? board.qualify - board.played : 0;

  return (
    <main className="min-h-[100dvh] bg-background text-foreground">
      <ThemeToggle />
      <div className="mx-auto max-w-2xl px-6 py-10 fade-in">
        <div className="flex items-center justify-between pr-10 min-[780px]:pr-0">
          <h1 className="font-serif text-3xl text-foreground">Leaderboard</h1>
          <Link
            to="/"
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            ← Back to game
          </Link>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Ranked by accuracy. The more you guess, the more it counts.
        </p>

        {failed && (
          <div className="mt-6 rounded-xl border border-border bg-card/60 p-6 text-center text-sm text-muted-foreground">
            The leaderboard didn't load.{" "}
            <button onClick={load} className="text-foreground underline underline-offset-4">
              Try again
            </button>
          </div>
        )}

        {!board && !failed && (
          <div className="mt-10 text-center text-sm text-muted-foreground">Loading…</div>
        )}

        {board && !failed && board.top.length > 0 && (
          <div className="mt-6 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-left font-medium sm:px-3">#</th>
                  <th className="border-l border-border px-2 py-2 text-left font-medium sm:px-3">
                    Player
                  </th>
                  <th className="border-l border-border px-2 py-2 text-right font-medium sm:px-3">
                    Accuracy
                  </th>
                  <th className="border-l border-border px-2 py-2 text-right font-medium sm:px-3">
                    Guesses
                  </th>
                  <th className="border-l border-border px-2 py-2 text-right font-medium sm:px-3">
                    Streak
                  </th>
                </tr>
              </thead>
              <tbody>
                {board.top.map((r, i) => (
                  <Row key={r.rank} row={r} zebra={i % 2 === 1} />
                ))}
                {me && !board.top.some((r) => r.me) && (
                  <>
                    <tr>
                      <td
                        colSpan={5}
                        className="border-t border-border bg-muted/30 px-3 py-1 text-center text-xs text-muted-foreground"
                      >
                        … your place …
                      </td>
                    </tr>
                    <Row row={me} zebra={false} />
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}

        {board && !failed && !me && (
          <div className="mt-6 rounded-xl border border-border bg-card/60 p-4 text-sm text-muted-foreground">
            {board.top.length === 0 && (
              <p className="mb-3 text-center text-foreground">
                No names yet. The first spot is open.
              </p>
            )}
            {toGo <= 0 ? (
              <JoinBoard onJoined={load} />
            ) : (
              <p className="text-center">
                Make {toGo} more {toGo === 1 ? "guess" : "guesses"} and you can add your name.{" "}
                <Link to="/" className="text-foreground underline underline-offset-4">
                  Play a round
                </Link>
              </p>
            )}
          </div>
        )}
        <p className="mt-8 text-center text-xs text-muted-foreground">
          <Link to="/privacy" className="underline underline-offset-4 hover:text-foreground">
            Privacy
          </Link>
        </p>
      </div>
    </main>
  );
}

function Row({ row, zebra }: { row: BoardRow; zebra: boolean }) {
  const base = row.me ? "bg-cyan-500/10" : zebra ? "bg-muted/30" : "";
  const rankWeight = row.me ? "font-semibold text-cyan-700 dark:text-cyan-300" : "text-foreground";
  return (
    <tr className={`border-t border-border ${base}`}>
      <td className={`px-2 py-2 sm:px-3 ${rankWeight}`}>{row.rank}</td>
      <td className="border-l border-border px-2 py-2 text-foreground [overflow-wrap:anywhere] sm:px-3">
        {row.name.split("_").map((part, i) => (
          // A long name on a phone breaks after an underscore before it breaks inside a word.
          <Fragment key={i}>
            {i > 0 && (
              <>
                _<wbr />
              </>
            )}
            {part}
          </Fragment>
        ))}
        {row.me && <span className="ml-2 text-xs text-cyan-700 dark:text-cyan-300">you</span>}
      </td>
      <td className="border-l border-border px-2 py-2 text-right text-foreground sm:px-3">
        {row.accuracy}%
      </td>
      <td className="border-l border-border px-2 py-2 text-right text-foreground sm:px-3">
        {row.played}
      </td>
      <td className="border-l border-border px-2 py-2 text-right text-foreground sm:px-3">
        {row.streak}
      </td>
    </tr>
  );
}
