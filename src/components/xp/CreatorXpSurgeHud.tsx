"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "framer-motion";
import {
  dispatchCreatorXpBurstStatus,
  subscribeToCreatorXpBurstArrivals,
} from "@/lib/effects/creatorXpBurstBus";
import { playUiSound } from "@/lib/audio/uiSounds";
import { hapticLevelUp } from "@/lib/haptics/creatorHaptics";

export type CreatorXpSurgeSourceType =
  | "TASK"
  | "HABIT"
  | "PROJECT"
  | "GOAL"
  | "EVENT"
  | "TODO";

export type CreatorXpSurgePayload = {
  matrixReward?: {
    burstId: string;
    skillId?: string;
    onReady: (target: HTMLElement) => void;
    mark?: (phase: string, operation?: boolean) => void;
  };
  sourceType: CreatorXpSurgeSourceType;
  title: string;
  sourceIcon?: string | null;
  displayXp?: number | null;
  currentLevel?: number | null;
  progressFrom?: number;
  progressTo?: number;
  topOffsetPx?: number | null;
  levelBreak?: {
    oldLevel?: number | null;
    newLevel?: number | null;
    progressRolloverTo?: number | null;
  } | null;
};

export type CreatorXpSurgeTitleParts = {
  skillName?: string | null;
  monumentTitle?: string | null;
  sourceTitle?: string | null;
};

export const CREATOR_XP_SURGE_DISPLAY_XP_BY_SOURCE_TYPE = {
  TASK: 1,
  HABIT: 1,
  PROJECT: 3,
  GOAL: 5,
  EVENT: 1,
  TODO: 1,
} as const satisfies Record<CreatorXpSurgeSourceType, number>;

export type CreatorXpSurgeBuildInput = CreatorXpSurgeTitleParts & {
  sourceType?: string | null;
  sourceIcon?: string | null;
  currentLevel?: number | null;
};

export type ScheduledEventCreatorXpSurgeInput = CreatorXpSurgeBuildInput & {
  scheduleInstanceId?: string | null;
  completedAt?: string | null;
  topOffsetPx?: number | null;
} & Partial<
    Pick<
      CreatorXpSurgePayload,
      | "matrixReward"
      | "title"
      | "displayXp"
      | "currentLevel"
      | "progressFrom"
      | "progressTo"
      | "levelBreak"
    >
  >;

type CreatorXpSurgeHudData = CreatorXpSurgePayload & {
  id: number;
  progressFrom: number;
  progressTo: number;
};

type CreatorXpSurgeListener = (payload: CreatorXpSurgePayload) => void;

const DEFAULT_TOP_OFFSET_PX = 16;
const DEFAULT_PROGRESS_FROM = 0;
const DEFAULT_PROGRESS_TO = 0;
const SCHEDULED_EVENT_SURGE_DEDUPE_TTL_MS = 5 * 60 * 1000;
function forgeTiming(build: number, fill: number, fade: number) {
  return { build, fill, fade, fillEnd: build + fill, duration: build + fill + fade };
}

// Playback is independent of completion-to-reward latency. Keep the original
// deliberate 1900ms fill while retaining the Crystal Forge visual design.
const DEFAULT_FORGE = forgeTiming(300, 1900, 430);
const BURST_ARRIVAL_FALLBACK_MS = 820;
const FORGE_SETTLE_MS = 240;
const MATRIX_SLOT_HEIGHT = 208;
const MATRIX_TOP_OFFSET = 72;
const CREATOR_XP_LEVEL_BREAK_FILL_DURATION_MS = 1180;
const CREATOR_XP_HEX_IGNITION_DURATION_MS = 720;
const CREATOR_XP_LEVEL_BREAK_HOLD_MS = 150;
const CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS = 430;
const CREATOR_XP_LEVEL_BREAK_ROLLOVER_MS = 390;
const CREATOR_XP_HEX_ACTIVE_COLOR = "rgb(74, 222, 128)";
const CREATOR_XP_HEX_OVERLOAD_COLOR = "rgb(245, 247, 250)";
const CREATOR_XP_HEX_GAIN_EPSILON = 0.35;
const CREATOR_XP_HEX_POINTS = [
  { x: 50, y: 4 },
  { x: 91, y: 27 },
  { x: 91, y: 73 },
  { x: 50, y: 96 },
  { x: 9, y: 73 },
  { x: 9, y: 27 },
] as const;
const CREATOR_XP_HEX_PATH = "M50 4 L91 27 L91 73 L50 96 L9 73 L9 27 Z";

const listeners = new Set<CreatorXpSurgeListener>();
const recentScheduledEventSurgeKeys = new Map<string, number>();

function subscribeToCreatorXpSurges(listener: CreatorXpSurgeListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveCreatorXpSurgeTitle({
  skillName,
  monumentTitle,
  sourceTitle,
}: CreatorXpSurgeTitleParts) {
  const clean = (value?: string | null) => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  };

  return (
    clean(skillName) ??
    clean(monumentTitle) ??
    clean(sourceTitle) ??
    "Skill XP"
  );
}

function normalizeCreatorXpSurgeSourceType(
  sourceType?: string | null
): CreatorXpSurgeSourceType {
  const normalized = sourceType?.trim().toUpperCase();
  return normalized === "TASK" ||
    normalized === "HABIT" ||
    normalized === "PROJECT" ||
    normalized === "GOAL" ||
    normalized === "EVENT" ||
    normalized === "TODO"
    ? normalized
    : "TASK";
}

export function buildCreatorXpSurgePayload({
  sourceType,
  sourceIcon,
  currentLevel,
  skillName,
  monumentTitle,
  sourceTitle,
}: CreatorXpSurgeBuildInput): CreatorXpSurgePayload {
  const normalizedSourceType = normalizeCreatorXpSurgeSourceType(sourceType);
  const normalizedLevel =
    typeof currentLevel === "number" && Number.isFinite(currentLevel)
      ? currentLevel
      : null;

  return {
    sourceType: normalizedSourceType,
    title: resolveCreatorXpSurgeTitle({
      skillName,
      monumentTitle,
      sourceTitle,
    }),
    sourceIcon: sourceIcon?.trim() || null,
    currentLevel: normalizedLevel,
    displayXp:
      CREATOR_XP_SURGE_DISPLAY_XP_BY_SOURCE_TYPE[normalizedSourceType] ?? null,
    progressFrom: 0,
    progressTo: 0,
    levelBreak: null,
  };
}

export function showCreatorXpSurge(payload: CreatorXpSurgePayload) {
  listeners.forEach((listener) => listener(payload));
}

function pruneScheduledEventSurgeKeys(now: number) {
  recentScheduledEventSurgeKeys.forEach((timestamp, key) => {
    if (now - timestamp > SCHEDULED_EVENT_SURGE_DEDUPE_TTL_MS) {
      recentScheduledEventSurgeKeys.delete(key);
    }
  });
}

function easeCreatorXpHexFill(t: number) {
  const clamped = Math.min(Math.max(t, 0), 1);
  const smooth = clamped * clamped * (3 - 2 * clamped);
  return Math.pow(smooth, 0.82);
}

function resolveCreatorXpHexPoint(progress: number) {
  const clampedProgress = Math.min(Math.max(progress, 0), 100);
  const points = CREATOR_XP_HEX_POINTS;
  const segmentLengths = points.map((point, index) => {
    const next = points[(index + 1) % points.length];
    return Math.hypot(next.x - point.x, next.y - point.y);
  });
  const perimeter = segmentLengths.reduce((total, length) => total + length, 0);
  let distance = (clampedProgress / 100) * perimeter;

  for (let index = 0; index < points.length; index += 1) {
    const segmentLength = segmentLengths[index];
    if (distance <= segmentLength || index === points.length - 1) {
      const start = points[index];
      const end = points[(index + 1) % points.length];
      const segmentProgress =
        segmentLength > 0 ? Math.min(Math.max(distance / segmentLength, 0), 1) : 0;
      return {
        x: start.x + (end.x - start.x) * segmentProgress,
        y: start.y + (end.y - start.y) * segmentProgress,
      };
    }
    distance -= segmentLength;
  }

  return points[0];
}

function smoothstep(t: number) {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

// The badge is keyed by surge. Freeze its last frame during AnimatePresence exit.
function useForgeElapsed(active: boolean, duration: number) {
  const isPresent = useIsPresent();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!active || !isPresent) return;
    const start = performance.now();
    let frame = window.requestAnimationFrame(function tick() {
      const time = performance.now() - start;
      setElapsed(Math.min(time, duration));
      if (time < duration) frame = window.requestAnimationFrame(tick);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, isPresent, duration]);

  return elapsed;
}

function CrystalForgeLighting({
  timing,
  elapsed,
  energy,
  fill,
  start,
  gain,
}: {
  timing: typeof DEFAULT_FORGE;
  elapsed: number;
  energy: number;
  fill: number;
  start: number;
  gain: number;
}) {
  const id = useId();
  const sweep = smoothstep(elapsed / timing.fillEnd);
  const echo = smoothstep((elapsed - timing.fillEnd) / timing.fade);
  const lead = Math.min(3, gain);
  const stroke = {
    d: CREATOR_XP_HEX_PATH,
    pathLength: 100,
    strokeDasharray: `${gain} 100`,
    strokeDashoffset: -start,
  };

  return (
    <>
      <defs>
        <clipPath id={`${id}-clip`}>
          <path d={CREATOR_XP_HEX_PATH} />
        </clipPath>
        <linearGradient id={`${id}-reflection`} x2="100%" y2="25%">
          <stop stopColor="#34d399" stopOpacity="0" />
          <stop offset="0.5" stopColor="#6ee7b7" stopOpacity="0.55" />
          <stop offset="1" stopColor="#34d399" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-energy`} x2="100%" y2="100%">
          <stop stopColor="#34d399" />
          <stop offset="0.5" stopColor="#86efac" />
          <stop offset="1" stopColor="#4ade80" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        {CREATOR_XP_HEX_POINTS.map((point, index, points) => {
          const next = points[(index + 1) % points.length];
          const light = smoothstep((elapsed - index * 72) / 160);
          return (
            <path
              key={index}
              d={`M50 50 L${point.x} ${point.y} L${next.x} ${next.y} Z`}
              fill="#34d399"
              opacity={(index % 2 ? 0.045 : 0.025) * light * energy}
            />
          );
        })}
        <rect
          x={-60 + 170 * sweep}
          width="50"
          height="100"
          fill={`url(#${id}-reflection)`}
          opacity={0.12 * Math.sin(Math.PI * sweep)}
        />
      </g>
      {gain > 0 ? (
        <g
          fill="none"
          stroke={`url(#${id}-energy)`}
          strokeLinejoin="round"
          opacity={energy * smoothstep(fill * 8)}
        >
          <path {...stroke} strokeWidth="8" opacity="0.45" filter={`url(#${id}-glow)`} />
          <path {...stroke} strokeWidth="3.8" />
          <path
            {...stroke}
            stroke="#bbf7d0"
            strokeWidth="1.25"
            strokeDasharray={`${lead} 100`}
            strokeDashoffset={-(start + gain - lead)}
          />
        </g>
      ) : null}
      {echo > 0 ? (
        <path
          d={CREATOR_XP_HEX_PATH}
          fill="none"
          stroke="#6ee7b7"
          strokeWidth="1.25"
          strokeLinejoin="round"
          transform={`translate(50 50) scale(${1 + 0.11 * echo}) translate(-50 -50)`}
          opacity={0.23 * Math.sin(Math.PI * echo)}
        />
      ) : null}
    </>
  );
}

function CreatorXpHexBadge({
  surge,
  progressFrom,
  progressTo,
  isLevelBreak,
  prefersReducedMotion,
  skillIcon,
  level,
  burnActive,
  onLevelBreakReveal,
}: {
  surge: CreatorXpSurgeHudData;
  progressFrom: number;
  progressTo: number;
  isLevelBreak: boolean;
  prefersReducedMotion: boolean | null;
  skillIcon: string;
  level: number | null;
  burnActive: boolean;
  onLevelBreakReveal: (id: number) => void;
}) {
  const progressTarget = isLevelBreak
    ? 100
    : progressTo < progressFrom
      ? 100
      : progressTo;
  const hasGain =
    progressTarget - progressFrom > (isLevelBreak ? CREATOR_XP_HEX_GAIN_EPSILON : 0);
  const forgeActive = !isLevelBreak && !prefersReducedMotion && burnActive && hasGain;
  const timing = DEFAULT_FORGE;
  const elapsed = useForgeElapsed(forgeActive, timing.duration);
  const targetRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (targetRef.current) surge.matrixReward?.onReady(targetRef.current);
  }, [surge]);
  const fill = smoothstep((elapsed - timing.build) / timing.fill);
  const energy = 1 - smoothstep((elapsed - timing.fillEnd) / timing.fade);
  const lift = smoothstep(elapsed / timing.build) * energy;
  const forgeStyle = forgeActive && lift > 0
    ? { transform: `translateY(${-2 * lift}px) scale(${1 + 0.046 * lift})` }
    : undefined;
  // Grow the settled outline continuously, including gains below the level-up threshold.
  const forgeProgress = prefersReducedMotion || fill === 1
    ? progressTarget
    : progressFrom + (progressTarget - progressFrom) * fill;
  const initialProgress = prefersReducedMotion ? progressTarget : progressFrom;
  const [animatedProgress, setAnimatedProgress] = useState(initialProgress);
  const [overloadActive, setOverloadActive] = useState(false);
  const [hasRolledOver, setHasRolledOver] = useState(false);
  const [displayLevel, setDisplayLevel] = useState(level);
  const levelBreakFeedbackFiredRef = useRef<number | null>(null);
  const rolloverTarget =
    typeof surge.levelBreak?.progressRolloverTo === "number" &&
    Number.isFinite(surge.levelBreak.progressRolloverTo)
      ? Math.min(Math.max(surge.levelBreak.progressRolloverTo, 0), 100)
      : 0;
  const hasRolloverProgress = rolloverTarget > 0;
  const burnHeadPoint = isLevelBreak ? resolveCreatorXpHexPoint(animatedProgress) : null;
  const baseProgress =
    !isLevelBreak
      ? forgeProgress
      : hasRolledOver || prefersReducedMotion
        ? animatedProgress
        : progressFrom;
  const baseProgressStrokeOffset = 100 - baseProgress;
  const animatedGainLength = Math.min(
    Math.max(animatedProgress - progressFrom, 0),
    100 - progressFrom
  );
  const showAnimatedGain =
    isLevelBreak &&
    !prefersReducedMotion &&
    !hasRolledOver &&
    animatedGainLength > CREATOR_XP_HEX_GAIN_EPSILON;
  const showHexIgnition = isLevelBreak && !prefersReducedMotion && burnActive && hasGain;
  const showBurnHead = showAnimatedGain && animatedProgress > 0;
  const gainStrokeDasharray = `${animatedGainLength} 100`;
  const gainStrokeDashoffset = -progressFrom;
  const burnTailLength = Math.min(8, animatedGainLength);
  const burnTailDasharray = `${burnTailLength} 100`;
  const burnTailDashoffset = -Math.max(
    progressFrom,
    animatedProgress - burnTailLength
  );
  const fillDelayMs = 90;
  const levelBreakNewLevel =
    typeof surge.levelBreak?.newLevel === "number" &&
    Number.isFinite(surge.levelBreak.newLevel)
      ? surge.levelBreak.newLevel
      : level;
  const levelBreakOldLevel =
    typeof surge.levelBreak?.oldLevel === "number" &&
    Number.isFinite(surge.levelBreak.oldLevel)
      ? surge.levelBreak.oldLevel
      : level;
  const fireLevelBreakFeedback = useCallback(() => {
    if (!isLevelBreak || levelBreakFeedbackFiredRef.current === surge.id) {
      return;
    }

    levelBreakFeedbackFiredRef.current = surge.id;
    onLevelBreakReveal(surge.id);
    void hapticLevelUp();
    void playUiSound("taskComplete", { volume: 0.72 });
  }, [isLevelBreak, surge.id, onLevelBreakReveal]);

  useEffect(() => {
    if (!isLevelBreak) return;
    setOverloadActive(false);
    setHasRolledOver(false);
    setDisplayLevel(levelBreakOldLevel);

    if (prefersReducedMotion) {
      setAnimatedProgress(rolloverTarget);
      setHasRolledOver(true);
      setDisplayLevel(levelBreakNewLevel);
      fireLevelBreakFeedback();
      return;
    }
    if (!burnActive) {
      setAnimatedProgress(progressFrom);
      return;
    }
    if (!hasGain) {
      setAnimatedProgress(progressTarget);
      return;
    }

    let frame = 0;
    let startTime: number | null = null;
    let overloadStartTimeout = 0;
    let overloadEndTimeout = 0;
    let levelLockTimeout = 0;
    let rolloverTimeout = 0;
    let rolloverFrame = 0;
    const timeout = window.setTimeout(() => {
      frame = window.requestAnimationFrame(function animate(timestamp) {
        startTime ??= timestamp;
        const elapsed = timestamp - startTime;
        const progress = Math.min(elapsed / CREATOR_XP_LEVEL_BREAK_FILL_DURATION_MS, 1);
        const easedProgress = easeCreatorXpHexFill(progress);
        setAnimatedProgress(
          progressFrom + (progressTarget - progressFrom) * easedProgress
        );

        if (progress < 1) {
          frame = window.requestAnimationFrame(animate);
          return;
        }

        overloadStartTimeout = window.setTimeout(() => {
          setOverloadActive(true);
          setDisplayLevel(levelBreakNewLevel);
          fireLevelBreakFeedback();
        }, CREATOR_XP_LEVEL_BREAK_HOLD_MS);
        overloadEndTimeout = window.setTimeout(() => {
          setOverloadActive(false);
        }, CREATOR_XP_LEVEL_BREAK_HOLD_MS + CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS);
        levelLockTimeout = window.setTimeout(() => {
          setDisplayLevel(levelBreakNewLevel);
        }, CREATOR_XP_LEVEL_BREAK_HOLD_MS + CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS);

        rolloverTimeout = window.setTimeout(() => {
          setHasRolledOver(true);
          setAnimatedProgress(0);

          if (!hasRolloverProgress) {
            return;
          }

          rolloverFrame = window.requestAnimationFrame(() => {
            let rolloverStartTime: number | null = null;
            rolloverFrame = window.requestAnimationFrame(function roll(
              rolloverTimestamp
            ) {
              rolloverStartTime ??= rolloverTimestamp;
              const rolloverElapsed = rolloverTimestamp - rolloverStartTime;
              const rolloverProgress = Math.min(
                rolloverElapsed / CREATOR_XP_LEVEL_BREAK_ROLLOVER_MS,
                1
              );
              const easedRollover = easeCreatorXpHexFill(rolloverProgress);
              setAnimatedProgress(rolloverTarget * easedRollover);

              if (rolloverProgress < 1) {
                rolloverFrame = window.requestAnimationFrame(roll);
                return;
              }

              setAnimatedProgress(rolloverTarget);
            });
          });
        }, CREATOR_XP_LEVEL_BREAK_HOLD_MS + CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS);
      });
    }, fillDelayMs);

    return () => {
      window.clearTimeout(timeout);
      window.clearTimeout(overloadStartTimeout);
      window.clearTimeout(overloadEndTimeout);
      window.clearTimeout(levelLockTimeout);
      window.clearTimeout(rolloverTimeout);
      if (frame) window.cancelAnimationFrame(frame);
      if (rolloverFrame) window.cancelAnimationFrame(rolloverFrame);
    };
  }, [
    burnActive,
    hasGain,
    hasRolloverProgress,
    isLevelBreak,
    levelBreakNewLevel,
    levelBreakOldLevel,
    prefersReducedMotion,
    fireLevelBreakFeedback,
    progressFrom,
    progressTarget,
    rolloverTarget,
    surge.id,
  ]);

  return (
    <motion.div
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, scale: 0.92 }
      }
      animate={
        prefersReducedMotion
          ? { opacity: 1 }
          : { opacity: 1, scale: 1 }
      }
      transition={{ duration: 0.24, ease: [0.22, 0.72, 0.24, 1] }}
      className="relative size-[118px]"
      ref={targetRef}
      data-creator-xp-target="surge-hex"
      data-creator-xp-skill={surge.matrixReward?.skillId}
      data-creator-xp-burst={surge.matrixReward?.burstId}
    >
      {isLevelBreak ? (
        <motion.div
          className="absolute inset-[-10px] rounded-full bg-white/0 blur-xl"
          initial={false}
          animate={
            overloadActive && !prefersReducedMotion
              ? { opacity: [0, 0.36, 0], scale: [0.88, 1.08, 1] }
              : { opacity: 0, scale: 1 }
          }
          transition={{
            duration: CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS / 1000,
            ease: [0.16, 1, 0.3, 1],
          }}
          aria-hidden="true"
        />
      ) : null}
      {isLevelBreak ? (
        <motion.svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          initial={false}
          animate={
            overloadActive && !prefersReducedMotion
              ? {
                  opacity: [0, 0.65, 0],
                  scale: [1, 1.1, 1.22],
                }
              : { opacity: 0, scale: 1 }
          }
          transition={{
            duration: CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS / 1000,
            ease: [0.16, 1, 0.3, 1],
          }}
          style={{ transformOrigin: "50% 50%" }}
          aria-hidden="true"
        >
          <path
            d={CREATOR_XP_HEX_PATH}
            fill="none"
            stroke="rgb(193, 255, 212)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </motion.svg>
      ) : null}
      <svg
        style={forgeStyle}
        className="absolute inset-0 h-full w-full overflow-visible"
        viewBox="0 0 100 100"
        aria-hidden="true"
      >
        {showHexIgnition ? (
          <motion.g
            initial={{ opacity: 0, scale: 1 }}
            animate={{
              opacity: [0, 1, 0.34, 0],
              scale: [1, 1.012, 1.004, 1],
            }}
            transition={{
              delay: fillDelayMs / 1000,
              duration: CREATOR_XP_HEX_IGNITION_DURATION_MS / 1000,
              ease: [0.22, 1, 0.36, 1],
            }}
            style={{
              transformBox: "fill-box",
              transformOrigin: "center",
            }}
          >
            <motion.path
              d={CREATOR_XP_HEX_PATH}
              pathLength="100"
              fill="none"
              stroke={CREATOR_XP_HEX_ACTIVE_COLOR}
              strokeWidth="6.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="24 76"
              initial={{ strokeDashoffset: -progressFrom }}
              animate={{ strokeDashoffset: -progressFrom - 68 }}
              transition={{
                delay: fillDelayMs / 1000,
                duration: CREATOR_XP_HEX_IGNITION_DURATION_MS / 1000,
                ease: [0.22, 1, 0.36, 1],
              }}
              opacity="0.18"
            />
            <path
              d={CREATOR_XP_HEX_PATH}
              pathLength="100"
              fill="none"
              stroke={CREATOR_XP_HEX_ACTIVE_COLOR}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.2"
            />
          </motion.g>
        ) : null}
        <path
          d={CREATOR_XP_HEX_PATH}
          pathLength="100"
          fill="none"
          stroke="rgba(0, 0, 0, 0.42)"
          strokeWidth="7.2"
          strokeLinejoin="round"
        />
        <path
          d={CREATOR_XP_HEX_PATH}
          pathLength="100"
          fill="rgba(9, 9, 11, 0.66)"
          stroke="rgba(113, 113, 122, 0.22)"
          strokeWidth="4.2"
          strokeLinejoin="round"
        />
        <path
          d={CREATOR_XP_HEX_PATH}
          pathLength="100"
          fill="none"
          stroke="rgba(34, 197, 94, 0.22)"
          strokeWidth="6.2"
          strokeLinejoin="round"
        />
        <path
          d={CREATOR_XP_HEX_PATH}
          pathLength="100"
          fill="none"
          stroke={CREATOR_XP_HEX_ACTIVE_COLOR}
          strokeWidth="4.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="100"
          strokeDashoffset={baseProgressStrokeOffset}
          opacity="0.72"
        />
        {forgeActive && elapsed < timing.duration ? (
          <CrystalForgeLighting
            timing={timing}
            elapsed={elapsed}
            energy={energy}
            fill={fill}
            start={progressFrom}
            gain={forgeProgress - progressFrom}
          />
        ) : null}
        {showAnimatedGain ? (
          <path
            d={CREATOR_XP_HEX_PATH}
            pathLength="100"
            fill="none"
            stroke={CREATOR_XP_HEX_ACTIVE_COLOR}
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={gainStrokeDasharray}
            strokeDashoffset={gainStrokeDashoffset}
            opacity="0.28"
          />
        ) : null}
        {showAnimatedGain ? (
          <path
            d={CREATOR_XP_HEX_PATH}
            pathLength="100"
            fill="none"
            stroke={CREATOR_XP_HEX_ACTIVE_COLOR}
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={gainStrokeDasharray}
            strokeDashoffset={gainStrokeDashoffset}
            opacity="0.96"
          />
        ) : null}
        {showAnimatedGain ? (
          <path
            d={CREATOR_XP_HEX_PATH}
            pathLength="100"
            fill="none"
            stroke={CREATOR_XP_HEX_ACTIVE_COLOR}
            strokeWidth="6.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={burnTailDasharray}
            strokeDashoffset={burnTailDashoffset}
            opacity="0.26"
          />
        ) : null}
        {showBurnHead && burnHeadPoint ? (
          <g>
            <circle
              cx={burnHeadPoint.x}
              cy={burnHeadPoint.y}
              r="2.6"
              fill={CREATOR_XP_HEX_ACTIVE_COLOR}
              opacity="0.38"
            />
            <circle
              cx={burnHeadPoint.x}
              cy={burnHeadPoint.y}
              r="1.15"
              fill={CREATOR_XP_HEX_ACTIVE_COLOR}
              opacity="0.82"
            />
          </g>
        ) : null}
        {isLevelBreak ? (
          <motion.g
            initial={false}
            animate={
              overloadActive && !prefersReducedMotion
                ? { opacity: [0, 1, 0.24, 0], scale: [0.96, 1.075, 1.01, 1] }
                : { opacity: 0, scale: 1 }
            }
            transition={{
              duration: CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS / 1000,
              ease: [0.16, 1, 0.3, 1],
            }}
            style={{
              transformBox: "fill-box",
              transformOrigin: "center",
            }}
          >
            <path
              d={CREATOR_XP_HEX_PATH}
              pathLength="100"
              fill="rgba(255, 255, 255, 0.08)"
              stroke={CREATOR_XP_HEX_OVERLOAD_COLOR}
              strokeWidth="9.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.65"
            />
            <path
              d={CREATOR_XP_HEX_PATH}
              pathLength="100"
              fill="none"
              stroke="rgba(255, 255, 255, 0.72)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </motion.g>
        ) : null}
        <path
          d={CREATOR_XP_HEX_PATH}
          fill="none"
          stroke="rgba(255, 255, 255, 0.12)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>

      <div style={forgeStyle} className="absolute inset-0 grid place-items-center px-6">
        <div className="min-w-0 translate-y-0.5">
          <div className="text-[32px] leading-none">
            {skillIcon}
          </div>
          {level != null ? (
            <motion.div
              initial={false}
              animate={
                overloadActive && !prefersReducedMotion
                  ? {
                      color: [
                        "rgb(255, 255, 255)",
                        "rgb(248, 250, 252)",
                        "rgb(255, 255, 255)",
                      ],
                      scale: [1, 1.24, 0.98, 1],
                    }
                  : { color: "rgb(255, 255, 255)", scale: 1 }
              }
              transition={{
                duration: CREATOR_XP_LEVEL_BREAK_OVERLOAD_MS / 1000,
                ease: [0.16, 1, 0.3, 1],
              }}
              className={`mt-1 text-[13px] font-extrabold leading-none text-white ${
                isLevelBreak
                  ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.28)]"
                  : ""
              }`}
            >
              LVL {displayLevel}
            </motion.div>
          ) : null}
        </div>
      </div>
    </motion.div>
  );
}

export function showScheduledEventCreatorXpSurge({
  scheduleInstanceId,
  completedAt,
  topOffsetPx,
  ...input
}: ScheduledEventCreatorXpSurgeInput) {
  const instanceId = scheduleInstanceId?.trim();
  if (instanceId) {
    const dedupeKey = `${instanceId}:${completedAt?.trim() || "completed"}`;
    const now = Date.now();
    pruneScheduledEventSurgeKeys(now);
    if (recentScheduledEventSurgeKeys.has(dedupeKey)) return;
    recentScheduledEventSurgeKeys.set(dedupeKey, now);
  }

  const builtPayload = buildCreatorXpSurgePayload(input);

  showCreatorXpSurge({
    ...builtPayload,
    ...input,
    sourceType: builtPayload.sourceType,
    sourceIcon: input.sourceIcon ?? builtPayload.sourceIcon,
    title: input.title?.trim() || builtPayload.title,
    displayXp: input.displayXp ?? builtPayload.displayXp,
    currentLevel: input.currentLevel ?? builtPayload.currentLevel,
    progressFrom: input.progressFrom ?? builtPayload.progressFrom,
    progressTo: input.progressTo ?? builtPayload.progressTo,
    levelBreak: input.levelBreak ?? builtPayload.levelBreak,
    topOffsetPx,
  });
}

const CreatorXpSurgeContext = createContext<{
  showCreatorXpSurge: (payload: CreatorXpSurgePayload) => void;
} | null>(null);

function CreatorXpSurgeHud({
  slot = 0,
  surge,
  onDismiss,
}: {
  slot?: number;
  surge: CreatorXpSurgeHudData | null;
  onDismiss: (id: number) => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [arrivedId, setArrivedId] = useState<number | null>(null);
  const [revealedLevelBreakId, setRevealedLevelBreakId] =
    useState<number | null>(null);
  const surgeId = surge?.id ?? null;
  const matrixReward = surge?.matrixReward;
  const [exitingId, setExitingId] = useState<number | null>(null);
  // Matrix can begin the normal-speed forge as soon as its confirmed HUD mounts.
  const startForgeImmediately = Boolean(matrixReward && !surge?.levelBreak);

  useEffect(() => {
    if (!surge) return;
    const timeout = window.setTimeout(
      () => matrixReward ? setExitingId(surge.id) : onDismiss(surge.id),
      surge.levelBreak
        ? 3400
        : prefersReducedMotion
          ? (startForgeImmediately ? 1000 : 3200)
          : DEFAULT_FORGE.duration + FORGE_SETTLE_MS +
            (startForgeImmediately ? 0 : BURST_ARRIVAL_FALLBACK_MS)
    );
    return () => window.clearTimeout(timeout);
  }, [startForgeImmediately, matrixReward, onDismiss, prefersReducedMotion, surge]);

  useEffect(() => {
    if (surgeId === null || prefersReducedMotion || startForgeImmediately) return;
    let hasIgnited = false;
    const ignite = () => {
      if (hasIgnited) return;
      hasIgnited = true;
      setArrivedId(surgeId);
      dispatchCreatorXpBurstStatus("XP: border ignite");
    };
    const fallback = window.setTimeout(ignite, BURST_ARRIVAL_FALLBACK_MS);
    const unsubscribe = subscribeToCreatorXpBurstArrivals(({ burstId }) => {
      if (matrixReward && burstId !== matrixReward.burstId) return;
      if (!matrixReward && burstId?.startsWith("matrix:")) return;
      window.clearTimeout(fallback);
      ignite();
    });

    return () => {
      window.clearTimeout(fallback);
      unsubscribe();
    };
  }, [startForgeImmediately, matrixReward, prefersReducedMotion, surgeId]);

  const progressFrom = Math.min(Math.max(surge?.progressFrom ?? 0, 0), 100);
  const progressTo = Math.min(Math.max(surge?.progressTo ?? 0, 0), 100);
  const isLevelBreak = Boolean(surge?.levelBreak);
  const level =
    surge?.currentLevel ??
    surge?.levelBreak?.newLevel ?? surge?.levelBreak?.oldLevel ?? null;
  const showXpBadge = typeof surge?.displayXp === "number" && surge.displayXp > 0;
  const hasExplicitTopOffset =
    typeof surge?.topOffsetPx === "number" && Number.isFinite(surge.topOffsetPx);
  const topOffsetPx = hasExplicitTopOffset
    ? Math.max(0, surge.topOffsetPx ?? 0)
    : DEFAULT_TOP_OFFSET_PX;
  const topStyle = hasExplicitTopOffset
    ? `${topOffsetPx}px`
    : `calc(env(safe-area-inset-top, 0px) + ${topOffsetPx}px)`;
  const skillIcon = surge?.sourceIcon?.trim() || "✦";
  const skillName = surge?.title?.trim() || "Skill XP";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[2147483638] flex justify-center px-3"
      style={{ top: slot ? `calc(${topStyle} + ${slot * MATRIX_SLOT_HEIGHT}px)` : topStyle }}
      aria-live="polite"
      aria-atomic="true"
    >
      <AnimatePresence
        mode="wait"
        onExitComplete={() => {
          if (!matrixReward || !surge) return;
          matrixReward.mark?.("full animation", true);
          onDismiss(surge.id);
        }}
      >
        {surge && surge.id !== exitingId ? (
          <motion.div
            key={surge.id}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -10, scale: 0.985 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -8, scale: 0.99 }
            }
            transition={{ duration: 0.18, ease: [0.22, 0.72, 0.24, 1] }}
            className="flex w-full max-w-[min(84vw,210px)] flex-col items-center text-center text-white"
          >
            <CreatorXpHexBadge
              key={surge.id}
              surge={surge}
              progressFrom={progressFrom}
              progressTo={progressTo}
              isLevelBreak={isLevelBreak}
              prefersReducedMotion={prefersReducedMotion}
              skillIcon={skillIcon}
              level={level}
              burnActive={startForgeImmediately || arrivedId === surge.id}
              onLevelBreakReveal={setRevealedLevelBreakId}
            />

            {isLevelBreak ? (
              <motion.div
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 2, scale: 0.98 }
                }
                animate={
                  revealedLevelBreakId === surge.id
                    ? { opacity: 1, y: 0, scale: 1 }
                    : { opacity: 0, y: 2, scale: 0.98 }
                }
                transition={{
                  delay: 0,
                  duration: 0.22,
                  ease: [0.22, 0.72, 0.24, 1],
                }}
                className="mt-1 rounded-full border border-white/15 bg-white/[0.08] px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-white shadow-[0_0_18px_rgba(255,255,255,0.12)]"
              >
                LEVEL UP
              </motion.div>
            ) : null}

            <div className="mt-1 max-w-full text-[13px] font-semibold leading-tight text-white">
              <div className="truncate">{skillName}</div>
              {showXpBadge ? (
                <div className="mt-0.5 text-[11px] font-bold leading-none text-emerald-300">
                  +{surge.displayXp} XP
                </div>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function CreatorXpSurgeProvider({ children }: { children: ReactNode }) {
  const sequenceRef = useRef(0);
  const [surge, setSurge] = useState<CreatorXpSurgeHudData | null>(null);

  // Stable slots keep overlapping skills and level breaks independently mounted.
  const [slotCount] = useState(() => {
    if (typeof window === "undefined") return 3;
    const available = window.innerHeight - MATRIX_TOP_OFFSET;
    return Math.max(1, Math.min(3, Math.floor(available / MATRIX_SLOT_HEIGHT)));
  });
  const [rewards, setRewards] = useState<(CreatorXpSurgeHudData | null)[]>([]);
  const show = useCallback((payload: CreatorXpSurgePayload) => {
    sequenceRef.current += 1;
    const next = {
      ...payload,
      id: sequenceRef.current,
      progressFrom: payload.progressFrom ?? DEFAULT_PROGRESS_FROM,
      progressTo: payload.progressTo ?? DEFAULT_PROGRESS_TO,
    };
    if (!payload.matrixReward) return setSurge(next);
    setRewards((current) => {
      const free = current.indexOf(null);
      if (free < 0) return [...current, next];
      return current.map((item, i) => i === free ? next : item);
    });
  }, []);

  useEffect(() => subscribeToCreatorXpSurges(show), [show]);

  const dismiss = useCallback((id: number) => {
    setSurge((current) => (current?.id === id ? null : current));
  }, []);

  const dismissReward = useCallback((id: number) => {
    setRewards((current) => {
      const index = current.findIndex((reward) => reward?.id === id);
      if (index < 0) return current;
      const next = current.slice();
      // Fill the vacated slot from overflow without moving any live targets.
      next[index] = next[slotCount] ?? null;
      if (next.length > slotCount) next.splice(slotCount, 1);
      return next;
    });
  }, [slotCount]);

  const value = useMemo(() => ({ showCreatorXpSurge: show }), [show]);

  return (
    <CreatorXpSurgeContext.Provider value={value}>
      {children}
      <CreatorXpSurgeHud surge={surge} onDismiss={dismiss} />
      {rewards.slice(0, slotCount).map((item, index) => (
        item && <CreatorXpSurgeHud key={item.id} surge={item} slot={index} onDismiss={dismissReward} />
      ))}
    </CreatorXpSurgeContext.Provider>
  );
}

export function useCreatorXpSurge() {
  const context = useContext(CreatorXpSurgeContext);
  if (!context) {
    return { showCreatorXpSurge };
  }
  return context;
}
