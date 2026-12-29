import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

// The privacy notice. Every sentence was checked against this code, the live database and the visit
// counter (hoplight-site src/lib/signal.ts) on 2026-12-28. Change what the game keeps and this page
// changes in the same commit.
export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy: What's Human?" },
      { name: "description", content: "What the game What's Human? saves, what it counts and what is public." },
      { property: "og:title", content: "Privacy: What's Human?" },
    ],
  }),
  component: PrivacyPage,
});

const MAIL = "whit@hoplight.ai";
const Mail = () => (
  <a href={`mailto:${MAIL}`} className="underline underline-offset-2">
    {MAIL}
  </a>
);

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-serif text-xl">{title}</h2>
      <div className="mt-2 space-y-3 text-base leading-relaxed">{children}</div>
    </section>
  );
}

function PrivacyPage() {
  return (
    <main className="min-h-[100dvh] bg-background text-foreground">
      <ThemeToggle />
      <div className="mx-auto w-full max-w-xl px-6 py-12">
        <h1 className="font-serif text-3xl">
          Privacy at <span className="whitespace-nowrap">What's Human?</span>
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated December 28, 2026</p>
        <p className="mt-6 text-base leading-relaxed">
          What's Human? is a game and a research project run by me, Whit Pendergast. Questions? Email <Mail />. Want
          something deleted? Email me your leaderboard name.
        </p>

        <Part title="The short version">
          <p>
            You can play without an account, and the game never asks for your email. Your guesses are saved under a
            random code, not your name. If you put a name on the leaderboard, that name is stored with the code, and
            everyone can see it.
          </p>
          <p>
            I also count visits: the buttons you tap, how long you stay and the town your connection appears to come
            from, under a separate code that changes every day.
          </p>
          <p>
            I don't sell your information. The only promotion is a line at the bottom of the game's pages about another
            tool from my company, Hoplight.
          </p>
        </Part>

        <Part title="What the game saves">
          <ul className="list-disc space-y-2 pl-5">
            <li>Each guess, when you made it, and whether it was right.</li>
            <li>Your age range and the kind of writing you do most, if you choose to answer.</li>
            <li>A random code your browser creates, so your answers from one device stay together.</li>
            <li>The leaderboard name you pick, if you pick one, and when you picked it.</li>
          </ul>
          <p>
            What you tap or type under "What gave it away?" is sent to the game's database when you press Continue. The
            database does not keep it right now.
          </p>
          <p>
            Your browser also remembers settings, such as light or dark mode, and which phrases you've seen. No
            cookies.
          </p>
        </Part>

        <Part title="What I count about visits">
          <ul className="list-disc space-y-2 pl-5">
            <li>Which page was opened and when, how fast it loaded, how long it was open and how far you scrolled.</li>
            <li>Whether you were on a phone, tablet or computer.</li>
            <li>Which buttons and links you tapped, including Human, AI and the kind of writing you pick.</li>
            <li>Whether you copied something, sent a form or hit an error.</li>
            <li>The site or link that sent you here.</li>
            <li>The town, state or region, and country your connection appears to come from.</li>
          </ul>
          <p>
            Some browsers send a "do not track" signal. The visit count does not respond to it.
          </p>
        </Part>

        <Part title="Your internet address">
          <p>
            I don't save your internet address. It is used to make a code that changes every day, so I can count
            visitors without following a visit from one day to the next. Most of my company's other sites use the same
            daily code, so visits to two of them on one day can be matched. The random code that holds your guesses together is separate and does not change daily.
          </p>
          <p>
            The companies that host the game may keep addresses in their logs for a while. Google receives yours too,
            because the page's lettering comes from Google Fonts.
          </p>
          <p>
            There are no advertising trackers here and no outside analytics service.
          </p>
        </Part>

        <Part title="What I use it for">
          <p>
            Running the game, showing how other players voted, and research into which signs of AI writing people
            notice. I may publish combined results, never with anything that says who a player is.
          </p>
        </Part>

        <Part title="What is public">
          <p>
            How all players voted on each phrase, as percentages, with the number of votes. Someone technical could also
            read the single guesses behind those numbers, but not who made them or when.
          </p>
          <p>
            On the leaderboard, once you have made 10 guesses and picked a name: that name, your accuracy, how many
            you've played and your best streak. Pick a name that isn't your real one if you'd rather stay anonymous.
          </p>
        </Part>

        <Part title="Who else handles it">
          <p>
            Supabase stores the game's data and the visit counts. Vercel hosts the site. My company, Hoplight LLC, runs
            the visit counting through its site, hoplight.ai. Google supplies the lettering. If you share your score,
            the site you share it to gets what you send.
          </p>
        </Part>

        <Part title="How long I keep it">
          <p>
            Guesses and visit counts have no end date today. A leaderboard name stays until you ask me to delete it.
          </p>
        </Part>

        <Part title="How to delete it">
          <p>
            Email me the leaderboard name and I'll delete it from the game's database. Ask, and I'll delete the guesses
            saved with it too. Without a leaderboard name I can't tell which guesses are yours. I can't match
            visit records to a name, so they stay.
          </p>
          <p>
            Clearing this site's data in your browser gives you a fresh start with a new code. It does not remove
            guesses already saved or a name already on the leaderboard, so email me about the name first.
          </p>
        </Part>

        <Part title="Children">
          <p>
            What's Human? isn't meant for children under 13. If your child under 13 played, email me their
            leaderboard name and I'll delete it and their guesses.
          </p>
        </Part>

        <Part title="Changes">
          <p>If I change this notice in a way that matters, I'll update the date at the top.</p>
        </Part>

        <p className="mt-10">
          <Link to="/" className="inline-flex min-h-11 items-center underline underline-offset-2">
            Back to the game
          </Link>
        </p>
      </div>
    </main>
  );
}
