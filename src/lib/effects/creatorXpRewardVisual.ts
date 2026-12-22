"use client";

import {
  showCreatorXpSurge,
  showScheduledEventCreatorXpSurge,
  type CreatorXpSurgePayload,
} from "@/components/xp/CreatorXpSurgeHud";
import {
  dispatchCreatorXpBurst,
  dispatchCreatorXpBurstStatus,
  getCreatorXpRectFromPoint,
  type CreatorXpBurstKind,
  type CreatorXpBurstRect,
  type CreatorXpBurstSourceOrigin,
} from "@/lib/effects/creatorXpBurstBus";

export type CreatorXpRewardVisualSourcePoint = {
  clientX: number;
  clientY: number;
};

export type CreatorXpRewardVisualInput = {
  matrix?: {
    skillId?: string;
    source: () => CreatorXpBurstRect | null;
    mark?: (phase: string, operation?: boolean) => void;
  };
  surge?: CreatorXpSurgePayload | null;
  scheduleInstanceId?: string | null;
  completedAt?: string | null;
  topOffsetPx?: number | null;
  sourceRect?: CreatorXpBurstRect | DOMRect | null;
  sourcePoint?: CreatorXpRewardVisualSourcePoint | null;
  sourceOrigin?: CreatorXpBurstSourceOrigin;
  amount?: number | null;
  kind?: CreatorXpBurstKind;
  burstId?: string;
  debugLabel?: string;
};

function normalizeSourceRect(
  sourceRect?: CreatorXpBurstRect | DOMRect | null,
  sourcePoint?: CreatorXpRewardVisualSourcePoint | null
) {
  if (sourceRect) return sourceRect;
  if (
    sourcePoint &&
    Number.isFinite(sourcePoint.clientX) &&
    Number.isFinite(sourcePoint.clientY)
  ) {
    return getCreatorXpRectFromPoint(sourcePoint.clientX, sourcePoint.clientY);
  }
  return null;
}

export function dispatchCreatorXpRewardVisual({
  surge,
  matrix,
  scheduleInstanceId,
  completedAt,
  topOffsetPx,
  sourceRect,
  sourcePoint,
  sourceOrigin,
  amount,
  kind = "xp_reward",
  burstId,
  debugLabel,
}: CreatorXpRewardVisualInput) {
  if (typeof window === "undefined") return;

  if (!surge) {
    dispatchCreatorXpBurstStatus("XP: skipped no XP payload");
    return;
  }

  dispatchCreatorXpBurstStatus("XP: visual helper");

  let dispatched = false;
  const launch = (target?: HTMLElement) => {
    if (dispatched) return;
    dispatched = true;
    matrix?.mark?.("XP animation");
    matrix?.mark?.("start");
    if (matrix?.mark) window.requestAnimationFrame(() => matrix.mark?.("XP first visual frame"));
    dispatchCreatorXpBurst({
      burstId,
      sourceRect: matrix ? matrix.source() : normalizeSourceRect(sourceRect, sourcePoint),
      targetRect: target?.getBoundingClientRect(),
      targetOrigin: target ? "surge hex" : undefined,
      amount: amount ?? surge.displayXp ?? undefined,
      kind,
      sourceOrigin: sourceOrigin ?? (sourcePoint ? "pointer" : undefined),
      debugLabel: debugLabel ?? "XP: visual helper",
    });
  };
  const payload = {
    ...surge,
    topOffsetPx: topOffsetPx ?? surge.topOffsetPx,
    matrixReward: matrix && burstId
      ? { burstId, skillId: matrix.skillId, onReady: launch, mark: matrix.mark }
      : undefined,
  };
  if (scheduleInstanceId?.trim()) {
    showScheduledEventCreatorXpSurge({ ...payload, scheduleInstanceId, completedAt });
  } else {
    showCreatorXpSurge(payload);
  }
  if (!payload.matrixReward) window.requestAnimationFrame(() => launch());
}
