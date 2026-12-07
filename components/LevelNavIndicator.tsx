"use client";

import { useMemo } from "react";
import { useUserProgress } from "@/lib/hooks/useUserProgress";
import { calculateLevelProgress } from "@/lib/leveling";

export default function LevelNavIndicator({ userId }: { userId: string | null }) {
  const { progress, loading } = useUserProgress(userId, { subscribe: true });
  const { level, progressPercent } = useMemo(
    () => calculateLevelProgress(progress?.totalDarkXp ?? 0),
    [progress?.totalDarkXp],
  );

  return (
    <div
      className="flex shrink-0 flex-col items-center justify-center gap-0.5 px-1"
      aria-label={`Level ${loading && !progress ? "loading" : level}`}
      title={`Level ${level}`}
    >
      <div className="flex items-center gap-1 text-[11px] font-semibold leading-none tabular-nums text-zinc-300">
        <span aria-hidden="true" className="text-[10px] text-zinc-400 grayscale">💠</span>
        <span>{loading && !progress ? "–" : level}</span>
      </div>
      <div className="h-[2px] w-7 overflow-hidden rounded-full bg-zinc-500/20" aria-hidden="true">
        <div
          className="h-full rounded-full bg-zinc-300/60 transition-[width] duration-500"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}
