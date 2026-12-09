"use client";

import { NudgeCard, useNudges } from "@/components/app/nudges";
import { Loading, Panel, Screen } from "@/components/app/screen";
import { useBooks } from "@/books/store";

/** Every nudge for the open business today. Home shows the top two. */
export default function NudgesPage() {
  const { snapshot } = useBooks();
  const nudges = useNudges();
  if (!snapshot) return <Loading />;
  return (
    <Screen title="Nudges" back="/" width="form" records>
      <p className="-mt-1 px-1 text-[15px] leading-[1.45] text-ink-muted">Small things that keep your books up to date. Tap Not now to hide one until tomorrow.</p>
      {nudges.visible.length ? (
        nudges.visible.map((n, i) => <NudgeCard key={n.id} nudge={n} highlighted={i === 0 && n.home} onDismiss={() => nudges.dismiss(n.id)} />)
      ) : (
        <Panel className="px-4 py-5 text-center text-[15px] text-ink-muted">You&apos;re all caught up.</Panel>
      )}
    </Screen>
  );
}
