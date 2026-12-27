import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { fetchBoard, type Board } from "@/lib/board";
import { JoinBoard } from "@/components/join-board";

/** On the results screen: this player's place on the leaderboard, or the way onto it. */
export function BoardSpot() {
  const [board, setBoard] = useState<Board | null>(null);
  const [joined, setJoined] = useState(false);
  const load = useCallback(() => {
    // The round's results stand without it, so a board that cannot be read shows nothing here.
    fetchBoard().then(setBoard, () => {});
  }, []);
  useEffect(load, [load]);

  if (!board || (!board.me && board.played < board.qualify)) return null;
  const link = (
    <Link
      to="/leaderboard"
      className="shrink-0 text-muted-foreground underline underline-offset-4 hover:text-foreground"
    >
      See the leaderboard
    </Link>
  );
  return (
    <div className="mt-4 rounded-xl border border-border bg-card/60 p-4 text-sm">
      {board.me ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-foreground">
            <span className="font-medium">{board.me.name}</span>, you're{" "}
            <span className="font-medium">#{board.me.rank}</span> of {board.players}
          </span>
          {link}
        </div>
      ) : joined ? (
        // The name saved; the board has not come back yet, or could not be read.
        <p className="text-foreground">You're on the leaderboard. {link}</p>
      ) : (
        <>
          <JoinBoard
            onJoined={() => {
              setJoined(true);
              load();
            }}
          />
          <p className="mt-3">{link}</p>
        </>
      )}
    </div>
  );
}
