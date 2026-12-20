"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Icon as IconifyIcon } from "@iconify/react";
import {
  BadgeAlert,
  Calendar,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Filter,
  Grid2x2,
  Grid3x3,
  LayoutGrid,
  List,
  ListChecks,
  Dumbbell,
  OctagonAlert,
  Pin,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type TouchEvent,
  type WheelEvent,
} from "react";
import type {
  RelatedRoutineCardHabit,
  RelatedRoutineCardRoutine,
} from "@/components/habits/RelatedRoutineCard";
import { useFabCreation } from "@/components/ui/FabCreationContext";
import { MemoCompletionDialog } from "@/components/schedule/MemoCompletionDialog";
import { PullRefreshShell } from "@/components/ui/PullRefreshShell";
import {
  CREATOR_XP_SURGE_DISPLAY_XP_BY_SOURCE_TYPE,
} from "@/components/xp/CreatorXpSurgeHud";
import type { Goal } from "@/app/(app)/goals/types";
import { useAuth } from "@/components/auth/AuthProvider";
import FlameEmber, { type FlameLevel } from "@/components/FlameEmber";
import { useProfile } from "@/lib/hooks/useProfile";
import { getMonumentsForUser, type Monument } from "@/lib/queries/monuments";
import { getSupabaseBrowser } from "@/lib/supabase";
import type { Database } from "@/types/supabase";
import { resolveCreatorDay, type CreatorDay } from "@/lib/creatorDay";
import { evaluateHabitDueOnDate } from "@/lib/scheduler/habitRecurrence";
import type { HabitScheduleItem } from "@/lib/scheduler/habits";
import {
  FITNESS_PLAN_HABIT_TITLE,
  type FitnessPlanScheduleRoutineAssignment,
  formatFitnessPlanRoutineTitleForCompactCard,
  isFitnessPlanManagedHabit,
  isFitnessPlanScheduleMetadata,
  readFitnessPlanScheduleRoutineAssignment,
  resolveFitnessPlanDueRoutineAssignment,
} from "@/lib/fitness/planHabit";
import { dispatchOpenFitnessWorkoutEvent } from "@/lib/fitness/openWorkout";
import { updateInstanceStatus } from "@/lib/scheduler/instanceRepo";
import { recordMatrixScheduledHabitCompletion } from "@/lib/schedule/matrixScheduledHabitCompletion";
import {
  getMatrixRoutineProgress,
  isMatrixScheduledRoutineHabitCompleted,
} from "@/lib/schedule/matrixRoutineProgress";
import {
  CREATOR_NUTRITION_MEAL_SAVED_EVENT,
  dispatchOpenNutritionLogEvent,
  type CreatorNutritionMealSavedDetail,
} from "@/lib/nutrition/logEvents";
import {
  addDaysInTimeZone,
  normalizeTimeZone,
  startOfDayInTimeZone,
} from "@/lib/scheduler/timezone";
import {
  buildMatrixEvents as buildSharedMatrixEvents,
  buildMatrixInferredMealMatrixEvents as buildSharedMatrixInferredMealMatrixEvents,
  buildMatrixScheduledEvents as buildSharedMatrixScheduledEvents,
  collectMatrixScheduledProjectIds,
  collectMatrixScheduledTaskIds,
  MATRIX_SCHEDULED_SOURCE_TYPES,
  sortMatrixScheduledItems as sortSharedMatrixScheduledItems,
} from "@/lib/matrix/scheduledEvents";
import {
  hapticMediumImpact,
  hapticErrorPattern,
  hapticWarningPattern,
} from "@/lib/haptics/creatorHaptics";
import { dispatchCreatorXpRewardVisual } from "@/lib/effects/creatorXpRewardVisual";
import {
  dispatchCreatorXpBurstStatus,
  getCreatorXpRectFromPoint,
  type CreatorXpBurstRect,
  type CreatorXpBurstSourceOrigin,
} from "@/lib/effects/creatorXpBurstBus";
import { cn } from "@/lib/utils";
import {
  buildMatrixInferredMealEvents,
  buildMatrixInferredMealNutritionLogContext,
  buildMatrixScheduledMealNutritionLogContext,
  claimMatrixInferredMealLogOpen,
  releaseMatrixInferredMealLogOpen,
  type MatrixInferredMealEventData,
  type MatrixMealTimeBlockWindow,
  type MatrixNutritionMealCompletionRow,
  type MatrixScheduledMealEventData,
} from "./matrixInferredMealEvents";
import { compareMatrixTimeBlockStarts } from "./matrixTimeBlockOrder";

type ScheduleInstance =
  Database["public"]["Tables"]["schedule_instances"]["Row"];
type ProjectRow = Pick<
  Database["public"]["Tables"]["projects"]["Row"],
  | "id"
  | "name"
  | "goal_id"
  | "stage"
  | "completed_at"
  | "duration_min"
  | "created_at"
  | "due_date"
  | "priority"
  | "energy"
> & {
  tasks?: {
    id: string;
    project_id: string | null;
    stage: string;
    name: string;
    skill_id: string | null;
    priority: string | null;
    completed_at?: string | null;
  }[];
  project_skills?: {
    skill_id: string | null;
  }[];
};
type TaskRow = Pick<
  Database["public"]["Tables"]["tasks"]["Row"],
  "id" | "project_id" | "name" | "stage" | "skill_id" | "priority" | "completed_at"
>;
type GoalRow = Pick<
  Database["public"]["Tables"]["goals"]["Row"],
  "id" | "name" | "monument_id"
>;
type SkillRow = Pick<
  Database["public"]["Tables"]["skills"]["Row"],
  "id" | "name" | "monument_id" | "icon"
>;
type TimeBlockRow = Pick<
  Database["public"]["Tables"]["time_blocks"]["Row"],
  "id" | "label" | "start_local" | "end_local"
>;
type DayTypeTimeBlockRow = {
  id: string;
  time_block_id: string | null;
  energy: string | null;
};
type HabitRow = Pick<
  Database["public"]["Tables"]["habits"]["Row"],
  | "id"
  | "name"
  | "created_at"
  | "updated_at"
  | "last_completed_at"
  | "current_streak_days"
  | "longest_streak_days"
  | "habit_type"
  | "duration_minutes"
  | "energy"
  | "recurrence"
  | "recurrence_days"
  | "recurrence_mode"
  | "anchor_type"
  | "anchor_value"
  | "anchor_start_date"
  | "skill_id"
  | "goal_id"
  | "completion_target"
  | "location_context_id"
  | "daylight_preference"
  | "window_edge_preference"
  | "next_due_override"
  | "memo_capture_config"
  | "routine_id"
  | "routine_position"
>;
type RoutineRow = Pick<
  Database["public"]["Tables"]["habit_routines"]["Row"],
  "id" | "name" | "description" | "icon"
>;
type HabitCompletionDayRow = Pick<
  Database["public"]["Tables"]["habit_completion_days"]["Row"],
  "habit_id"
>;

type MatrixProjectTask = {
  id: string;
  name: string;
  stage: string;
  skillId: string | null;
  skillIcon: string | null;
  priorityCode: string | null;
  completed: boolean;
  sourceTask: TaskRow;
  sourceInstance: ScheduleInstance;
  durationMinutes: number | null;
};

type MatrixEvent = {
  instance: ScheduleInstance;
  title: string;
  subtitle?: string | null;
  monumentId: string | null;
  skillIds: string[];
  skillResolverSource: string | null;
  glyph: string;
  goal: Goal | null;
  habit: MatrixHabit | null;
  routine: MatrixRoutine | null;
  projectTasks: MatrixProjectTask[];
  inferredMeal: MatrixInferredMealEventData | null;
  scheduledMeal: MatrixScheduledMealEventData | null;
};

type MatrixHabit = HabitRow & {
  monumentId: string | null;
  skillIds: string[];
  skillIcon: string | null;
  glyph: string;
  dueStatus?: MatrixHabitDueStatus;
  fitnessPlanRoutineAssignment?: FitnessPlanScheduleRoutineAssignment | null;
};
type MatrixRoutineHabit = RelatedRoutineCardHabit & {
  sourceHabit: MatrixHabit;
  sourceInstance?: ScheduleInstance;
  durationMinutes: number | null;
};
type MatrixRoutine = Omit<RelatedRoutineCardRoutine, "habits"> & {
  habits: MatrixRoutineHabit[];
  completed: boolean;
  monumentId: string | null;
  skillIds: string[];
  glyph: string;
  dueHabitCount: number;
  totalDueDurationMinutes: number | null;
  sortRank: number;
};
type MatrixDueItem =
  | {
      kind: "habit";
      id: string;
      name: string;
      monumentId: string | null;
      skillIds: string[];
      habit: MatrixHabit;
    }
  | {
      kind: "routine";
      id: string;
      name: string;
      monumentId: string | null;
      skillIds: string[];
      routine: MatrixRoutine;
    };

type MonumentGroup<T> = {
  key: string;
  title: string;
  emoji: string | null;
  energyLevel?: FlameLevel | null;
  sortValue?: string | null;
  endValue?: string | null;
  items: T[];
};

type MatrixMonumentGroup = {
  key: string;
  title: string;
  emoji: string | null;
  energyLevel?: FlameLevel | null;
  sortValue?: string | null;
  endValue?: string | null;
  scheduledItems: MatrixEvent[];
  unscheduledDueItems: MatrixDueItem[];
};

type MatrixPanel = "scheduled" | "unscheduled";
type MatrixPanelSwipeAxis = "horizontal" | "vertical" | null;
type MatrixCardDensity = "large" | "small" | "row" | "todo";
type MatrixTodoRowDensity = "default" | "compact";
type MatrixPresentationMode = "default" | "checkbox-only";
type MatrixView = "monuments" | "skills" | "blocks" | "types";
type MatrixScope = "scheduled" | "pinned";
const DASHBOARD_MATRIX_CATEGORIES = [
  "Time of Day",
  "Blocks",
  "Skills",
  "Types",
  "Monuments",
] as const;
type DashboardMatrixCategory = (typeof DASHBOARD_MATRIX_CATEGORIES)[number];
const DASHBOARD_MATRIX_CATEGORY_STORAGE_PREFIX = "creator:dashboard-matrix-category:";
const DEFAULT_DASHBOARD_MATRIX_CATEGORY: DashboardMatrixCategory = "Monuments";
type MatrixTypeGroupKey = "chore" | "habit" | "project" | "sync";
type MatrixReorderHoldScope = "scheduled" | "due";
type MatrixHabitDueStatus = {
  isDue: boolean;
  isOverdue: boolean;
  isCompletedToday?: boolean;
  dueStart?: Date | null;
  label: "DUE" | "OVERDUE" | "DUE TODAY" | "COMPLETE";
};
type MatrixHabitDueEvaluation = ReturnType<typeof evaluateHabitDueOnDate>;
type MatrixCardDensityPreferenceMap = Record<string, MatrixCardDensity>;
type MatrixCollapsedGroupPreferences = Partial<Record<MatrixView, string[]>>;
type MatrixPreferences = {
  view?: MatrixView;
  panel?: MatrixPanel;
  scope?: MatrixScope;
  cardDensityByGroup?: MatrixCardDensityPreferenceMap;
  collapsedGroupKeysByView?: MatrixCollapsedGroupPreferences;
};
type MatrixScheduledCompletionOptions = {
  hapticOnComplete?: boolean;
  xpSourceRect?: CreatorXpBurstRect | null;
  xpSourceOrigin?: CreatorXpBurstSourceOrigin;
};
type MatrixScheduledCompletionOverride = {
  status: ScheduleInstance["status"];
  completedAt: string | null;
};
type MatrixDueHabitCompletionOverride = {
  completed: boolean;
  completedAt: string | null;
};
type MatrixXpResultStatus =
  | "inserted"
  | "deduped"
  | "reversed"
  | "repaired"
  | "blocked"
  | "failed";
type MatrixXpDiagnostic = {
  matrixKind: string;
  displayKind: string;
  xpSourceType: string;
  sourceId: string | null;
  scheduleInstanceId?: string | null;
  skillId: string | null;
  awardKeyBase?: string | null;
  legacyAwardKeyBase?: string | null;
  completionKey?: string | null;
  completionPersisted?: boolean | null;
  activePositiveCount?: number | null;
  reversedCount?: number | null;
  repairedCount?: number | null;
  cycleAwardKeyBase?: string | null;
  path: string;
  result: MatrixXpResultStatus;
  reason?: string | null;
};

type MatrixXpAwardOutcome = {
  ok: boolean;
  status: MatrixXpResultStatus;
  inserted?: boolean;
  awardKeyBase?: string | null;
  legacyAwardKeyBase?: string | null;
  completionKey?: string | null;
  reason?: string | null;
  activePositiveCount?: number | null;
  reversedCount?: number | null;
  cycleAwardKeyBase?: string | null;
};
type MatrixXpReverseOutcome = {
  ok: boolean;
  status: MatrixXpResultStatus;
  reversed: number;
  alreadyReversed: number;
  activePositivesFound: number;
  insertedReversalKeys: string[];
  reason?: string | null;
};
type MatrixTag = {
  id: string;
  name: string;
  color: string | null;
  createdAt: string | null;
};
type MatrixTagLookupRow = {
  id: string | null;
  name: string | null;
  color?: string | null;
  created_at?: string | null;
};

const MATRIX_PANEL_LABELS: Record<MatrixPanel, string> = {
  scheduled: "Active",
  unscheduled: "Due",
};

type MatrixState = {
  loading: boolean;
  error: string | null;
  matrixTags: MatrixTag[];
  eventGroups: MonumentGroup<MatrixEvent>[];
  unscheduledDueHabitGroups: MonumentGroup<MatrixDueItem>[];
  skillEventGroups: MonumentGroup<MatrixEvent>[];
  skillUnscheduledDueHabitGroups: MonumentGroup<MatrixDueItem>[];
  blockEventGroups: MonumentGroup<MatrixEvent>[];
  blockUnscheduledDueHabitGroups: MonumentGroup<MatrixDueItem>[];
  typeEventGroups: MonumentGroup<MatrixEvent>[];
  typeUnscheduledDueHabitGroups: MonumentGroup<MatrixDueItem>[];
  dayLabel: string;
};

type MatrixXpDiagnosticInput = Omit<MatrixXpDiagnostic, "result"> & {
  result?: MatrixXpResultStatus;
};

const initialState: MatrixState = {
  loading: true,
  error: null,
  matrixTags: [],
  eventGroups: [],
  unscheduledDueHabitGroups: [],
  skillEventGroups: [],
  skillUnscheduledDueHabitGroups: [],
  blockEventGroups: [],
  blockUnscheduledDueHabitGroups: [],
  typeEventGroups: [],
  typeUnscheduledDueHabitGroups: [],
  dayLabel: "",
};

const UNLINKED_GROUP_KEY = "__unlinked__";
const NO_BLOCK_GROUP_KEY = "__no_block__";
const MATRIX_TYPE_GROUP_DEFINITIONS: Record<
  MatrixTypeGroupKey,
  { key: string; title: string; emoji: string; sortValue: string }
> = {
  chore: {
    key: "__type_chore__",
    title: "Chore",
    emoji: "◆",
    sortValue: "0",
  },
  habit: {
    key: "__type_habit__",
    title: "Habit",
    emoji: "✦",
    sortValue: "1",
  },
  project: {
    key: "__type_project__",
    title: "Project",
    emoji: "◇",
    sortValue: "2",
  },
  sync: {
    key: "__type_sync__",
    title: "Sync",
    emoji: "◇",
    sortValue: "3",
  },
};
const MATRIX_LIBRARY_GRID_CLASS =
  "-mx-3 grid grid-cols-3 items-stretch gap-2.5 px-3 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6";
const MATRIX_LIBRARY_SMALL_GRID_CLASS =
  "goal-grid grid w-full max-w-full auto-rows-[minmax(108px,_auto)] grid-cols-[repeat(auto-fit,_minmax(110px,_1fr))] items-stretch gap-1 px-0.5 sm:grid-cols-3 sm:px-2 sm:gap-1 md:grid-cols-4 md:-mx-3 md:px-3 lg:grid-cols-5 xl:grid-cols-6";
const MATRIX_LIBRARY_ROW_LIST_CLASS = "flex w-full min-w-0 flex-col gap-0.5 pt-0.5";
const MATRIX_LIBRARY_CARD_CLASS =
  "goal-card group relative flex aspect-[5/6] min-h-[96px] w-full transform-gpu flex-col rounded-2xl border border-zinc-300/20 bg-[radial-gradient(circle_at_0%_0%,rgba(255,255,255,0.09),transparent_55%),linear-gradient(140deg,rgba(8,8,10,0.98)_0%,rgba(17,17,20,0.96)_54%,rgba(31,32,36,0.72)_100%)] p-3 text-white shadow-[0_18px_38px_-30px_rgba(0,0,0,0.96),inset_0_1px_0_rgba(255,255,255,0.06)] transition duration-200 select-none hover:-translate-y-px hover:border-zinc-100/30 sm:p-4";
const MATRIX_LIBRARY_SMALL_CARD_CLASS =
  "goal-card group relative flex h-full min-h-[108px] w-full transform-gpu flex-col rounded-xl border border-zinc-300/20 bg-[radial-gradient(circle_at_0%_0%,rgba(255,255,255,0.09),transparent_55%),linear-gradient(140deg,rgba(8,8,10,0.98)_0%,rgba(17,17,20,0.96)_54%,rgba(31,32,36,0.72)_100%)] p-[0.65rem_0.45rem] text-white shadow-[0_14px_28px_-24px_rgba(0,0,0,0.96),inset_0_1px_0_rgba(255,255,255,0.06)] transition duration-200 select-none hover:-translate-y-px hover:border-zinc-100/30";
const MATRIX_ROW_NEXUS_CARD_CLASS =
  "border-black/70 bg-[radial-gradient(circle_at_0%_0%,rgba(120,126,138,0.28),transparent_58%),linear-gradient(140deg,rgb(8,8,10)_0%,rgb(22,22,26)_42%,rgb(34,35,42)_100%)] shadow-[0_0_0_1px_rgba(255,255,255,0.035),0_10px_24px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)] outline outline-1 -outline-offset-1 outline-black/85 hover:border-white/16 hover:brightness-[1.08]";
const MATRIX_ROW_NEXUS_CHORE_CARD_CLASS =
  "border-rose-200/45 bg-[radial-gradient(circle_at_10%_-25%,rgba(248,113,113,0.34),transparent_58%),linear-gradient(135deg,rgb(127,29,29)_0%,rgb(185,28,28)_48%,rgb(168,34,43)_100%)] shadow-[0_18px_36px_rgba(56,16,24,0.38),0_8px_18px_rgba(76,20,32,0.26),inset_0_1px_0_rgba(255,255,255,0.12)] outline outline-1 -outline-offset-1 outline-black/85 hover:border-rose-100/55 hover:brightness-[1.08]";
const MATRIX_ROW_NEXUS_SYNC_CARD_CLASS =
  "border-amber-200/45 bg-[radial-gradient(circle_at_12%_-20%,rgba(226,232,240,0.34),transparent_58%),linear-gradient(135deg,rgb(82,82,91)_0%,rgb(113,113,122)_48%,rgb(124,126,136)_100%)] shadow-[0_18px_36px_rgba(58,44,14,0.32),0_8px_18px_rgba(82,62,18,0.24),inset_0_1px_0_rgba(255,255,255,0.12)] outline outline-1 -outline-offset-1 outline-black/85 hover:border-amber-100/55 hover:brightness-[1.08]";
const MATRIX_ROW_NEXUS_PRACTICE_CARD_CLASS =
  "border-slate-500/50 bg-[radial-gradient(circle_at_6%_-14%,rgba(79,70,229,0.22),transparent_60%),linear-gradient(142deg,rgb(8,9,20)_0%,rgb(24,27,51)_46%,rgb(34,38,70)_100%)] shadow-[0_30px_60px_rgba(2,2,6,0.72),0_12px_28px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.08)] outline outline-1 -outline-offset-1 outline-black/85 hover:border-slate-400/60 hover:brightness-[1.08]";
const MATRIX_ROW_NEXUS_COMPLETED_CARD_CLASS =
  "shimmer-border-complete isolate z-0 overflow-hidden border-transparent bg-[linear-gradient(155deg,rgba(34,197,94,0.94)_0%,rgba(22,163,74,0.97)_48%,rgba(21,128,61,0.98)_100%)] text-white shadow-[0_22px_38px_rgba(0,0,0,0.34),0_9px_18px_rgba(3,83,45,0.22),inset_0_1px_0_rgba(255,255,255,0.045),inset_0_-2px_8px_rgba(0,0,0,0.11),inset_0_0_0_1px_rgba(0,0,0,0.08)] ring-1 ring-green-900/45 outline outline-1 outline-green-900/40";
const MATRIX_HABIT_CHORE_CARD_BG_CLASS =
  "!bg-[radial-gradient(circle_at_10%_-25%,rgba(159,18,57,0.32),transparent_58%),linear-gradient(135deg,rgba(31,9,12,0.98)_0%,rgba(76,18,27,0.94)_48%,rgba(111,26,39,0.76)_100%)]";
const MATRIX_HABIT_PRACTICE_CARD_BG_CLASS =
  "!bg-[radial-gradient(circle_at_6%_-14%,rgba(79,70,229,0.22),transparent_60%),linear-gradient(142deg,rgba(8,9,20,0.98)_0%,rgba(24,27,51,0.95)_46%,rgba(50,55,92,0.68)_100%)]";
const MATRIX_HABIT_FITNESS_PLAN_CARD_BG_CLASS =
  "!bg-[radial-gradient(circle_at_12%_-18%,rgba(255,255,255,0.08),transparent_54%),linear-gradient(145deg,rgba(4,4,5,0.99)_0%,rgba(12,13,16,0.98)_58%,rgba(23,24,28,0.92)_100%)]";
const MATRIX_HABIT_DEFAULT_CARD_BG_CLASS =
  "bg-[radial-gradient(circle_at_18%_-24%,rgba(255,255,255,0.055),transparent_54%),linear-gradient(145deg,rgba(10,11,14,0.98)_0%,rgba(17,18,22,0.96)_58%,rgba(24,26,31,0.88)_100%)]";
const MATRIX_ROW_PROJECT_CARD_CLASS =
  MATRIX_ROW_NEXUS_CARD_CLASS;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SCHEDULED_EVENT_DOUBLE_TAP_MS = 300;
const MATRIX_CARD_LONG_PRESS_MS = 520;
const MATRIX_CARD_LONG_PRESS_MOVE_TOLERANCE = 12;
const MATRIX_CARD_LONG_PRESS_SUPPRESS_MS = 650;
const MATRIX_COMPLETE_SHIMMER_DURATION_MS = 3000;
const MATRIX_COMPLETION_REORDER_HOLD_MS = 720;
const MATRIX_LOADING_ROW_COUNT = 8;
const MATRIX_GROUP_REVEAL_EASE = [0.22, 1, 0.36, 1] as const;
const MATRIX_REORDER_LAYOUT_TRANSITION = {
  duration: 0.42,
  ease: [0.22, 1, 0.36, 1] as const,
};
const MATRIX_XP_AWARD_AMOUNTS = CREATOR_XP_SURGE_DISPLAY_XP_BY_SOURCE_TYPE;
const MATRIX_CARD_INTERACTIVE_ACTION_SELECTOR =
  "[data-matrix-checkbox], [data-matrix-meal-nutrition-action], [data-matrix-fitness-workout-action], [data-matrix-routine-details-action], [data-matrix-project-details-action]";

type MatrixXpSourceCapture = {
  rect: CreatorXpBurstRect | null;
  origin?: CreatorXpBurstSourceOrigin;
};

type MatrixDueOccurrenceIdentity = {
  awardKeyBase: string;
  legacyAwardKeyBase: string;
  completionKey: string;
  displayKind: "HABIT" | "ROUTINE_HABIT";
  path: string;
  routineId: string | null;
  routineChildId: string | null;
  routinePosition: number | null;
};

type MatrixXpCompletionKind = "habit" | "project" | "task" | "event";

function buildMatrixScheduledOccurrenceStem(
  instanceId: string,
  kind: MatrixXpCompletionKind
) {
  return `sched:${instanceId}:${kind}`;
}

function getMatrixScheduledXpKind(event: MatrixEvent | null) {
  if (!event) return null;
  const sourceType = event.instance.source_type;
  if (sourceType === "TASK") return "task";
  if (sourceType === "PROJECT" || Boolean(event.goal)) return "project";
  if (sourceType === "HABIT" || Boolean(event.habit)) return "habit";
  if (sourceType === "EVENT") return "event";
  return null;
}

function buildMatrixScheduledLegacyOccurrenceStems(event: MatrixEvent | null) {
  if (
    event?.instance.source_type === "EVENT" &&
    typeof event.instance.source_id === "string" &&
    event.instance.source_id.trim().length > 0
  ) {
    return [`event:${event.instance.source_id}`];
  }
  return [];
}

function toCreatorXpRect(rect: DOMRect): CreatorXpBurstRect {
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
  };
}

function getUsableMatrixXpRect(element: Element | null) {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return toCreatorXpRect(rect);
}

function getMatrixXpSourceFromInteraction(
  event:
    | MouseEvent<HTMLDivElement>
    | TouchEvent<HTMLDivElement>
    | PointerEvent<HTMLDivElement>,
  point?: { clientX: number; clientY: number } | null
): MatrixXpSourceCapture {
  const sourceCard = event.currentTarget.closest(
    "[data-creator-xp-source='matrix-card']"
  );
  const cardRect = getUsableMatrixXpRect(sourceCard);
  if (cardRect) {
    dispatchCreatorXpBurstStatus("XP: matrix source card");
    return { rect: cardRect, origin: "card" };
  }

  const currentTargetRect = getUsableMatrixXpRect(event.currentTarget);
  if (currentTargetRect) {
    return { rect: currentTargetRect, origin: "currentTarget" };
  }

  if (
    point &&
    Number.isFinite(point.clientX) &&
    Number.isFinite(point.clientY)
  ) {
    return {
      rect: getCreatorXpRectFromPoint(point.clientX, point.clientY),
      origin: "pointer",
    };
  }

  return { rect: null, origin: undefined };
}

function getMatrixXpDiagnosticKey(
  scope: "scheduled" | "due" | "routine",
  id: string | null | undefined
) {
  return `${scope}:${id?.trim() || "unknown"}`;
}

function findMatrixEventInState(
  currentState: MatrixState,
  instanceId: string
): MatrixEvent | null {
  const groupSets = [
    currentState.eventGroups,
    currentState.skillEventGroups,
    currentState.blockEventGroups,
    currentState.typeEventGroups,
  ];
  for (const groups of groupSets) {
    for (const group of groups) {
      for (const event of group.items) {
        if (event.instance.id === instanceId) return event;

        const routineHabit = event.routine?.habits.find(
          (habit) => habit.sourceInstance?.id === instanceId
        );
        if (routineHabit?.sourceInstance) {
          return {
            instance: routineHabit.sourceInstance,
            title: routineHabit.sourceHabit.name,
            monumentId: routineHabit.sourceHabit.monumentId,
            skillIds: routineHabit.sourceHabit.skillIds,
            skillResolverSource: routineHabit.sourceHabit.skillIds.length
              ? "habit.skill_id"
              : null,
            glyph: routineHabit.sourceHabit.glyph,
            goal: null,
            habit: routineHabit.sourceHabit,
            routine: null,
            projectTasks: [],
            inferredMeal: null,
            scheduledMeal: null,
          };
        }

        const projectTask = event.projectTasks.find(
          (task) => task.sourceInstance.id === instanceId
        );
        if (projectTask) {
          return {
            instance: projectTask.sourceInstance,
            title: projectTask.name,
            subtitle: event.title,
            monumentId: event.monumentId,
            skillIds: projectTask.skillId ? [projectTask.skillId] : event.skillIds,
            skillResolverSource: projectTask.skillId ? "task.skill_id" : null,
            glyph: projectTask.skillIcon ?? event.glyph,
            goal: null,
            habit: null,
            routine: null,
            projectTasks: [],
            inferredMeal: null,
            scheduledMeal: null,
          };
        }
      }
    }
  }
  return null;
}

function getMatrixCompleteShimmerStyle() {
  return {
    "--matrix-complete-shimmer-delay": `-${Date.now() % MATRIX_COMPLETE_SHIMMER_DURATION_MS}ms`,
  } as CSSProperties;
}

function isMatrixMealEvent(event: MatrixEvent) {
  return Boolean(event.inferredMeal || event.scheduledMeal);
}

function isMatrixFitnessPlanEvent(event: MatrixEvent) {
  return Boolean(
    event.habit &&
      (isFitnessPlanScheduleMetadata(event.instance.metadata) ||
        isFitnessPlanManagedHabit(event.habit)),
  );
}

function dispatchOpenFitnessWorkoutForMatrixEvent(event: MatrixEvent) {
  const routineAssignment = readFitnessPlanScheduleRoutineAssignment(
    event.instance.metadata,
  );

  dispatchOpenFitnessWorkoutEvent({
    requestId: `fitness-workout:matrix:${event.instance.id ?? event.habit?.id ?? "unknown"}`,
    source: "matrix",
    scheduleInstanceId: event.instance.id ?? null,
    habitId: event.habit?.id ?? event.instance.source_id ?? null,
    linkedFitnessHabitId: event.habit?.id ?? event.instance.source_id ?? null,
    fitnessPlanTemplateId: routineAssignment?.fitnessPlanTemplateId ?? null,
    fitnessRoutineTemplateId:
      routineAssignment?.fitnessRoutineTemplateId ?? null,
    fitnessRoutineTitle: routineAssignment?.fitnessRoutineTitle ?? null,
    fitnessRoutineIndex: routineAssignment?.fitnessRoutineIndex ?? null,
  });
}

function dispatchOpenFitnessWorkoutForMatrixDueHabit(habit: MatrixHabit) {
  const routineAssignment = habit.fitnessPlanRoutineAssignment ?? null;

  dispatchOpenFitnessWorkoutEvent({
    requestId: `fitness-workout:matrix-due:${habit.id}`,
    source: "matrix",
    scheduleInstanceId: null,
    habitId: habit.id,
    linkedFitnessHabitId: habit.id,
    fitnessPlanTemplateId: routineAssignment?.fitnessPlanTemplateId ?? null,
    fitnessRoutineTemplateId:
      routineAssignment?.fitnessRoutineTemplateId ?? null,
    fitnessRoutineTitle: routineAssignment?.fitnessRoutineTitle ?? null,
    fitnessRoutineIndex: routineAssignment?.fitnessRoutineIndex ?? null,
  });
}

const MATRIX_PREFERENCES_STORAGE_KEY = "creator:matrix-preferences";
const MATRIX_CARD_DENSITY_STORAGE_KEY = "creator:matrix-card-density-by-group";

function isMatrixView(value: unknown): value is MatrixView {
  return (
    value === "monuments" ||
    value === "skills" ||
    value === "blocks" ||
    value === "types"
  );
}

function isMatrixPanel(value: unknown): value is MatrixPanel {
  return value === "scheduled" || value === "unscheduled";
}

function isMatrixScope(value: unknown): value is MatrixScope {
  return value === "scheduled" || value === "pinned";
}

function isMatrixCardDensity(value: unknown): value is MatrixCardDensity {
  return (
    value === "large" ||
    value === "small" ||
    value === "row" ||
    value === "todo"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readMatrixJsonObject(storageKey: string): Record<string, unknown> {
  if (typeof window === "undefined") return {};

  try {
    const rawValue = window.localStorage.getItem(storageKey);
    if (!rawValue) return {};

    const parsedValue = JSON.parse(rawValue);
    return isRecord(parsedValue) ? parsedValue : {};
  } catch {
    return {};
  }
}

function sanitizeMatrixCardDensityPreferences(
  value: unknown
): MatrixCardDensityPreferenceMap {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, MatrixCardDensity] =>
      isMatrixCardDensity(entry[1])
    )
  );
}

function sanitizeMatrixCollapsedGroupPreferences(
  value: unknown
): MatrixCollapsedGroupPreferences {
  if (!isRecord(value)) return {};

  const preferences: MatrixCollapsedGroupPreferences = {};
  for (const [view, groupKeys] of Object.entries(value)) {
    if (!isMatrixView(view) || !Array.isArray(groupKeys)) continue;

    preferences[view] = groupKeys.filter(
      (groupKey): groupKey is string => typeof groupKey === "string"
    );
  }

  return preferences;
}

function readMatrixPreferences(): MatrixPreferences {
  const storedPreferences = readMatrixJsonObject(MATRIX_PREFERENCES_STORAGE_KEY);
  const preferences: MatrixPreferences = {};

  if (isMatrixView(storedPreferences.view)) {
    preferences.view = storedPreferences.view;
  }

  if (isMatrixPanel(storedPreferences.panel)) {
    preferences.panel = storedPreferences.panel;
  }

  if (isMatrixScope(storedPreferences.scope)) {
    preferences.scope = storedPreferences.scope;
  }

  const cardDensityByGroup = sanitizeMatrixCardDensityPreferences(
    storedPreferences.cardDensityByGroup
  );
  if (Object.keys(cardDensityByGroup).length > 0) {
    preferences.cardDensityByGroup = cardDensityByGroup;
  }

  const collapsedGroupKeysByView = sanitizeMatrixCollapsedGroupPreferences(
    storedPreferences.collapsedGroupKeysByView
  );
  if (Object.keys(collapsedGroupKeysByView).length > 0) {
    preferences.collapsedGroupKeysByView = collapsedGroupKeysByView;
  }

  return preferences;
}

function writeMatrixPreferences(
  updatePreferences: (currentPreferences: MatrixPreferences) => MatrixPreferences
) {
  if (typeof window === "undefined") return;

  try {
    const nextPreferences = updatePreferences(readMatrixPreferences());
    window.localStorage.setItem(
      MATRIX_PREFERENCES_STORAGE_KEY,
      JSON.stringify(nextPreferences)
    );
  } catch {
    // Ignore localStorage failures; Matrix can still update for this session.
  }
}

function readMatrixLegacyCardDensityPreferences() {
  return sanitizeMatrixCardDensityPreferences(
    readMatrixJsonObject(MATRIX_CARD_DENSITY_STORAGE_KEY)
  );
}

async function loadMatrixTags(
  supabase: NonNullable<ReturnType<typeof getSupabaseBrowser>>,
  userId: string
): Promise<MatrixTag[]> {
  const tagsTableName = "tags" as keyof Database["public"]["Tables"];

  const { data: tagData, error: tagError } = await supabase
    .from(tagsTableName)
    .select("id, name, color, created_at")
    .eq("user_id", userId)
    .order("name", { ascending: true });

  if (tagError) throw tagError;

  return ((tagData ?? []) as MatrixTagLookupRow[])
    .map((tag) => {
      const id = tag.id?.trim();
      const name = tag.name?.trim();
      if (!id || !name) return null;

      return {
        id,
        name,
        color: tag.color ?? null,
        createdAt: tag.created_at ?? null,
      };
    })
    .filter((tag): tag is MatrixTag => Boolean(tag))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readMatrixCardDensityPreference(preferenceKey: string) {
  const preferences = readMatrixPreferences();
  const storedDensity = preferences.cardDensityByGroup?.[preferenceKey];
  if (isMatrixCardDensity(storedDensity)) return storedDensity;

  return readMatrixLegacyCardDensityPreferences()[preferenceKey];
}

function writeMatrixCardDensityPreference(
  preferenceKey: string,
  density: MatrixCardDensity
) {
  writeMatrixPreferences((currentPreferences) => ({
    ...currentPreferences,
    cardDensityByGroup: {
      ...(currentPreferences.cardDensityByGroup ?? {}),
      [preferenceKey]: density,
    },
  }));

  if (typeof window === "undefined") return;

  try {
    const legacyPreferences = readMatrixLegacyCardDensityPreferences();
    legacyPreferences[preferenceKey] = density;
    window.localStorage.setItem(
      MATRIX_CARD_DENSITY_STORAGE_KEY,
      JSON.stringify(legacyPreferences)
    );
  } catch {
    // Ignore localStorage failures; Matrix can still update for this session.
  }
}

function getMatrixFabOriginRect(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const styles = window.getComputedStyle(element);

  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    borderRadius: styles.borderRadius,
    backgroundColor: styles.backgroundColor,
    backgroundImage: styles.backgroundImage,
    boxShadow: styles.boxShadow,
  };
}

function normalizeMatrixSourceId(value: string | null | undefined) {
  return typeof value === "string" ? value.trim() : "";
}
const MATRIX_TRAY_TRANSITION = {
  duration: 0.4,
  ease: [0.22, 1, 0.36, 1] as const,
};

function getBrowserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

function parseOptionalDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatDayLabel(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
}

function resolveMatrixCreatorDay(timeZone: string, instant = new Date()) {
  return resolveCreatorDay({
    instant,
    profileTimezone: timeZone,
  });
}

function getMatrixCreatorDayDisplayDate(creatorDay: CreatorDay) {
  return new Date(creatorDay.startsAt);
}

function buildMatrixHabitCompletionKey(habitId: string, creatorDayDate: string) {
  return `habit:${habitId}:${creatorDayDate}`;
}

function getHabitFallbackGlyph(habitType?: string | null) {
  return habitType?.trim().toUpperCase() === "CHORE" ? "◆" : "✦";
}

function normalizeRelatedHabitType(value: string | null | undefined): string {
  const normalized = value?.trim().toUpperCase() || "HABIT";
  return normalized === "ASYNC" ? "SYNC" : normalized;
}

function getMatrixHabitTypeRank(habitType: string | null | undefined): number {
  switch (normalizeRelatedHabitType(habitType)) {
    case "CHORE":
      return 0;
    case "HABIT":
      return 1;
    case "SYNC":
      return 3;
    case "PRACTICE":
      return 4;
    default:
      return 5;
  }
}

function getMatrixEventTypeRank(event: MatrixEvent): number {
  if (event.routine) {
    return event.routine.sortRank;
  }
  if (event.habit) {
    return getMatrixHabitTypeRank(event.habit.habit_type);
  }
  if (event.goal) {
    return 2;
  }
  return 5;
}

function getMatrixEventStartTime(event: MatrixEvent): number {
  const startUtc = event.instance.start_utc;
  if (!startUtc) return Number.POSITIVE_INFINITY;

  const startTime = new Date(startUtc).getTime();
  return Number.isNaN(startTime) ? Number.POSITIVE_INFINITY : startTime;
}

function isMatrixEventCompleted(event: MatrixEvent): boolean {
  if (event.routine) {
    return event.routine.completed;
  }

  return event.instance.status?.trim().toLowerCase() === "completed";
}

function getMatrixHabitDisplayStatus(
  habit: HabitRow,
  date: Date,
  timeZone: string,
  completedHabitIds: ReadonlySet<string>
): MatrixHabitDueStatus {
  if (completedHabitIds.has(habit.id)) {
    return {
      isDue: true,
      isOverdue: false,
      isCompletedToday: true,
      label: "COMPLETE",
    };
  }

  return getMatrixHabitDueStatus(habit, date, timeZone);
}

function isMatrixDueHabitCompleted(habit: MatrixHabit): boolean {
  return habit.dueStatus?.isCompletedToday === true;
}

function isMatrixDueItemCompleted(item: MatrixDueItem): boolean {
  if (item.kind === "habit") {
    return isMatrixDueHabitCompleted(item.habit);
  }

  return item.routine.completed;
}

function isMatrixScheduledRoutineCompleted(
  habits: readonly MatrixRoutineHabit[]
) {
  return getMatrixRoutineProgress(habits).isComplete;
}

function applyMatrixScheduledCompletionOverridesToEvents(
  events: MatrixEvent[],
  overrides: ReadonlyMap<string, MatrixScheduledCompletionOverride>
): MatrixEvent[] {
  if (overrides.size === 0) return events;

  return events.map((event) => {
    const eventOverride = overrides.get(event.instance.id);
    const nextInstance = eventOverride
      ? {
          ...event.instance,
          status: eventOverride.status,
          completed_at: eventOverride.completedAt,
        }
      : event.instance;
    let projectTasksChanged = false;
    const nextProjectTasks = event.projectTasks.map((task) => {
      const taskOverride = overrides.get(task.sourceInstance.id);
      if (!taskOverride) return task;

      projectTasksChanged = true;
      const nextSourceInstance = {
        ...task.sourceInstance,
        status: taskOverride.status,
        completed_at: taskOverride.completedAt,
      };

      return {
        ...task,
        completed: taskOverride.status === "completed",
        sourceInstance: nextSourceInstance,
      };
    });
    const projectTasksCompleted =
      nextProjectTasks.length > 0 &&
      nextProjectTasks.every((task) => task.completed);
    const nextInstanceWithProjectTasks =
      projectTasksChanged && !eventOverride
        ? {
            ...nextInstance,
            status: projectTasksCompleted ? "completed" : "scheduled",
            completed_at: projectTasksCompleted
              ? (nextProjectTasks
                  .map((task) => task.sourceInstance.completed_at)
                  .filter((value): value is string => Boolean(value))
                  .sort()
                  .at(-1) ?? null)
              : null,
          }
        : nextInstance;

    if (!event.routine) {
      return nextInstanceWithProjectTasks === event.instance && !projectTasksChanged
        ? event
        : {
            ...event,
            instance: nextInstanceWithProjectTasks,
            projectTasks: nextProjectTasks,
          };
    }

    let routineChanged = false;
    const nextHabits = event.routine.habits.map((habit) => {
      const sourceInstance = habit.sourceInstance;
      if (!sourceInstance) return habit;

      const habitOverride = overrides.get(sourceInstance.id);
      if (!habitOverride) return habit;

      routineChanged = true;
      const nextSourceInstance = {
        ...sourceInstance,
        status: habitOverride.status,
        completed_at: habitOverride.completedAt,
      };

      return {
        ...habit,
        dueLabel: getMatrixScheduledHabitLabel(habitOverride.status),
        completed: isMatrixScheduledRoutineHabitCompleted({
          sourceInstance: nextSourceInstance,
        }),
        sourceInstance: nextSourceInstance,
      };
    });

    if (!eventOverride && !routineChanged && !projectTasksChanged) return event;

    return {
      ...event,
      instance: nextInstanceWithProjectTasks,
      routine: {
        ...event.routine,
        habits: nextHabits,
        completed: isMatrixScheduledRoutineCompleted(nextHabits),
      },
      projectTasks: nextProjectTasks,
    };
  });
}

function applyMatrixDueHabitCompletionOverridesToCompletedIds(
  habitIds: ReadonlySet<string>,
  overrides: ReadonlyMap<string, MatrixDueHabitCompletionOverride>
) {
  if (overrides.size === 0) return habitIds;

  const nextHabitIds = new Set(habitIds);
  for (const [habitId, override] of overrides) {
    if (override.completed) {
      nextHabitIds.add(habitId);
    } else {
      nextHabitIds.delete(habitId);
    }
  }
  return nextHabitIds;
}

function applyMatrixDueHabitCompletionOverridesToItems(
  items: MatrixDueItem[],
  overrides: ReadonlyMap<string, MatrixDueHabitCompletionOverride>,
  displayDate: Date,
  timeZone: string
): MatrixDueItem[] {
  if (overrides.size === 0) return items;

  const updateHabit = (habit: MatrixHabit): MatrixHabit | null => {
    const override = overrides.get(habit.id);
    if (!override) return habit;

    if (override.completed) {
      return {
        ...habit,
        last_completed_at: override.completedAt,
        next_due_override: null,
        dueStatus: {
          isDue: true,
          isOverdue: false,
          isCompletedToday: true,
          label: "COMPLETE" as const,
        },
      };
    }

    const dueStatus = getMatrixHabitDueStatus(habit, displayDate, timeZone);
    return dueStatus.isDue
      ? {
          ...habit,
          dueStatus,
        }
      : null;
  };

  return items.flatMap((item): MatrixDueItem[] => {
    if (item.kind === "habit") {
      const habit = updateHabit(item.habit);
      return habit
        ? [
            {
              ...item,
              habit,
              name: habit.name,
              monumentId: habit.monumentId,
              skillIds: habit.skillIds,
            },
          ]
        : [];
    }

    const habits = item.routine.habits.flatMap((routineHabit) => {
      const sourceHabit = updateHabit(routineHabit.sourceHabit);
      return sourceHabit
        ? [
            {
              ...routineHabit,
              dueLabel: sourceHabit.dueStatus?.label ?? null,
              completed: isMatrixDueHabitCompleted(sourceHabit),
              sourceHabit,
              durationMinutes: sourceHabit.duration_minutes,
            },
          ]
        : [];
    });

    if (habits.length === 0) return [];

    const totalDuration = habits.reduce((sum, habit) => {
      const duration = habit.durationMinutes;
      return typeof duration === "number" && Number.isFinite(duration)
        ? sum + duration
        : sum;
    }, 0);

    return [
      {
        ...item,
        routine: {
          ...item.routine,
          habits,
          completed: getMatrixRoutineProgress(habits).isComplete,
          dueHabitCount: habits.length,
          totalDueDurationMinutes: totalDuration > 0 ? totalDuration : null,
        },
      },
    ];
  });
}

function sortMatrixScheduledItems(
  items: MatrixEvent[],
  heldCompletedItemIds?: ReadonlySet<string>
): MatrixEvent[] {
  return [...items].sort((a, b) => {
    const aCompleted =
      isMatrixEventCompleted(a) && !heldCompletedItemIds?.has(a.instance.id);
    const bCompleted =
      isMatrixEventCompleted(b) && !heldCompletedItemIds?.has(b.instance.id);
    const completionDifference =
      Number(aCompleted) - Number(bCompleted);
    if (completionDifference !== 0) return completionDifference;

    const rankDifference = getMatrixEventTypeRank(a) - getMatrixEventTypeRank(b);
    if (rankDifference !== 0) return rankDifference;

    const aStartTime = getMatrixEventStartTime(a);
    const bStartTime = getMatrixEventStartTime(b);
    if (aStartTime !== bStartTime) return aStartTime - bStartTime;

    return a.title.localeCompare(b.title);
  });
}

function getMatrixScheduledHabitLabel(
  status: ScheduleInstance["status"] | null | undefined
) {
  if (status === "completed") return "COMPLETE";
  if (status && status !== "scheduled") return status.replaceAll("_", " ");
  return "SCHEDULED";
}

function sortMatrixDueItems(
  items: MatrixDueItem[],
  heldCompletedItemIds?: ReadonlySet<string>
): MatrixDueItem[] {
  return [...items].sort((a, b) => {
    const aCompleted =
      isMatrixDueItemCompleted(a) && !heldCompletedItemIds?.has(a.id);
    const bCompleted =
      isMatrixDueItemCompleted(b) && !heldCompletedItemIds?.has(b.id);
    const completionDifference =
      Number(aCompleted) - Number(bCompleted);
    if (completionDifference !== 0) return completionDifference;

    const rankDifference =
      (a.kind === "routine"
        ? a.routine.sortRank
        : getMatrixHabitTypeRank(a.habit.habit_type)) -
      (b.kind === "routine"
        ? b.routine.sortRank
        : getMatrixHabitTypeRank(b.habit.habit_type));
    if (rankDifference !== 0) return rankDifference;

    return a.name.localeCompare(b.name);
  });
}

function getHabitCardTypeClass(
  habitType: string | null | undefined,
  isFitnessPlanManaged = false,
): string {
  if (isFitnessPlanManaged) return MATRIX_HABIT_FITNESS_PLAN_CARD_BG_CLASS;
  const normalized = normalizeRelatedHabitType(habitType);
  if (normalized === "CHORE") {
    return MATRIX_HABIT_CHORE_CARD_BG_CLASS;
  }
  if (normalized === "SYNC" || normalized === "MEMO") return "habit-card--sync-gray";
  if (normalized === "PRACTICE") {
    return MATRIX_HABIT_PRACTICE_CARD_BG_CLASS;
  }
  return MATRIX_HABIT_DEFAULT_CARD_BG_CLASS;
}

function getHabitCardBorderClass(
  habitType: string | null | undefined,
  isFitnessPlanManaged = false,
): string {
  if (isFitnessPlanManaged) {
    return "border-white/10 shadow-[0_16px_34px_-28px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.08)]";
  }
  const normalized = normalizeRelatedHabitType(habitType);
  if (normalized === "CHORE") return "border-rose-200/45";
  if (normalized === "SYNC" || normalized === "MEMO") return "border-zinc-200/45";
  if (normalized === "PRACTICE") return "border-slate-500/50";
  return "border-white/10 shadow-[0_16px_34px_-28px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.055)]";
}

function getHabitRowTypeClass(
  habitType: string | null | undefined,
  isFitnessPlanManaged = false,
): string {
  if (isFitnessPlanManaged) return MATRIX_ROW_NEXUS_CARD_CLASS;
  const normalized = normalizeRelatedHabitType(habitType);
  if (normalized === "CHORE") return MATRIX_ROW_NEXUS_CHORE_CARD_CLASS;
  if (normalized === "SYNC" || normalized === "MEMO") {
    return MATRIX_ROW_NEXUS_SYNC_CARD_CLASS;
  }
  if (normalized === "PRACTICE") return MATRIX_ROW_NEXUS_PRACTICE_CARD_CLASS;
  return MATRIX_ROW_NEXUS_CARD_CLASS;
}

function normalizePriorityCode(value?: string | null): string {
  const upper = typeof value === "string" ? value.toUpperCase() : "NO";
  return ["NO", "LOW", "MEDIUM", "HIGH", "CRITICAL", "ULTRA-CRITICAL"].includes(
    upper
  )
    ? upper
    : "NO";
}

function normalizeEnergyCode(value?: string | null): string {
  const upper = typeof value === "string" ? value.toUpperCase() : "NO";
  return ["NO", "LOW", "MEDIUM", "HIGH", "ULTRA", "EXTREME"].includes(upper)
    ? upper
    : "NO";
}

function normalizeFlameLevel(value?: string | null): FlameLevel {
  const normalized = normalizeEnergyCode(value);
  return normalized as FlameLevel;
}

function formatMatrixDurationLabel(minutes: number): string {
  const rounded = Math.max(1, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;

  const hours = Math.floor(rounded / 60);
  const remainingMinutes = rounded % 60;
  return remainingMinutes ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

type MatrixPrioritySignal = {
  label: string;
  Icon: LucideIcon;
  className: string;
  iconClassName: string;
};

const MATRIX_PRIORITY_SIGNALS: Record<string, MatrixPrioritySignal> = {
  LOW: {
    label: "Low",
    Icon: CircleAlert,
    className:
      "border-sky-300/20 bg-sky-400/8 text-sky-100 shadow-[0_0_10px_rgba(125,211,252,0.1)]",
    iconClassName: "h-2.5 w-2.5",
  },
  MEDIUM: {
    label: "Medium",
    Icon: BadgeAlert,
    className:
      "border-amber-300/25 bg-amber-400/10 text-amber-100 shadow-[0_0_10px_rgba(251,191,36,0.12)]",
    iconClassName: "h-2.5 w-2.5",
  },
  HIGH: {
    label: "High",
    Icon: TriangleAlert,
    className:
      "border-orange-300/30 bg-orange-500/12 text-orange-100 shadow-[0_0_10px_rgba(251,146,60,0.15)]",
    iconClassName: "h-2.5 w-2.5",
  },
  CRITICAL: {
    label: "Critical",
    Icon: TriangleAlert,
    className:
      "border-red-300/35 bg-red-500/14 text-red-100 shadow-[0_0_10px_rgba(248,113,113,0.18)]",
    iconClassName: "h-2.5 w-2.5",
  },
  "ULTRA-CRITICAL": {
    label: "Ultra",
    Icon: OctagonAlert,
    className:
      "border-rose-200/40 bg-rose-500/16 text-rose-50 shadow-[0_0_12px_rgba(251,113,133,0.22)]",
    iconClassName: "h-2.5 w-2.5",
  },
};

function getMatrixPriorityIconSignal(
  priority?: string | null
): MatrixPrioritySignal | null {
  const normalized = normalizePriorityCode(priority);
  if (normalized === "NO") return null;
  return MATRIX_PRIORITY_SIGNALS[normalized] ?? null;
}

function toScheduleHabit(habit: HabitRow): HabitScheduleItem {
  return {
    id: habit.id,
    name: habit.name,
    memoCaptureConfig: habit.memo_capture_config ?? null,
    durationMinutes: habit.duration_minutes,
    createdAt: habit.created_at,
    updatedAt: habit.updated_at,
    lastCompletedAt: habit.last_completed_at,
    currentStreakDays: habit.current_streak_days,
    longestStreakDays: habit.longest_streak_days,
    habitType: habit.habit_type,
    windowId: null,
    energy: habit.energy,
    recurrence: habit.recurrence,
    recurrenceDays: habit.recurrence_days,
    recurrenceMode: habit.recurrence_mode,
    anchorType: habit.anchor_type,
    anchorValue: habit.anchor_value,
    anchorStartDate: habit.anchor_start_date,
    skillId: habit.skill_id,
    goalId: habit.goal_id,
    completionTarget: habit.completion_target,
    locationContextId: habit.location_context_id,
    locationContextValue: null,
    locationContextName: null,
    daylightPreference: habit.daylight_preference,
    windowEdgePreference: habit.window_edge_preference,
    nextDueOverride: habit.next_due_override,
    window: null,
  };
}

function isHabitDueToday(habit: HabitRow, date: Date, timeZone: string) {
  return getMatrixHabitDueStatus(habit, date, timeZone).isDue;
}

function getRecurrenceCode(value: HabitRow["recurrence"]): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

function isDailyMatrixRecurrence(habit: HabitRow): boolean {
  const recurrence = getRecurrenceCode(habit.recurrence);
  return (
    recurrence === "" ||
    recurrence === "daily" ||
    recurrence === "none" ||
    recurrence === "everyday"
  );
}

function getMatrixOverdueFallbackStart(
  habit: HabitRow,
  date: Date,
  timeZone: string
): Date | null {
  if (!isDailyMatrixRecurrence(habit)) return null;

  const lastCompletedAt = parseOptionalDate(habit.last_completed_at);
  if (lastCompletedAt) {
    return addDaysInTimeZone(
      startOfDayInTimeZone(lastCompletedAt, timeZone),
      1,
      timeZone
    );
  }

  const nextDueOverride = parseOptionalDate(habit.next_due_override);
  if (nextDueOverride && nextDueOverride.getTime() <= date.getTime()) {
    return startOfDayInTimeZone(nextDueOverride, timeZone);
  }

  const anchorStartDate = parseOptionalDate(habit.anchor_start_date);
  if (anchorStartDate) return startOfDayInTimeZone(anchorStartDate, timeZone);

  const createdAt = parseOptionalDate(habit.created_at);
  if (createdAt) return startOfDayInTimeZone(createdAt, timeZone);

  const updatedAt = parseOptionalDate(habit.updated_at);
  if (updatedAt) return startOfDayInTimeZone(updatedAt, timeZone);

  return null;
}

function getMatrixHabitOverdueStart({
  habit,
  evaluation,
  date,
  timeZone,
}: {
  habit: HabitRow;
  evaluation: MatrixHabitDueEvaluation;
  date: Date;
  timeZone: string;
}): Date | null {
  if (!evaluation.isDue) return null;

  const dueStart = evaluation.dueStart ?? null;
  const dayStart = startOfDayInTimeZone(date, timeZone);
  const dueStartDay = dueStart
    ? startOfDayInTimeZone(dueStart, timeZone)
    : null;
  const shouldUseFallback =
    dueStartDay?.getTime() === dayStart.getTime() &&
    (evaluation.debugTag === "DUE_DAILY" ||
      evaluation.debugTag === "DUE_NO_ANCHOR");

  if (!shouldUseFallback) return dueStart;

  return getMatrixOverdueFallbackStart(habit, date, timeZone) ?? dueStart;
}

function getMatrixHabitDueStatus(
  habit: HabitRow,
  date: Date,
  timeZone: string
): MatrixHabitDueStatus {
  const todayEvaluation = evaluateHabitDueOnDate({
    habit: toScheduleHabit(habit),
    date,
    timeZone,
    nextDueOverride: parseOptionalDate(habit.next_due_override),
  });
  const overdueStart = getMatrixHabitOverdueStart({
    habit,
    evaluation: todayEvaluation,
    date,
    timeZone,
  });
  const overdueStartMs = overdueStart?.getTime();
  const isOverdue =
    todayEvaluation.isDue &&
    typeof overdueStartMs === "number" &&
    date.getTime() - overdueStartMs >= MS_PER_DAY * 7;

  return {
    isDue: todayEvaluation.isDue,
    isOverdue,
    dueStart: overdueStart,
    label: isOverdue
      ? "OVERDUE"
      : habit.duration_minutes
        ? "DUE"
        : "DUE TODAY",
  };
}

function resolveHabitMonumentId({
  habit,
  goals,
  skillIdToMonumentId,
}: {
  habit: HabitRow | null | undefined;
  goals: Map<string, GoalRow>;
  skillIdToMonumentId: Map<string, string>;
}) {
  if (!habit) return null;

  const goal = habit.goal_id ? goals.get(habit.goal_id) : null;
  if (goal?.monument_id) return goal.monument_id;

  return habit.skill_id
    ? (skillIdToMonumentId.get(habit.skill_id) ?? null)
    : null;
}

function buildMatrixDueItems({
  habits,
  routines,
}: {
  habits: MatrixHabit[];
  routines: Map<string, RoutineRow>;
}): MatrixDueItem[] {
  const dueItems: MatrixDueItem[] = [];
  const routineHabitGroups = new Map<string, MatrixHabit[]>();

  for (const habit of habits) {
    const routineId = habit.routine_id?.trim();
    if (!routineId) {
      dueItems.push({
        kind: "habit",
        id: habit.id,
        name: habit.name,
        monumentId: habit.monumentId,
        skillIds: habit.skillIds,
        habit,
      });
      continue;
    }

    const group = routineHabitGroups.get(routineId);
    if (group) {
      group.push(habit);
    } else {
      routineHabitGroups.set(routineId, [habit]);
    }
  }

  for (const [routineId, routineHabits] of routineHabitGroups) {
    if (routineHabits.length === 0) continue;

    const routine = routines.get(routineId);
    const sortedHabits = [...routineHabits].sort((a, b) => {
      const firstPosition =
        typeof a.routine_position === "number" &&
        Number.isFinite(a.routine_position)
          ? a.routine_position
          : Number.POSITIVE_INFINITY;
      const secondPosition =
        typeof b.routine_position === "number" &&
        Number.isFinite(b.routine_position)
          ? b.routine_position
          : Number.POSITIVE_INFINITY;
      if (firstPosition !== secondPosition) {
        return firstPosition - secondPosition;
      }
      return a.name.localeCompare(b.name);
    });
    const matrixRoutineHabits: MatrixRoutineHabit[] = sortedHabits.map(
      (habit, index) => ({
        id: habit.id,
        name: habit.name,
        dueLabel: habit.dueStatus?.label ?? null,
        skillIcon: habit.skillIcon,
        completed: isMatrixDueHabitCompleted(habit),
        routinePosition: habit.routine_position ?? index + 1,
        currentStreakDays: habit.current_streak_days,
        habitType: habit.habit_type,
        recurrence: habit.recurrence,
        durationMinutes: habit.duration_minutes,
        energy: habit.energy,
        goalId: habit.goal_id,
        skillId: habit.skill_id,
        routineId: habit.routine_id,
        locationContextId: habit.location_context_id,
        daylightPreference: habit.daylight_preference,
        windowEdgePreference: habit.window_edge_preference,
        nextDueOverride: habit.next_due_override,
        sourceHabit: habit,
      })
    );
    const routineSkillIds = Array.from(
      new Set(sortedHabits.flatMap((habit) => habit.skillIds))
    );
    const routineMonumentId =
      sortedHabits.find((habit) => habit.monumentId)?.monumentId ?? null;
    const totalDuration = sortedHabits.reduce((sum, habit) => {
      const duration = habit.duration_minutes;
      return typeof duration === "number" && Number.isFinite(duration)
        ? sum + duration
        : sum;
    }, 0);
    const routineName = routine?.name?.trim() || "Routine";
    const routineIcon = routine?.icon?.trim() || "🔁";
    const routineItem: MatrixRoutine = {
      id: routineId,
      name: routineName,
      description: routine?.description ?? null,
      icon: routineIcon,
      habits: matrixRoutineHabits,
      completed: getMatrixRoutineProgress(matrixRoutineHabits).isComplete,
      monumentId: routineMonumentId,
      skillIds: routineSkillIds,
      glyph: routineIcon,
      dueHabitCount: matrixRoutineHabits.length,
      totalDueDurationMinutes: totalDuration > 0 ? totalDuration : null,
      sortRank: Math.min(
        ...sortedHabits.map((habit) => getMatrixHabitTypeRank(habit.habit_type))
      ),
    };

    dueItems.push({
      kind: "routine",
      id: `routine:${routineId}`,
      name: routineName,
      monumentId: routineMonumentId,
      skillIds: routineSkillIds,
      routine: routineItem,
    });
  }

  return dueItems;
}

function groupBySkill<T extends { skillIds: string[] }>({
  items,
  skills,
}: {
  items: T[];
  skills: Map<string, SkillRow>;
}): MonumentGroup<T>[] {
  const groupLookup = new Map<string, MonumentGroup<T>>();

  for (const item of items) {
    const itemSkillIds = item.skillIds.length
      ? item.skillIds
      : [UNLINKED_GROUP_KEY];
    const itemGroupKeys = new Set(
      itemSkillIds.map((skillId) =>
        skillId === UNLINKED_GROUP_KEY || !skills.has(skillId)
          ? UNLINKED_GROUP_KEY
          : skillId
      )
    );

    for (const skillId of itemGroupKeys) {
      const skill =
        skillId === UNLINKED_GROUP_KEY ? null : skills.get(skillId);
      const key = skill?.id ?? UNLINKED_GROUP_KEY;
      const existing = groupLookup.get(key);
      if (existing) {
        existing.items.push(item);
        continue;
      }

      groupLookup.set(key, {
        key,
        title: skill?.name ?? "Unlinked",
        emoji: skill?.icon ?? null,
        items: [item],
      });
    }
  }

  return Array.from(groupLookup.values()).sort((a, b) => {
    if (a.key === UNLINKED_GROUP_KEY) return 1;
    if (b.key === UNLINKED_GROUP_KEY) return -1;
    return a.title.localeCompare(b.title);
  });
}

function getMatrixHabitTypeGroupKey(
  habitType: string | null | undefined
): MatrixTypeGroupKey {
  const normalized = normalizeRelatedHabitType(habitType);
  if (normalized === "CHORE") return "chore";
  if (normalized === "SYNC") return "sync";
  return "habit";
}

function getMatrixRoutineTypeGroupKey(
  routine: MatrixRoutine
): MatrixTypeGroupKey {
  const habitTypeGroups = new Set(
    routine.habits.map((habit) =>
      getMatrixHabitTypeGroupKey(habit.sourceHabit.habit_type)
    )
  );

  if (habitTypeGroups.size === 1) {
    return Array.from(habitTypeGroups)[0] ?? "habit";
  }

  return "habit";
}

function getMatrixEventTypeGroupKey(event: MatrixEvent): MatrixTypeGroupKey {
  if (event.instance.source_type === "PROJECT" || event.goal) {
    return "project";
  }

  if (event.habit) {
    return getMatrixHabitTypeGroupKey(event.habit.habit_type);
  }

  if (event.routine) {
    return getMatrixRoutineTypeGroupKey(event.routine);
  }

  return "habit";
}

function getMatrixDueItemTypeGroupKey(
  item: MatrixDueItem
): MatrixTypeGroupKey {
  if (item.kind === "habit") {
    return getMatrixHabitTypeGroupKey(item.habit.habit_type);
  }

  return getMatrixRoutineTypeGroupKey(item.routine);
}

function getMatrixSkillSortToken<T extends { skillIds: string[] }>(
  item: T,
  skills: Map<string, SkillRow>
): string {
  const tokens = item.skillIds
    .map((skillId) => {
      const skill = skills.get(skillId);
      if (!skill) return null;

      return `${skill.name.trim().toLocaleLowerCase()}|${skill.icon ?? ""}|${skill.id}`;
    })
    .filter((token): token is string => Boolean(token))
    .sort((a, b) => a.localeCompare(b));

  return tokens[0] ?? "\uFFFF|Unlinked";
}

function sortMatrixItemsBySkill<T extends { skillIds: string[] }>(
  items: T[],
  skills: Map<string, SkillRow>
): T[] {
  return [...items].sort((a, b) =>
    getMatrixSkillSortToken(a, skills).localeCompare(
      getMatrixSkillSortToken(b, skills)
    )
  );
}

function groupByType<T extends { skillIds: string[] }>({
  items,
  skills,
  getTypeGroupKey,
  sortItems,
}: {
  items: T[];
  skills: Map<string, SkillRow>;
  getTypeGroupKey(item: T): MatrixTypeGroupKey;
  sortItems(items: T[]): T[];
}): MonumentGroup<T>[] {
  const groupLookup = new Map<MatrixTypeGroupKey, MonumentGroup<T>>();

  for (const item of sortItems(items)) {
    const typeGroupKey = getTypeGroupKey(item);
    const definition = MATRIX_TYPE_GROUP_DEFINITIONS[typeGroupKey];
    const existing = groupLookup.get(typeGroupKey);
    if (existing) {
      existing.items.push(item);
      continue;
    }

    groupLookup.set(typeGroupKey, {
      key: definition.key,
      title: definition.title,
      emoji: definition.emoji,
      sortValue: definition.sortValue,
      items: [item],
    });
  }

  return Array.from(groupLookup.entries())
    .sort(
      ([firstKey], [secondKey]) =>
        MATRIX_TYPE_GROUP_DEFINITIONS[firstKey].sortValue.localeCompare(
          MATRIX_TYPE_GROUP_DEFINITIONS[secondKey].sortValue
        )
    )
    .map(([, group]) => ({
      ...group,
      items: sortMatrixItemsBySkill(group.items, skills),
    }));
}

function groupByMonument<T extends { monumentId: string | null }>({
  items,
  monuments,
}: {
  items: T[];
  monuments: Monument[];
}): MonumentGroup<T>[] {
  const monumentLookup = new Map(
    monuments.map((monument) => [monument.id, monument])
  );
  const groupLookup = new Map<string, MonumentGroup<T>>();

  for (const item of items) {
    const monument = item.monumentId ? monumentLookup.get(item.monumentId) : null;
    const key = monument?.id ?? UNLINKED_GROUP_KEY;
    const existing = groupLookup.get(key);
    if (existing) {
      existing.items.push(item);
      continue;
    }
    groupLookup.set(key, {
      key,
      title: monument?.title ?? "Unlinked",
      emoji: monument?.emoji ?? null,
      items: [item],
    });
  }

  return Array.from(groupLookup.values()).sort((a, b) => {
    if (a.key === UNLINKED_GROUP_KEY) return 1;
    if (b.key === UNLINKED_GROUP_KEY) return -1;
    return a.title.localeCompare(b.title);
  });
}

function getBlockEnergyLevel({
  event,
  dayTypeTimeBlockById,
  dayTypeTimeBlockByTimeBlockId,
}: {
  event: MatrixEvent;
  dayTypeTimeBlockById: Map<string, DayTypeTimeBlockRow>;
  dayTypeTimeBlockByTimeBlockId: Map<string, DayTypeTimeBlockRow>;
}): FlameLevel {
  const dayTypeTimeBlock =
    event.instance.day_type_time_block_id
      ? dayTypeTimeBlockById.get(event.instance.day_type_time_block_id)
      : null;
  const fallbackDayTypeTimeBlock =
    !dayTypeTimeBlock && event.instance.time_block_id
      ? dayTypeTimeBlockByTimeBlockId.get(event.instance.time_block_id)
      : null;

  return normalizeFlameLevel(
    dayTypeTimeBlock?.energy ??
      fallbackDayTypeTimeBlock?.energy ??
      event.instance.energy_resolved ??
      "NO"
  );
}

function groupEventsByBlock({
  items,
  timeBlocks,
  dayTypeTimeBlockById,
  dayTypeTimeBlockByTimeBlockId,
}: {
  items: MatrixEvent[];
  timeBlocks: Map<string, TimeBlockRow>;
  dayTypeTimeBlockById: Map<string, DayTypeTimeBlockRow>;
  dayTypeTimeBlockByTimeBlockId: Map<string, DayTypeTimeBlockRow>;
}): MonumentGroup<MatrixEvent>[] {
  const groupLookup = new Map<string, MonumentGroup<MatrixEvent>>();

  for (const item of items) {
    const timeBlock = item.instance.time_block_id
      ? timeBlocks.get(item.instance.time_block_id)
      : null;
    const key = timeBlock?.id ?? NO_BLOCK_GROUP_KEY;
    const existing = groupLookup.get(key);
    if (existing) {
      existing.items.push(item);
      continue;
    }

    groupLookup.set(key, {
      key,
      title: timeBlock?.label ?? "No Block",
      emoji: timeBlock ? null : "◇",
      energyLevel: timeBlock
        ? getBlockEnergyLevel({
            event: item,
            dayTypeTimeBlockById,
            dayTypeTimeBlockByTimeBlockId,
          })
        : "EXTREME",
      sortValue: timeBlock?.start_local ?? null,
      endValue: timeBlock?.end_local ?? null,
      items: [item],
    });
  }

  return Array.from(groupLookup.values()).sort((a, b) => {
    if (a.key === NO_BLOCK_GROUP_KEY) return 1;
    if (b.key === NO_BLOCK_GROUP_KEY) return -1;
    return compareMatrixTimeBlockStarts(a.sortValue, b.sortValue);
  });
}

function groupUnscheduledDueHabitsByNoBlock(
  items: MatrixDueItem[]
): MonumentGroup<MatrixDueItem>[] {
  return items.length
    ? [
        {
          key: NO_BLOCK_GROUP_KEY,
          title: "No Block",
          emoji: "◇",
          energyLevel: "EXTREME",
          items,
        },
      ]
    : [];
}

function mergeMatrixMonumentGroups({
  scheduledGroups,
  unscheduledDueHabitGroups,
}: {
  scheduledGroups: MonumentGroup<MatrixEvent>[];
  unscheduledDueHabitGroups: MonumentGroup<MatrixDueItem>[];
}): MatrixMonumentGroup[] {
  const groupLookup = new Map<string, MatrixMonumentGroup>();

  for (const group of scheduledGroups) {
    groupLookup.set(group.key, {
      key: group.key,
      title: group.title,
      emoji: group.emoji,
      energyLevel: group.energyLevel,
      sortValue: group.sortValue,
      endValue: group.endValue,
      scheduledItems: group.items,
      unscheduledDueItems: [],
    });
  }

  for (const group of unscheduledDueHabitGroups) {
    const existing = groupLookup.get(group.key);
    if (existing) {
      existing.unscheduledDueItems = group.items;
      continue;
    }

    groupLookup.set(group.key, {
      key: group.key,
      title: group.title,
      emoji: group.emoji,
      energyLevel: group.energyLevel,
      sortValue: group.sortValue,
      endValue: group.endValue,
      scheduledItems: [],
      unscheduledDueItems: group.items,
    });
  }

  return Array.from(groupLookup.values()).sort((a, b) => {
    if (a.key === UNLINKED_GROUP_KEY || a.key === NO_BLOCK_GROUP_KEY) return 1;
    if (b.key === UNLINKED_GROUP_KEY || b.key === NO_BLOCK_GROUP_KEY) return -1;
    if (a.sortValue || b.sortValue) {
      return compareMatrixTimeBlockStarts(a.sortValue, b.sortValue);
    }
    return a.title.localeCompare(b.title);
  });
}

function getLocalClockMinutes(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return Number.isFinite(hour) && Number.isFinite(minute)
    ? hour * 60 + minute
    : 0;
}

function getClockValueMinutes(value: string | null | undefined) {
  const match = value?.match(/(?:^|T|\s)(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
}

function getDashboardScheduledEventTimes(event: MatrixEvent) {
  const start = Date.parse(event.instance.start_utc ?? event.instance.scheduled_at);
  if (!Number.isFinite(start)) return null;
  const explicitEnd = event.instance.end_utc
    ? Date.parse(event.instance.end_utc)
    : Number.NaN;
  const duration = event.instance.duration_min ?? 0;
  return {
    start,
    end: Number.isFinite(explicitEnd)
      ? explicitEnd
      : start + Math.max(duration, 1) * 60_000,
  };
}

function getRecommendedDashboardGroupKey({
  category,
  groups,
  now,
  timeZone,
}: {
  category: string;
  groups: MatrixMonumentGroup[];
  now: Date;
  timeZone: string;
}) {
  if (!groups.length) return null;

  if (category === "Time of Day") {
    const minute = getLocalClockMinutes(now, timeZone);
    const desired = minute >= 240 && minute < 720
      ? "Morning"
      : minute >= 720 && minute < 1020
        ? "Afternoon"
        : "Evening";
    return groups.find((group) => group.title === desired)?.key ?? groups[0].key;
  }

  if (category === "Blocks") {
    const rawMinute = getLocalClockMinutes(now, timeZone);
    const currentMinute = rawMinute < 240 ? rawMinute + 1440 : rawMinute;
    const configured = groups.flatMap((group) => {
      const rawStart = getClockValueMinutes(group.sortValue);
      const rawEnd = getClockValueMinutes(group.endValue);
      if (rawStart === null || rawEnd === null) return [];
      const start = rawStart < 240 ? rawStart + 1440 : rawStart;
      let end = rawEnd < 240 ? rawEnd + 1440 : rawEnd;
      if (end <= start) end += 1440;
      return [{ group, start, end }];
    }).sort((a, b) => a.start - b.start);
    const active = configured.find(({ start, end }) => currentMinute >= start && currentMinute < end);
    if (active) return active.group.key;
    const upcoming = configured.find(({ start }) => start > currentMinute);
    if (upcoming) return upcoming.group.key;
    if (configured.length) return configured[configured.length - 1].group.key;
  }

  const eventCandidates = groups.flatMap((group) =>
    group.scheduledItems.flatMap((event) => {
      const times = getDashboardScheduledEventTimes(event);
      return times ? [{ group, event, ...times }] : [];
    })
  );
  const nowMs = now.getTime();
  const activeEvent = eventCandidates.find(({ start, end }) => start <= nowMs && nowMs < end);
  if (activeEvent) return activeEvent.group.key;
  const upcomingEvent = eventCandidates
    .filter(({ start }) => start > nowMs)
    .sort((a, b) => a.start - b.start)[0];
  if (upcomingEvent) return upcomingEvent.group.key;
  return groups[0].key;
}

function MatrixCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-3xl border border-white/10 bg-[linear-gradient(145deg,#07080A_0%,#090A0D_58%,#0D0E11_100%)] shadow-[0_24px_60px_-45px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.035)]",
        className
      )}
    >
      {children}
    </div>
  );
}

function MatrixLoadingRows() {
  const loadingRows = Array.from(
    { length: MATRIX_LOADING_ROW_COUNT },
    (_, index) => ({
      labelWidth: `${72 + (index % 4) * 14}px`,
    })
  );

  return (
    <div className="space-y-1.5 px-0.5 py-0.5">
      {loadingRows.map((row, index) => (
        <div
          key={index}
          className="flex min-h-6 animate-pulse items-center justify-between gap-2 px-0.5"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="grid h-4 w-4 shrink-0 place-items-center rounded-md bg-white/[0.045]">
              <span className="h-1.5 w-1.5 rounded-full bg-white/[0.09]" />
            </span>
            <span
              className="h-2 rounded-full bg-white/[0.075] shadow-[0_0_18px_-12px_rgba(255,255,255,0.45)]"
              style={{ width: row.labelWidth }}
            />
          </div>

          {index === 0 ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="h-4 w-12 rounded-full border border-white/8 bg-white/[0.045] sm:w-14" />
              <span className="h-5 w-5 rounded-md border border-white/8 bg-white/[0.035]" />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}


function MatrixSmallEventCard({
  glyph,
  title,
  subtitle,
  meta,
  className,
  status,
  completed = false,
  expanded = false,
  children,
}: {
  glyph: string;
  title: string;
  subtitle?: string | null;
  meta: ReactNode;
  className?: string | null;
  status?: string | null;
  completed?: boolean;
  expanded?: boolean;
  children?: ReactNode;
}) {
  const hasExpandedChildren = Boolean(children) && expanded;

  return (
    <div
      className={cn(
        MATRIX_LIBRARY_SMALL_CARD_CLASS,
        className,
        hasExpandedChildren ? "h-auto aspect-auto" : null
      )}
      style={completed ? getMatrixCompleteShimmerStyle() : undefined}
    >
      {status && !completed ? (
        <span className="pointer-events-none absolute right-1.5 top-1.5 max-w-[58%] truncate rounded-full border border-white/8 bg-black/20 px-1 py-[2px] text-[6px] font-semibold uppercase leading-none tracking-[0.06em] text-white/42">
          {status}
        </span>
      ) : null}

      <div
        className={cn(
          "relative z-[2] flex flex-col items-center justify-center gap-1 text-center",
          hasExpandedChildren ? "min-h-[108px]" : "h-full min-h-0"
        )}
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.055] text-[10px] font-semibold leading-none text-white/82 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_5px_10px_rgba(0,0,0,0.3)]">
          {glyph}
        </span>

        <div className="flex min-h-0 w-full min-w-0 items-center justify-center">
          <span
            className="line-clamp-3 w-full min-w-0 break-words px-0.5 text-center text-[7px] font-semibold leading-[0.72rem] text-white/92 whitespace-normal"
            style={{ hyphens: "auto" }}
          >
            {title}
          </span>
        </div>
        {subtitle ? (
          <span className="block max-w-full truncate px-1 text-[6px] font-semibold leading-none text-white/54">
            {subtitle}
          </span>
        ) : null}

        <div className="flex h-[14px] w-full shrink-0 items-center justify-center">
          {meta}
        </div>
      </div>
      {children}
    </div>
  );
}

function MatrixEventRowCard({
  glyph,
  title,
  subtitle,
  meta,
  status,
  completed = false,
  overdue = false,
  className,
  open = false,
  onOpenChange,
  children,
}: {
  glyph: string;
  title: string;
  subtitle?: string | null;
  meta: ReactNode;
  status?: string | null;
  completed?: boolean;
  overdue?: boolean;
  className?: string | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div
      role={onOpenChange ? "button" : undefined}
      tabIndex={onOpenChange ? 0 : undefined}
      aria-expanded={onOpenChange ? open : undefined}
      onClick={onOpenChange ? () => onOpenChange(!open) : undefined}
      onKeyDown={
        onOpenChange
          ? (event: KeyboardEvent<HTMLDivElement>) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onOpenChange(!open);
            }
          : undefined
      }
      className={cn(
        "relative flex min-h-[56px] w-full min-w-0 select-none rounded-lg border px-3 py-1.5 text-left text-white transition-[filter,transform,border-color,box-shadow] duration-200 [-webkit-touch-callout:none] [-webkit-user-select:none] [user-select:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/40",
        children ? "flex-col" : null,
        completed
          ? MATRIX_ROW_NEXUS_COMPLETED_CARD_CLASS
          : className,
        onOpenChange
          ? "cursor-pointer"
          : null,
        open ? "ring-1 ring-white/[0.08]" : null,
        overdue && !completed
          ? "outline-rose-300/[0.22] shadow-[0_0_0_1px_rgba(244,63,94,0.08),0_18px_36px_rgba(56,16,24,0.26),inset_0_1px_0_rgba(255,255,255,0.09)]"
          : null
      )}
      style={completed ? getMatrixCompleteShimmerStyle() : undefined}
    >
      {completed ? (
        <span
          className="focus-pomo-start-glint pointer-events-none absolute inset-0 rounded-[inherit]"
          aria-hidden="true"
        />
      ) : null}
      <div className="relative z-[2] flex w-full min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <span
            className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.08] p-0.5 text-center text-[15px] leading-none text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            aria-hidden="true"
          >
            <span className="flex size-6 max-w-full items-center justify-center truncate">
              {glyph}
            </span>
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="block min-w-0 flex-1 line-clamp-2 break-words text-[13px] font-semibold leading-snug tracking-wide text-white">
              {title}
            </span>
            {subtitle ? (
              <span className="block min-w-0 truncate text-[10px] font-semibold leading-tight text-white/58">
                {subtitle}
              </span>
            ) : null}
            <div className="flex min-w-0 items-center overflow-hidden whitespace-nowrap text-[7px] font-semibold uppercase leading-none tracking-[0.14em] text-white/60 md:text-[8px]">
              {status && !completed ? (
                <span
                  className={cn(
                    "min-w-0 truncate",
                    overdue ? "text-rose-50/90" : null
                  )}
                >
                  {status}
                </span>
              ) : null}
              {status && !completed ? (
                <span className="mx-1.5 text-white/28">/</span>
              ) : null}
              {meta}
            </div>
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}

function MatrixTodoRow({
  title,
  completed,
  disabled = false,
  glyph,
  meta,
  trailingAction,
  density = "default",
  dashboardCheckbox = false,
  onToggle,
  onOpen,
}: {
  title: string;
  completed: boolean;
  disabled?: boolean;
  glyph?: string | null;
  meta?: string | null;
  trailingAction?: ReactNode;
  density?: MatrixTodoRowDensity;
  dashboardCheckbox?: boolean;
  onToggle(source: MatrixXpSourceCapture): void;
  onOpen?: () => void;
}) {
  return (
    <div
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={
        onOpen
          ? (event: KeyboardEvent<HTMLDivElement>) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onOpen();
            }
          : undefined
      }
      className={cn(
        "group/todo-row flex w-full min-w-0 items-center rounded-lg bg-transparent text-left text-white/84 transition-colors hover:bg-white/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        dashboardCheckbox
          ? "min-h-10 gap-1.5 pr-2 text-sm"
          : density === "compact"
            ? "min-h-[30px] gap-1.5 py-0.5 pl-0.5 pr-1.5 text-[13px]"
            : "min-h-8 gap-2 py-1 pl-1 pr-2 text-sm",
        onOpen ? "cursor-pointer" : null,
        disabled ? "opacity-60" : null
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={completed}
        aria-label={completed ? "Mark item incomplete" : "Mark item complete"}
        disabled={disabled}
        data-matrix-checkbox="true"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const sourceRow = event.currentTarget.closest(
            '[data-creator-xp-source="matrix-card"]'
          );
          onToggle({
            rect: getUsableMatrixXpRect(sourceRow),
            origin: "card",
          });
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        onTouchEnd={(event) => event.stopPropagation()}
        className={cn(
          "relative z-10 flex shrink-0 items-center justify-center outline-none disabled:cursor-wait focus-visible:ring-2 focus-visible:ring-white/35",
          // Extend the hit area into the row height and the gap before the glyph.
          dashboardCheckbox
            ? "size-[22px] rounded-full p-0 after:absolute after:-inset-y-[5px] after:left-0 after:-right-1.5"
            : density === "compact"
              ? "h-7 w-7 rounded-md"
              : "size-8 rounded-md"
        )}
      >
        {dashboardCheckbox ? (
          <span
            aria-hidden="true"
            className={cn(
              "box-border flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border p-0 transition",
              completed
                ? "border-emerald-200/45 bg-emerald-500 text-white"
                : "border-white/25 bg-black/20 text-transparent"
            )}
          >
            {completed ? (
              <svg
                viewBox="0 0 24 24"
                className="h-3 w-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m5 12 4 4L19 6" />
              </svg>
            ) : null}
          </span>
        ) : (
          <span
            className={cn(
              "relative flex h-4 w-4 items-center justify-center rounded-[0.32rem] border transition",
              completed
                ? "shimmer-border-complete focus-pomo-start-glint isolate z-0 overflow-hidden border-green-900/45 bg-[linear-gradient(155deg,rgba(34,197,94,0.94)_0%,rgba(22,163,74,0.97)_48%,rgba(21,128,61,0.98)_100%)] text-white shadow-[0_8px_16px_rgba(3,83,45,0.24),inset_0_1px_0_rgba(255,255,255,0.045),inset_0_-2px_8px_rgba(0,0,0,0.11)] ring-1 ring-green-900/45"
                : "border-white/16 bg-black/24 text-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            )}
          >
            <span
              className={cn(
                "h-2 w-1.5 rotate-45 border-b-2 border-r-2 border-current transition-opacity",
                completed ? "opacity-100" : "opacity-0"
              )}
            />
          </span>
        )}
      </button>
      {glyph ? (
        <span
          className={cn(
            "flex shrink-0 items-center justify-center truncate leading-none text-white/70",
            dashboardCheckbox
              ? "size-[18px] text-[14px]"
              : density === "compact"
                ? "h-3.5 w-3.5 text-[0.72rem]"
                : "h-4 w-4 text-[0.78rem]",
            completed ? "text-white/42" : null
          )}
          aria-hidden="true"
        >
          {glyph}
        </span>
      ) : null}
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-white/84",
          density === "compact" ? "leading-[1.05rem]" : "leading-snug",
          completed ? "text-white/42 line-through" : null
        )}
      >
        {title}
      </span>
      {meta ? (
        <span
          className={cn(
            "max-w-[35%] shrink-0 truncate font-semibold uppercase text-white/38",
            density === "compact"
              ? "text-[8px] leading-none tracking-[0.06em]"
              : "text-[9px] tracking-[0.08em]",
            completed ? "text-white/28" : null
          )}
        >
          {meta}
        </span>
      ) : null}
      {trailingAction ? (
        <span
          className={cn(
            "flex shrink-0 items-center justify-center",
            density === "compact" ? "w-8" : "w-9"
          )}
        >
          {trailingAction}
        </span>
      ) : null}
    </div>
  );
}

function MatrixHabitCard({
  glyph,
  title,
  subtitle,
  pill,
  habitType,
  isFitnessPlanManaged = false,
  overdue,
  status,
  completed = false,
  density = "large",
  expanded = false,
  children,
}: {
  glyph: string;
  title: string;
  subtitle?: string | null;
  pill: string;
  habitType: string | null | undefined;
  isFitnessPlanManaged?: boolean;
  overdue: boolean;
  status?: string | null;
  completed?: boolean;
  density?: MatrixCardDensity;
  expanded?: boolean;
  children?: ReactNode;
}) {
  const isCompleted =
    completed || status?.trim().toLowerCase() === "completed";
  const isSmall = density === "small";
  const displayGlyph = isFitnessPlanManaged ? "🏋️" : glyph;
  const displayTitle = isFitnessPlanManaged ? FITNESS_PLAN_HABIT_TITLE : title;
  const displaySubtitle =
    isFitnessPlanManaged && subtitle && density === "small"
      ? formatFitnessPlanRoutineTitleForCompactCard(subtitle)
      : subtitle;
  const displayPill = isCompleted ? "COMPLETE" : pill;
  const pillClass = isCompleted
    ? "border-emerald-200/25 bg-emerald-400/15 text-emerald-50"
    : overdue
      ? "border-rose-200/20 bg-rose-950/35 text-rose-100/85"
      : "border-white/10 bg-white/[0.06] text-white/65";
  const rowPillClass = isCompleted
    ? "border-emerald-200/25 bg-emerald-400/15 text-emerald-50"
    : overdue
      ? "border-rose-200/[0.22] bg-rose-950/[0.26] text-rose-50/90"
      : "border-white/10 bg-white/[0.06] text-white/65";
  const glyphBadgeClass =
    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.055] text-xs font-semibold leading-none text-white/82 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_6px_12px_rgba(0,0,0,0.35)] sm:h-7 sm:w-7";
  const completedGlyphBadgeClass =
    "!border-white/10 !bg-white/[0.055] !text-white/82 !shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_6px_12px_rgba(0,0,0,0.35)]";

  if (density === "row") {
    return (
      <MatrixEventRowCard
        glyph={displayGlyph}
        title={displayTitle}
        subtitle={displaySubtitle}
        status={status}
        completed={isCompleted}
        overdue={overdue}
        className={getHabitRowTypeClass(habitType, isFitnessPlanManaged)}
        meta={
          <span
            className={cn(
              "w-fit max-w-full rounded-full border px-2 py-[3px] text-[8px] font-semibold uppercase leading-none tracking-[0.08em] shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]",
              rowPillClass
            )}
          >
            {displayPill}
          </span>
        }
      />
    );
  }

  if (isSmall) {
    return (
      <MatrixSmallEventCard
        glyph={displayGlyph}
        title={displayTitle}
        subtitle={displaySubtitle}
        status={status}
        completed={isCompleted}
        expanded={expanded}
        className={cn(
          isCompleted
            ? ["emerald-completed-compact", "shimmer-border-complete"]
            : [
                getHabitCardTypeClass(habitType, isFitnessPlanManaged),
                getHabitCardBorderClass(habitType, isFitnessPlanManaged),
                overdue ? "related-habit-due-border" : null,
              ]
        )}
        meta={
          <span
            className={cn(
              "w-fit max-w-none whitespace-nowrap rounded-full border px-1.5 py-[2px] text-[6px] font-semibold uppercase leading-none tracking-[0.06em] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] sm:text-[7px]",
              pillClass
            )}
          >
            {displayPill}
          </span>
        }
      >
        {children}
      </MatrixSmallEventCard>
    );
  }

  const hasExpandedChildren = Boolean(children) && expanded;

  return (
    <div
      className={cn(
        isCompleted
          ? cn(
              "goal-card group relative flex aspect-[5/6] w-full transform-gpu flex-col text-white transition duration-200 select-none",
              isSmall
                ? "h-full min-h-[108px] rounded-xl p-[0.65rem_0.45rem]"
                : "min-h-[96px] rounded-2xl p-3 sm:p-4"
            )
          : isSmall
            ? MATRIX_LIBRARY_SMALL_CARD_CLASS
            : MATRIX_LIBRARY_CARD_CLASS,
        isCompleted
          ? ["emerald-completed-compact", "shimmer-border-complete"]
          : [
              getHabitCardTypeClass(habitType, isFitnessPlanManaged),
              getHabitCardBorderClass(habitType, isFitnessPlanManaged),
              overdue ? "related-habit-due-border" : null,
            ],
        hasExpandedChildren ? "h-auto aspect-auto" : null
      )}
      style={isCompleted ? getMatrixCompleteShimmerStyle() : undefined}
    >
      {status && !isCompleted ? (
        <span
          className={cn(
            "pointer-events-none absolute max-w-[58%] truncate rounded-full border font-semibold uppercase leading-none tracking-[0.06em]",
            isSmall
              ? "right-1.5 top-1.5 px-1 py-[2px] text-[6px]"
              : "right-2.5 top-2.5 px-1.5 py-[3px] text-[7px]",
            "border-white/8 bg-black/20 text-white/42"
          )}
        >
          {status}
        </span>
      ) : null}
      <div
        className={cn(
          "relative z-[2] flex min-h-0 flex-1 flex-col items-center justify-center text-center",
          isSmall ? "gap-1" : "gap-1.5",
          hasExpandedChildren ? "min-h-[96px]" : null
        )}
      >
        <span
          className={cn(
            isSmall
              ? "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.055] text-[10px] font-semibold leading-none text-white/82 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_5px_10px_rgba(0,0,0,0.3)] sm:h-6 sm:w-6"
              : glyphBadgeClass,
            isCompleted ? completedGlyphBadgeClass : null
          )}
        >
          {displayGlyph}
        </span>
        <div className="flex min-h-0 w-full min-w-0 items-center justify-center">
          <span
            className={cn(
              "line-clamp-3 w-full min-w-0 break-words px-0.5 text-center font-semibold leading-[1.05] text-white/92 whitespace-normal",
              isSmall ? "text-[7px] sm:text-[8px]" : "text-[9px] sm:text-[10px]"
            )}
            style={{ hyphens: "auto" }}
          >
            {isFitnessPlanManaged ? (
              <Dumbbell className="mr-1 inline h-3 w-3 align-[-2px] text-white/72" aria-hidden="true" />
            ) : null}
            {displayTitle}
          </span>
        </div>
        {displaySubtitle ? (
          <span className="block max-w-full truncate px-1 text-[8px] font-semibold leading-none text-white/56">
            {displaySubtitle}
          </span>
        ) : null}
        <div
          className={cn(
            "flex min-w-0 items-center justify-center",
            isSmall ? "h-[14px] shrink-0" : null
          )}
        >
          <span
            className={cn(
              "w-fit max-w-none whitespace-nowrap rounded-full border font-semibold uppercase leading-none tracking-[0.06em] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]",
              isSmall
                ? "px-1.5 py-[2px] text-[6px] sm:text-[7px]"
                : "px-2 py-[3px] text-[8px]",
              pillClass
            )}
          >
            {displayPill}
          </span>
        </div>
      </div>
      {children}
    </div>
  );
}


function MatrixProjectTaskDetails({
  tasks,
  density,
  todoRowDensity = "default",
  open,
  glyph,
  completingInstanceIds,
  onCompleteTask,
}: {
  tasks: MatrixProjectTask[];
  density: MatrixCardDensity;
  todoRowDensity?: MatrixTodoRowDensity;
  open: boolean;
  glyph: string;
  completingInstanceIds?: ReadonlySet<string>;
  onCompleteTask?: (
    task: MatrixProjectTask,
    source?: MatrixXpSourceCapture | null
  ) => void;
}) {
  const projectTaskTouchStartRef = useRef<{
    taskId: string;
    x: number;
    y: number;
  } | null>(null);
  const projectTaskLastTapRef = useRef<{
    taskId: string;
    time: number;
  } | null>(null);
  const completeProjectTask = useCallback(
    (task: MatrixProjectTask, source?: MatrixXpSourceCapture | null) => {
      if (task.sourceInstance.source_type !== "TASK") {
        void hapticWarningPattern();
        return;
      }
      if (completingInstanceIds?.has(task.sourceInstance.id)) {
        void hapticWarningPattern();
        return;
      }
      onCompleteTask?.(task, source);
    },
    [completingInstanceIds, onCompleteTask]
  );
  const handleProjectTaskDoubleClick = useCallback(
    (task: MatrixProjectTask, event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      completeProjectTask(
        task,
        getMatrixXpSourceFromInteraction(event, {
          clientX: event.clientX,
          clientY: event.clientY,
        })
      );
    },
    [completeProjectTask]
  );
  const handleProjectTaskKeyDown = useCallback(
    (task: MatrixProjectTask, event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      completeProjectTask(task, {
        rect: getUsableMatrixXpRect(event.currentTarget),
        origin: "card",
      });
    },
    [completeProjectTask]
  );
  const handleProjectTaskTouchStart = useCallback(
    (task: MatrixProjectTask, event: TouchEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (
        task.sourceInstance.source_type !== "TASK" ||
        completingInstanceIds?.has(task.sourceInstance.id) ||
        event.touches.length !== 1
      ) {
        projectTaskTouchStartRef.current = null;
        return;
      }

      const touch = event.touches[0];
      projectTaskTouchStartRef.current = {
        taskId: task.id,
        x: touch.clientX,
        y: touch.clientY,
      };
    },
    [completingInstanceIds]
  );
  const handleProjectTaskTouchEnd = useCallback(
    (task: MatrixProjectTask, event: TouchEvent<HTMLDivElement>) => {
      event.stopPropagation();
      const start = projectTaskTouchStartRef.current;
      projectTaskTouchStartRef.current = null;
      if (!start || start.taskId !== task.id) return;
      if (event.changedTouches.length !== 1) return;

      const touch = event.changedTouches[0];
      const deltaX = Math.abs(touch.clientX - start.x);
      const deltaY = Math.abs(touch.clientY - start.y);
      if (deltaX > 12 || deltaY > 12) return;

      const now = Date.now();
      const lastTap = projectTaskLastTapRef.current;
      if (
        lastTap?.taskId === task.id &&
        now - lastTap.time <= SCHEDULED_EVENT_DOUBLE_TAP_MS
      ) {
        projectTaskLastTapRef.current = null;
        if (event.cancelable) {
          event.preventDefault();
        }
        completeProjectTask(
          task,
          getMatrixXpSourceFromInteraction(event, {
            clientX: touch.clientX,
            clientY: touch.clientY,
          })
        );
        return;
      }

      projectTaskLastTapRef.current = {
        taskId: task.id,
        time: now,
      };
    },
    [completeProjectTask]
  );

  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="project-inline-details"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          <div
            className={cn(
              "flex flex-col",
              density === "todo"
                ? todoRowDensity === "compact"
                  ? "gap-0.5 pt-0.5 pl-5"
                  : "gap-0.5 pt-1 pl-6"
                : density === "row"
                  ? "mt-1 gap-1 rounded-xl border border-white/[0.08] bg-black/20 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
                  : "mt-1.5 gap-1.5 rounded-2xl border border-white/[0.08] bg-black/20 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
            )}
          >
            {density === "todo"
              ? tasks.map((task) => {
                  const disabled =
                    task.sourceInstance.source_type !== "TASK" ||
                    Boolean(completingInstanceIds?.has(task.sourceInstance.id));
                  return (
                    <MatrixTodoRow
                      key={task.id}
                      title={task.name}
                      glyph={task.skillIcon || glyph}
                      completed={task.completed}
                      disabled={disabled}
                      density={todoRowDensity}
                      meta={task.completed ? "Complete" : "Task"}
                      onToggle={(source) => completeProjectTask(task, source)}
                    />
                  );
                })
              : tasks.map((task) => {
                  const disabled =
                    task.sourceInstance.source_type !== "TASK" ||
                    Boolean(completingInstanceIds?.has(task.sourceInstance.id));
                  return (
                    <div
                      key={task.id}
                      role="button"
                      tabIndex={disabled ? undefined : 0}
                      aria-disabled={disabled || undefined}
                      data-matrix-project-details-action="true"
                      data-creator-xp-source="matrix-card"
                      data-creator-xp-kind="task"
                      data-creator-xp-source-id={task.sourceInstance.id}
                      data-matrix-entity-id={task.id}
                      onClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onPointerUp={(event) => event.stopPropagation()}
                      onPointerCancel={(event) => event.stopPropagation()}
                      onTouchStart={(event) =>
                        handleProjectTaskTouchStart(task, event)
                      }
                      onTouchEnd={(event) =>
                        handleProjectTaskTouchEnd(task, event)
                      }
                      onDoubleClick={(event) =>
                        handleProjectTaskDoubleClick(task, event)
                      }
                      onKeyDown={(event) =>
                        handleProjectTaskKeyDown(task, event)
                      }
                      className={cn(
                        "min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
                        disabled ? "opacity-70" : "cursor-pointer"
                      )}
                    >
                      <MatrixHabitCard
                        glyph={task.skillIcon || glyph}
                        title={task.name}
                        pill={task.completed ? "COMPLETE" : "TASK"}
                        habitType="TASK"
                        overdue={false}
                        completed={task.completed}
                        density={density}
                      />
                    </div>
                  );
                })}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function MatrixProjectCard({
  goal,
  glyph,
  completed = false,
  density = "small",
  open = false,
  onOpenChange,
  tasks = [],
  completingInstanceIds,
  todoRowDensity = "default",
  onCompleteTask,
  onToggleProject,
}: {
  goal: Goal;
  glyph: string;
  completed?: boolean;
  density?: MatrixCardDensity;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  tasks?: MatrixProjectTask[];
  completingInstanceIds?: ReadonlySet<string>;
  todoRowDensity?: MatrixTodoRowDensity;
  onCompleteTask?: (
    task: MatrixProjectTask,
    source?: MatrixXpSourceCapture | null
  ) => void;
  onToggleProject?: (source?: MatrixXpSourceCapture | null) => void;
}) {
  const progress = completed
    ? 100
    : Math.max(0, Math.min(100, Math.round(Number(goal.progress ?? 0))));
  const displayGlyph =
    glyph ||
    goal.emoji ||
    goal.monumentEmoji ||
    goal.title.slice(0, 2).toUpperCase();
  const hasProjectDetails = tasks.length > 0;
  const toggleProjectDetails = useCallback(() => {
    if (!hasProjectDetails) return;
    onOpenChange?.(!open);
  }, [hasProjectDetails, onOpenChange, open]);
  const handleProjectKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggleProjectDetails();
    },
    [toggleProjectDetails]
  );
  const projectDetails = hasProjectDetails ? (
    <MatrixProjectTaskDetails
      tasks={tasks}
      density={density}
      todoRowDensity={todoRowDensity}
      open={open}
      glyph={displayGlyph}
      completingInstanceIds={completingInstanceIds}
      onCompleteTask={onCompleteTask}
    />
  ) : null;

  if (density === "row") {
    return (
      <div className="min-w-0">
        <MatrixEventRowCard
          glyph={displayGlyph}
          title={goal.title}
          completed={completed}
          status={completed ? "Completed" : null}
          open={open}
          onOpenChange={hasProjectDetails ? onOpenChange : undefined}
          className={MATRIX_ROW_PROJECT_CARD_CLASS}
          meta={
            <>
              <span
                className={cn(
                  "rounded-full border px-2 py-[3px] text-[8px] font-semibold uppercase leading-none tracking-[0.08em]",
                  completed
                    ? "border-emerald-200/25 bg-emerald-400/15 text-emerald-50"
                    : "border-white/10 bg-white/[0.06] text-white/65"
                )}
              >
                {completed ? "Complete" : "Project"}
              </span>
              <span className="flex min-w-[5.5rem] max-w-[8rem] flex-1 items-center gap-1.5">
                <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full border border-white/[0.06] bg-black/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_-1px_0_rgba(0,0,0,0.45)]">
                  <span
                    className="block h-full rounded-full bg-emerald-400/55 shadow-[inset_0_1px_0_rgba(209,250,229,0.18),inset_0_-1px_0_rgba(0,0,0,0.24)] transition-[width] duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </span>
                <span className="shrink-0 text-[8px] tracking-normal text-white/45">
                  {progress}%
                </span>
              </span>
            </>
          }
        >
          {projectDetails}
        </MatrixEventRowCard>
      </div>
    );
  }

  if (density === "todo") {
    return (
      <div
        data-matrix-project-expanded={open ? "true" : undefined}
        className={cn(
          "matrix-event-card-shell group/project-card relative min-w-0",
          hasProjectDetails
            ? todoRowDensity === "compact"
              ? "pr-7"
              : "pr-8"
            : null
        )}
      >
        <MatrixTodoRow
          title={goal.title}
          glyph={displayGlyph}
          completed={completed}
          density={todoRowDensity}
          meta={completed ? "Complete" : "Project"}
          onToggle={(source) => {
            const schedulableTasks = tasks.filter(
              (task) => task.sourceInstance.source_type === "TASK"
            );
            const targetTask = completed
              ? [...schedulableTasks].reverse().find((task) => task.completed)
              : schedulableTasks.find((task) => !task.completed);
            if (!targetTask) {
              onToggleProject?.(source);
              return;
            }
            onCompleteTask?.(targetTask, source);
          }}
          onOpen={hasProjectDetails ? toggleProjectDetails : undefined}
        />
        {hasProjectDetails ? (
          <button
            type="button"
            aria-label={open ? "Hide project tasks" : "Show project tasks"}
            aria-expanded={open}
            data-matrix-project-details-action="true"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toggleProjectDetails();
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            onDoubleClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            className={cn(
              "absolute z-20 flex shrink-0 items-center justify-center rounded-full text-white/46 transition hover:bg-white/[0.055] hover:text-white/78 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30",
              todoRowDensity === "compact"
                ? "right-0.5 top-0.5 h-7 w-7"
                : "right-1 top-1 h-8 w-8"
            )}
          >
            {open ? (
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
            )}
          </button>
        ) : null}
        {projectDetails}
      </div>
    );
  }

  if (density === "large") {
    return (
      <div
        role={hasProjectDetails ? "button" : undefined}
        tabIndex={hasProjectDetails ? 0 : undefined}
        aria-expanded={hasProjectDetails ? open : undefined}
        onClick={hasProjectDetails ? toggleProjectDetails : undefined}
        onKeyDown={hasProjectDetails ? handleProjectKeyDown : undefined}
        className={cn(
          "goal-card group relative flex aspect-[5/6] w-full transform-gpu flex-col rounded-2xl p-3 text-white transition duration-200 select-none sm:p-4",
          open && hasProjectDetails ? "h-auto aspect-auto min-h-[96px]" : "min-h-[96px]",
          hasProjectDetails ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25" : null,
          completed
            ? "emerald-completed-compact shimmer-border-complete scale-[0.98] origin-center"
            : MATRIX_ROW_PROJECT_CARD_CLASS
        )}
        style={completed ? getMatrixCompleteShimmerStyle() : undefined}
      >
        <div className="relative z-[2] flex h-full min-w-0 flex-1 flex-col items-stretch">
          <div className="flex flex-1 flex-col items-center gap-1 min-w-0 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.055] text-base font-semibold text-white/82 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_6px_12px_rgba(0,0,0,0.35)]">
              {displayGlyph}
            </div>
            <h3
              className="max-w-full px-1 text-center text-[8px] leading-snug font-semibold line-clamp-2 break-words min-h-[2.4em] text-white/92"
              title={goal.title}
              style={{ hyphens: "auto" }}
            >
              {goal.title}
            </h3>
            <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full border border-zinc-700/65 bg-[linear-gradient(180deg,#17191b,#090a0b)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-1px_0_rgba(0,0,0,0.45)]">
              <div
                className="progress-bar-glint relative h-full rounded-full border border-emerald-100/25 bg-gradient-to-r from-emerald-300/65 via-emerald-100/85 to-emerald-300/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),inset_0_-1px_0_rgba(0,0,0,0.22),0_0_10px_rgba(52,211,153,0.34)] transition-[width] duration-200"
                style={{ width: `${progress}%` }}
              >
                <span className="progress-bar-glint-sweep" aria-hidden="true" />
                <div className="pointer-events-none absolute inset-x-1 top-[1px] z-[4] h-px rounded-full bg-emerald-50/45" />
              </div>
            </div>
          </div>
          {projectDetails}
        </div>
      </div>
    );
  }

  return (
    <div
      role={hasProjectDetails ? "button" : undefined}
      tabIndex={hasProjectDetails ? 0 : undefined}
      aria-expanded={hasProjectDetails ? open : undefined}
      onClick={hasProjectDetails ? toggleProjectDetails : undefined}
      onKeyDown={hasProjectDetails ? handleProjectKeyDown : undefined}
      className={cn(
        "min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        hasProjectDetails ? "cursor-pointer" : null
      )}
      data-matrix-project-expanded={open ? "true" : undefined}
    >
      <MatrixSmallEventCard
        glyph={displayGlyph}
        title={goal.title}
        completed={completed}
        expanded={open}
        className={completed ? ["emerald-completed-compact", "shimmer-border-complete"].join(" ") : null}
        meta={
          <div className={cn(
            "w-full overflow-hidden rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-1px_0_rgba(0,0,0,0.45)]",
            "h-2 border border-[#252a2a] bg-[linear-gradient(180deg,#17191b,#090a0b)]"
          )}>
            <div
              className={cn(
                "relative h-full rounded-full transition-[width] duration-200",
                "bg-[linear-gradient(90deg,#0b7a5c,#059669,#0b8060)] shadow-[0_0_9px_rgba(16,185,129,0.26),inset_0_1px_0_rgba(209,250,229,0.28),inset_0_-1px_0_rgba(0,0,0,0.24)]"
              )}
              style={{ width: `${progress}%` }}
            >
              <div className="pointer-events-none absolute inset-x-1 top-[1px] z-[4] h-px rounded-full bg-emerald-50/30" />
            </div>
          </div>
        }
      >
        {projectDetails}
      </MatrixSmallEventCard>
    </div>
  );
}

function MatrixMealNutritionActionButton({
  event,
  completed,
  onOpen,
  density = "default",
}: {
  event: MatrixEvent;
  completed: boolean;
  onOpen(event: MatrixEvent): void;
  density?: MatrixTodoRowDensity;
}) {
  const stopActionPropagation = useCallback(
    (
      interactionEvent:
        | PointerEvent<HTMLButtonElement>
        | TouchEvent<HTMLButtonElement>
        | MouseEvent<HTMLButtonElement>
    ) => {
      interactionEvent.stopPropagation();
    },
    []
  );
  const activateMealNutrition = useCallback(
    (
      interactionEvent:
        | TouchEvent<HTMLButtonElement>
        | MouseEvent<HTMLButtonElement>
    ) => {
      if (interactionEvent.cancelable) {
        interactionEvent.preventDefault();
      }
      interactionEvent.stopPropagation();
      if (!completed) {
        onOpen(event);
      }
    },
    [completed, event, onOpen]
  );
  const stopActionActivation = useCallback(
    (interactionEvent: MouseEvent<HTMLButtonElement>) => {
      if (interactionEvent.cancelable) {
        interactionEvent.preventDefault();
      }
      interactionEvent.stopPropagation();
    },
    []
  );

  return (
    <button
      type="button"
      aria-label="Log meal"
      title="Log meal"
      data-matrix-meal-nutrition-action="true"
      aria-disabled={completed}
      onPointerDown={stopActionPropagation}
      onPointerUp={stopActionPropagation}
      onPointerCancel={stopActionPropagation}
      onTouchStart={stopActionPropagation}
      onTouchEnd={activateMealNutrition}
      onDoubleClick={stopActionActivation}
      onClick={activateMealNutrition}
      className={cn(
        "relative z-20 grid shrink-0 touch-manipulation place-items-center rounded-full text-white/66 transition hover:bg-white/[0.06] hover:text-white/86 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 active:scale-95",
        density === "compact" ? "h-8 w-8" : "h-9 w-9",
        completed ? "cursor-default opacity-45 hover:bg-transparent" : null
      )}
    >
      <IconifyIcon
        icon="game-icons:stomach"
        className={cn(density === "compact" ? "h-3.5 w-3.5" : "h-4 w-4")}
        aria-hidden="true"
      />
    </button>
  );
}

function MatrixFitnessWorkoutActionButton({
  event,
  onOpen,
  density = "default",
}: {
  event: MatrixEvent;
  onOpen(event: MatrixEvent): void;
  density?: MatrixTodoRowDensity;
}) {
  const stopActionPropagation = useCallback(
    (
      interactionEvent:
        | PointerEvent<HTMLButtonElement>
        | TouchEvent<HTMLButtonElement>
        | MouseEvent<HTMLButtonElement>
    ) => {
      interactionEvent.stopPropagation();
    },
    [],
  );
  const activateFitnessWorkout = useCallback(
    (
      interactionEvent:
        | TouchEvent<HTMLButtonElement>
        | MouseEvent<HTMLButtonElement>
    ) => {
      if (interactionEvent.cancelable) {
        interactionEvent.preventDefault();
      }
      interactionEvent.stopPropagation();
      onOpen(event);
    },
    [event, onOpen],
  );
  const stopActionActivation = useCallback(
    (interactionEvent: MouseEvent<HTMLButtonElement>) => {
      if (interactionEvent.cancelable) {
        interactionEvent.preventDefault();
      }
      interactionEvent.stopPropagation();
    },
    [],
  );

  return (
    <button
      type="button"
      aria-label="Open workout"
      title="Open workout"
      data-matrix-fitness-workout-action="true"
      onPointerDown={stopActionPropagation}
      onPointerUp={stopActionPropagation}
      onPointerCancel={stopActionPropagation}
      onTouchStart={stopActionPropagation}
      onTouchEnd={activateFitnessWorkout}
      onDoubleClick={stopActionActivation}
      onClick={activateFitnessWorkout}
      className={cn(
        "relative z-20 grid shrink-0 touch-manipulation place-items-center rounded-full text-white/68 transition hover:bg-white/[0.06] hover:text-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 active:scale-95",
        density === "compact" ? "h-8 w-8" : "h-9 w-9"
      )}
    >
      <Dumbbell
        className={cn(density === "compact" ? "h-3.5 w-3.5" : "h-4 w-4")}
        aria-hidden="true"
      />
    </button>
  );
}

function MatrixDueFitnessWorkoutActionButton({
  habit,
  onOpen,
  density = "default",
  placement = "overlay",
}: {
  habit: MatrixHabit;
  onOpen(habit: MatrixHabit): void;
  density?: MatrixTodoRowDensity;
  placement?: "overlay" | "inline";
}) {
  const stopActionPropagation = useCallback(
    (
      interactionEvent:
        | PointerEvent<HTMLButtonElement>
        | TouchEvent<HTMLButtonElement>
        | MouseEvent<HTMLButtonElement>
    ) => {
      interactionEvent.stopPropagation();
    },
    [],
  );
  const activateFitnessWorkout = useCallback(
    (
      interactionEvent:
        | TouchEvent<HTMLButtonElement>
        | MouseEvent<HTMLButtonElement>
    ) => {
      if (interactionEvent.cancelable) {
        interactionEvent.preventDefault();
      }
      interactionEvent.stopPropagation();
      onOpen(habit);
    },
    [habit, onOpen],
  );
  const stopActionActivation = useCallback(
    (interactionEvent: MouseEvent<HTMLButtonElement>) => {
      if (interactionEvent.cancelable) {
        interactionEvent.preventDefault();
      }
      interactionEvent.stopPropagation();
    },
    [],
  );

  return (
    <button
      type="button"
      aria-label="Open workout"
      title="Open workout"
      data-matrix-fitness-workout-action="true"
      data-matrix-due-fitness-workout-action="true"
      onPointerDown={stopActionPropagation}
      onPointerUp={stopActionPropagation}
      onPointerCancel={stopActionPropagation}
      onTouchStart={stopActionPropagation}
      onTouchEnd={activateFitnessWorkout}
      onDoubleClick={stopActionActivation}
      onClick={activateFitnessWorkout}
      className={cn(
        "z-20 grid shrink-0 touch-manipulation place-items-center rounded-full text-white/68 transition hover:bg-white/[0.06] hover:text-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 active:scale-95",
        placement === "overlay" ? "absolute top-1/2 -translate-y-1/2" : "relative",
        density === "compact"
          ? placement === "overlay"
            ? "right-1 h-7 w-7"
            : "h-8 w-8"
          : placement === "overlay"
            ? "right-1.5 h-8 w-8"
            : "h-9 w-9"
      )}
    >
      <Dumbbell
        className={cn(density === "compact" ? "h-3.5 w-3.5" : "h-4 w-4")}
        aria-hidden="true"
      />
    </button>
  );
}

function MatrixScheduledEventRowCard({
  event,
  completed,
  status,
  open = false,
  onOpenChange,
  onOpenMealNutritionLog,
  onOpenFitnessWorkout,
}: {
  event: MatrixEvent;
  completed: boolean;
  status?: string | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenMealNutritionLog?: (event: MatrixEvent) => void;
  onOpenFitnessWorkout?: (event: MatrixEvent) => void;
}) {
  const sourceType = event.goal ? "PROJECT" : "HABIT";
  const displayStatus = completed ? "Completed" : status ?? "Scheduled";
  const project = event.goal?.projects?.[0] ?? null;
  const durationMinutes =
    typeof event.instance.duration_min === "number" &&
    Number.isFinite(event.instance.duration_min) &&
    event.instance.duration_min > 0
      ? event.instance.duration_min
      : sourceType === "PROJECT"
        ? project?.durationMinutes
        : event.habit?.duration_minutes;
  const prioritySignal =
    sourceType === "PROJECT"
      ? getMatrixPriorityIconSignal(
          event.goal?.priorityCode ?? project?.priorityCode
        )
      : null;
  const energyLevel =
    sourceType === "PROJECT"
      ? normalizeFlameLevel(
          event.goal?.energyCode ?? project?.energyCode ?? event.instance.energy_resolved
        )
      : normalizeFlameLevel(event.habit?.energy ?? event.instance.energy_resolved);
  const dueDate = sourceType === "PROJECT" ? event.goal?.dueDate : null;
  const progress =
    sourceType === "PROJECT" && typeof event.goal?.progress === "number"
      ? Math.max(0, Math.min(100, Math.round(event.goal.progress)))
      : null;
  const metaItems = [
    displayStatus,
    typeof durationMinutes === "number" &&
    Number.isFinite(durationMinutes) &&
    durationMinutes > 0
      ? formatMatrixDurationLabel(durationMinutes)
      : null,
    dueDate ? `Due ${dueDate}` : null,
    progress !== null ? `${progress}%` : null,
  ].filter(
    (item): item is string =>
      typeof item === "string" && item.trim().length > 0
  );

  return (
    <div
      role={onOpenChange ? "button" : undefined}
      tabIndex={onOpenChange ? 0 : undefined}
      aria-expanded={onOpenChange ? open : undefined}
      onClick={onOpenChange ? () => onOpenChange(!open) : undefined}
      onKeyDown={
        onOpenChange
          ? (keyboardEvent: KeyboardEvent<HTMLDivElement>) => {
              if (keyboardEvent.key !== "Enter" && keyboardEvent.key !== " ") {
                return;
              }
              keyboardEvent.preventDefault();
              onOpenChange(!open);
            }
          : undefined
      }
      className={cn(
        "relative flex min-h-[56px] select-none rounded-lg border px-3 py-1.5 text-left transition-[filter,transform,border-color,box-shadow] duration-200 [-webkit-touch-callout:none] [-webkit-user-select:none] [user-select:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/40",
        completed
          ? MATRIX_ROW_NEXUS_COMPLETED_CARD_CLASS
          : sourceType === "PROJECT"
            ? MATRIX_ROW_PROJECT_CARD_CLASS
            : getHabitRowTypeClass(event.habit?.habit_type),
        onOpenChange ? "cursor-pointer" : null,
        open && !completed ? "ring-1 ring-white/[0.08]" : null
      )}
      style={completed ? getMatrixCompleteShimmerStyle() : undefined}
    >
      {completed ? (
        <span
          className="focus-pomo-start-glint pointer-events-none absolute inset-0 rounded-[inherit]"
          aria-hidden="true"
        />
      ) : null}
      <div className="relative z-[2] flex w-full min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <span
            className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.08] p-0.5 text-center text-[15px] leading-none text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            aria-hidden="true"
          >
            <span className="flex size-6 max-w-full items-center justify-center truncate">
              {event.glyph}
            </span>
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="block min-w-0 flex-1 line-clamp-2 break-words text-[13px] font-semibold leading-snug tracking-wide text-white">
              {event.title}
            </span>
            {event.subtitle ? (
              <span className="block min-w-0 truncate text-[10px] font-semibold leading-tight text-white/58">
                {event.subtitle}
              </span>
            ) : null}
            <div className="flex min-w-0 items-center overflow-hidden whitespace-nowrap text-[7px] font-semibold uppercase leading-none tracking-[0.14em] text-white/60 md:text-[8px]">
              {metaItems.map((item, index) => (
                <span
                  key={`${item}-${index}`}
                  className={cn(
                    "min-w-0 truncate",
                    index > 0 ? "ml-1.5" : null
                  )}
                >
                  {index > 0 ? (
                    <span className="mr-1.5 text-white/28">/</span>
                  ) : null}
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1 overflow-visible">
          {prioritySignal ? (
            <span
              className={cn(
                "inline-flex size-4 items-center justify-center rounded border",
                prioritySignal.className
              )}
              title={`Priority ${prioritySignal.label}`}
              aria-label={`Priority ${prioritySignal.label}`}
            >
              <prioritySignal.Icon
                className={prioritySignal.iconClassName}
                aria-hidden="true"
              />
            </span>
          ) : null}
          {isMatrixMealEvent(event) && onOpenMealNutritionLog ? (
            <MatrixMealNutritionActionButton
              event={event}
              completed={completed}
              onOpen={onOpenMealNutritionLog}
            />
          ) : isMatrixFitnessPlanEvent(event) && onOpenFitnessWorkout ? (
            <MatrixFitnessWorkoutActionButton
              event={event}
              onOpen={onOpenFitnessWorkout}
            />
          ) : energyLevel !== "NO" ? (
            <span className="grid h-7 w-7 shrink-0 place-items-center overflow-visible">
              <FlameEmber
                level={energyLevel}
                size="sm"
                className="shrink-0 overflow-visible drop-shadow-[0_0_7px_rgba(0,0,0,0.5)]"
              />
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ScheduledEventCard({
  event,
  open,
  onOpenChange,
  onComplete,
  onOpenMealNutritionLog,
  onOpenFitnessWorkout,
  density,
  todoRowDensity = "default",
  presentationMode = "default",
  completingInstanceIds,
}: {
  event: MatrixEvent;
  open: boolean;
  onOpenChange(open: boolean): void;
  onComplete(
    instanceId: string,
    nextStatus: ScheduleInstance["status"],
    options?: MatrixScheduledCompletionOptions
  ): boolean | void | Promise<boolean | void>;
  onOpenMealNutritionLog(event: MatrixEvent): void;
  onOpenFitnessWorkout(event: MatrixEvent): void;
  density: MatrixCardDensity;
  todoRowDensity?: MatrixTodoRowDensity;
  presentationMode?: MatrixPresentationMode;
  completingInstanceIds: ReadonlySet<string>;
}) {
  const fabCreation = useFabCreation();
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<{ instanceId: string; time: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{
    x: number;
    y: number;
    pointerId: number;
  } | null>(null);
  const suppressTapUntilRef = useRef(0);
  const isCompleted = isMatrixEventCompleted(event);
  const cleanStatus =
    event.routine
      ? isCompleted
        ? "Completed"
        : null
      : event.instance.status === "completed"
      ? "Completed"
      : event.instance.status && event.instance.status !== "scheduled"
        ? event.instance.status.replaceAll("_", " ")
        : null;

  const matrixXpKind: MatrixXpCompletionKind =
    event.instance.source_type === "TASK"
      ? "task"
      : event.goal
        ? "project"
        : event.habit || event.routine
          ? "habit"
        : "event";

  const completeEvent = useCallback((source?: MatrixXpSourceCapture | null) => {
    if (event.routine) {
      const targetHabit = event.routine.habits.find(
        (habit) => !habit.completed
      );
      const instanceId = targetHabit?.sourceInstance?.id;
      if (!instanceId) {
        void hapticWarningPattern();
        return;
      }
      if (completingInstanceIds.has(instanceId)) {
        void hapticWarningPattern();
        return;
      }

      onComplete(instanceId, "completed", {
        hapticOnComplete: true,
        xpSourceRect: source?.rect ?? null,
        xpSourceOrigin: source?.origin,
      });
      return;
    }

    if (event.projectTasks.length > 0) {
      const targetTask = isCompleted
        ? [...event.projectTasks].reverse().find((task) => task.completed)
        : event.projectTasks.find((task) => !task.completed);
      const instanceId = targetTask?.sourceInstance.id;
      if (!instanceId) {
        void hapticWarningPattern();
        return;
      }
      if (completingInstanceIds.has(instanceId)) {
        void hapticWarningPattern();
        return;
      }

      onComplete(instanceId, isCompleted ? "scheduled" : "completed", {
        hapticOnComplete: true,
        xpSourceRect: source?.rect ?? null,
        xpSourceOrigin: source?.origin,
      });
      return;
    }

    if (completingInstanceIds.has(event.instance.id)) {
      void hapticWarningPattern();
      return;
    }

    onComplete(event.instance.id, isCompleted ? "scheduled" : "completed", {
      xpSourceRect: source?.rect ?? null,
      xpSourceOrigin: source?.origin,
    });
  }, [
    completingInstanceIds,
    event.instance.id,
    event.projectTasks,
    event.routine,
    isCompleted,
    onComplete,
  ]);

  const cancelLongPress = useCallback(
    (event?: PointerEvent<HTMLDivElement>) => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      if (event) {
        try {
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture?.(event.pointerId);
          }
        } catch {
          // Pointer capture may already be released.
        }
      }

      longPressStartRef.current = null;
    },
    []
  );

  const handleLongPressEdit = useCallback(
    (element: HTMLElement) => {
      if (!fabCreation) return;
      if (event.routine) return;

      if (event.instance.source_type === "PROJECT") {
        const projectId = event.instance.source_id;
        if (!projectId) return;

        fabCreation.requestEntityEdit({
          entityType: "PROJECT",
          entityId: projectId,
          instanceId: event.instance.id,
          title: event.title,
          status: event.instance.status ?? null,
          originRect: getMatrixFabOriginRect(element),
        });
        return;
      }

      if (event.instance.source_type === "HABIT") {
        const habitId = event.habit?.id ?? event.instance.source_id;
        if (!habitId) return;

        fabCreation.requestEntityEdit({
          entityType: "HABIT",
          entityId: habitId,
          instanceId: event.instance.id,
          title: event.title,
          originRect: getMatrixFabOriginRect(element),
        });
      }
    },
    [
      event.habit?.id,
      event.instance.id,
      event.instance.status,
      event.instance.source_id,
      event.instance.source_type,
      event.routine,
      event.title,
      fabCreation,
    ]
  );

  const handleCardPointerDown = useCallback(
    (pointerEvent: PointerEvent<HTMLDivElement>) => {
      if (pointerEvent.pointerType === "mouse" && pointerEvent.button !== 0) return;
      if (
        pointerEvent.target instanceof Element &&
        pointerEvent.target.closest(MATRIX_CARD_INTERACTIVE_ACTION_SELECTOR)
      ) {
        return;
      }
      if (!fabCreation || event.routine) return;

      const element = pointerEvent.currentTarget;
      const pointerId = pointerEvent.pointerId;

      cancelLongPress();
      longPressStartRef.current = {
        x: pointerEvent.clientX,
        y: pointerEvent.clientY,
        pointerId,
      };

      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        suppressTapUntilRef.current = Date.now() + MATRIX_CARD_LONG_PRESS_SUPPRESS_MS;
        longPressStartRef.current = null;

        try {
          if (element.hasPointerCapture?.(pointerId)) {
            element.releasePointerCapture?.(pointerId);
          }
        } catch {
          // Pointer capture may already be released.
        }

        handleLongPressEdit(element);
      }, MATRIX_CARD_LONG_PRESS_MS);
    },
    [cancelLongPress, event.routine, fabCreation, handleLongPressEdit]
  );

  const handleCardPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const start = longPressStartRef.current;
      if (!start || start.pointerId !== event.pointerId) return;

      const deltaX = Math.abs(event.clientX - start.x);
      const deltaY = Math.abs(event.clientY - start.y);

      if (
        deltaX > MATRIX_CARD_LONG_PRESS_MOVE_TOLERANCE ||
        deltaY > MATRIX_CARD_LONG_PRESS_MOVE_TOLERANCE
      ) {
        cancelLongPress(event);
      }
    },
    [cancelLongPress]
  );

  const handleClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressTapUntilRef.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);

  const handleDoubleClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressTapUntilRef.current) return;
    completeEvent(
      getMatrixXpSourceFromInteraction(event, {
        clientX: event.clientX,
        clientY: event.clientY,
      })
    );
  }, [completeEvent]);

  const handleTouchStart = useCallback((event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);

  const handleTouchEnd = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (Date.now() < suppressTapUntilRef.current) {
        event.stopPropagation();
        return;
      }

      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || event.changedTouches.length !== 1) return;

      const touch = event.changedTouches[0];
      const deltaX = Math.abs(touch.clientX - start.x);
      const deltaY = Math.abs(touch.clientY - start.y);
      if (deltaX > 12 || deltaY > 12) return;

      const now = Date.now();
      const lastTap = lastTapRef.current;
      if (
        lastTap &&
        lastTap.instanceId === event.currentTarget.dataset.instanceId &&
        now - lastTap.time <= SCHEDULED_EVENT_DOUBLE_TAP_MS
      ) {
        lastTapRef.current = null;
        if (event.cancelable) {
          event.preventDefault();
        }
        event.stopPropagation();
        completeEvent(
          getMatrixXpSourceFromInteraction(event, {
            clientX: touch.clientX,
            clientY: touch.clientY,
          })
        );
        return;
      }

      lastTapRef.current = {
        instanceId: event.currentTarget.dataset.instanceId ?? "",
        time: now,
      };
    },
    [completeEvent]
  );

  const scheduledGoal = useMemo<Goal | null>(() => {
    if (!event.goal) return null;
    if (!isCompleted) return event.goal;
    return {
      ...event.goal,
      progress: 100,
      status: "COMPLETED",
      active: false,
    };
  }, [event.goal, isCompleted]);
  const completeProjectTask = useCallback(
    (task: MatrixProjectTask, source?: MatrixXpSourceCapture | null) => {
      const instanceId = task.sourceInstance.id;
      if (task.sourceInstance.source_type !== "TASK") {
        void hapticWarningPattern();
        return;
      }
      if (completingInstanceIds.has(instanceId)) {
        void hapticWarningPattern();
        return;
      }

      void onComplete(
        instanceId,
        task.completed ? "scheduled" : "completed",
        {
          hapticOnComplete: true,
          xpSourceRect: source?.rect ?? null,
          xpSourceOrigin: source?.origin,
        }
      );
    },
    [completingInstanceIds, onComplete]
  );
  const scheduledHabitPill = cleanStatus ?? "SCHEDULED";
  const usesCheckboxOnlyTrailingAction =
    density === "todo" && presentationMode === "checkbox-only";
  const rendersInlineMealNutritionAction =
    density === "row" && (scheduledGoal || event.habit);
  const rendersInlineFitnessWorkoutAction = density === "row" && event.habit;
  const mealNutritionAction =
    isMatrixMealEvent(event) &&
    !rendersInlineMealNutritionAction &&
    !usesCheckboxOnlyTrailingAction ? (
      <div
        className={cn(
          "absolute inset-y-0 z-20 flex items-center justify-center",
          density === "todo" && todoRowDensity === "compact"
            ? "right-0.5"
            : "right-1.5"
        )}
      >
        <MatrixMealNutritionActionButton
          event={event}
          completed={isCompleted}
          onOpen={onOpenMealNutritionLog}
          density={density === "todo" ? todoRowDensity : "default"}
        />
      </div>
    ) : null;
  const fitnessWorkoutAction =
    isMatrixFitnessPlanEvent(event) &&
    !rendersInlineFitnessWorkoutAction &&
    !usesCheckboxOnlyTrailingAction ? (
      <div
        className={cn(
          "absolute inset-y-0 z-20 flex items-center justify-center",
          density === "todo" && todoRowDensity === "compact"
            ? "right-0.5"
            : "right-1.5"
        )}
      >
        <MatrixFitnessWorkoutActionButton
          event={event}
          onOpen={onOpenFitnessWorkout}
          density={density === "todo" ? todoRowDensity : "default"}
        />
      </div>
    ) : null;
  const todoTrailingAction =
    usesCheckboxOnlyTrailingAction && isMatrixMealEvent(event) ? (
      <MatrixMealNutritionActionButton
        event={event}
        completed={isCompleted}
        onOpen={onOpenMealNutritionLog}
        density={todoRowDensity}
      />
    ) : usesCheckboxOnlyTrailingAction && isMatrixFitnessPlanEvent(event) ? (
      <MatrixFitnessWorkoutActionButton
        event={event}
        onOpen={onOpenFitnessWorkout}
        density={todoRowDensity}
      />
    ) : null;
  const shouldSuppressTodoMeta =
    usesCheckboxOnlyTrailingAction && Boolean(todoTrailingAction);

  const card = density === "todo" && event.routine ? (
    <MatrixRoutineCard
      routine={event.routine}
      density={density}
      todoRowDensity={todoRowDensity}
      presentationMode={presentationMode}
      onCompleteHabit={(habitId, completed, source) => {
        const routineHabit = event.routine?.habits.find(
          (habit) => habit.id === habitId
        );
        const instanceId = routineHabit?.sourceInstance?.id;
        if (!instanceId) {
          void hapticWarningPattern();
          return false;
        }
        if (completingInstanceIds.has(instanceId)) {
          void hapticWarningPattern();
          return false;
        }
        return onComplete(instanceId, completed ? "scheduled" : "completed", {
          xpSourceRect: source?.rect ?? null,
          xpSourceOrigin: source?.origin,
        });
      }}
    />
  ) : density === "todo" && scheduledGoal ? (
    <MatrixProjectCard
      goal={scheduledGoal}
      glyph={event.glyph}
      completed={isCompleted}
      density={density}
      open={open}
      onOpenChange={onOpenChange}
      tasks={event.projectTasks}
      completingInstanceIds={completingInstanceIds}
      todoRowDensity={todoRowDensity}
      onCompleteTask={completeProjectTask}
      onToggleProject={completeEvent}
    />
  ) : density === "todo" ? (
    <MatrixTodoRow
      title={event.title}
      glyph={event.glyph}
      completed={isCompleted}
      disabled={completingInstanceIds.has(event.instance.id)}
      density={todoRowDensity}
      meta={
        shouldSuppressTodoMeta
          ? null
          : isCompleted
            ? "Complete"
            : event.routine
              ? `${event.routine.dueHabitCount} ${event.routine.dueHabitCount === 1 ? "habit" : "habits"}`
              : event.instance.source_type === "PROJECT"
                ? "Project"
                : event.instance.source_type === "TASK"
                  ? "Task"
                : event.instance.source_type === "EVENT"
                  ? "Event"
                  : scheduledHabitPill
      }
      trailingAction={todoTrailingAction}
      onToggle={(source) => completeEvent(source)}
    />
  ) : event.routine ? (
    <MatrixRoutineCard
      routine={event.routine}
      density={density}
      todoRowDensity={todoRowDensity}
      presentationMode={presentationMode}
      onCompleteHabit={(habitId, completed, source) => {
        const routineHabit = event.routine?.habits.find(
          (habit) => habit.id === habitId
        );
        const instanceId = routineHabit?.sourceInstance?.id;
        if (!instanceId) {
          void hapticWarningPattern();
          return false;
        }
        if (completingInstanceIds.has(instanceId)) {
          void hapticWarningPattern();
          return false;
        }

        return onComplete(instanceId, completed ? "scheduled" : "completed", {
          xpSourceRect: source?.rect ?? null,
          xpSourceOrigin: source?.origin,
        });
      }}
    />
  ) : density === "row" && scheduledGoal ? (
    <MatrixProjectCard
      goal={scheduledGoal}
      glyph={event.glyph}
      completed={isCompleted}
      density={density}
      open={open}
      onOpenChange={onOpenChange}
      tasks={event.projectTasks}
      completingInstanceIds={completingInstanceIds}
      onCompleteTask={completeProjectTask}
      onToggleProject={completeEvent}
    />
  ) : density === "row" && event.habit ? (
    <MatrixScheduledEventRowCard
      event={event}
      completed={isCompleted}
      status={cleanStatus}
      onOpenMealNutritionLog={onOpenMealNutritionLog}
      onOpenFitnessWorkout={onOpenFitnessWorkout}
    />
  ) : scheduledGoal ? (
    density !== "large" ? (
      <MatrixProjectCard
        goal={scheduledGoal}
        glyph={event.glyph}
        completed={isCompleted}
        density={density}
        open={open}
        onOpenChange={onOpenChange}
        tasks={event.projectTasks}
        completingInstanceIds={completingInstanceIds}
        todoRowDensity={todoRowDensity}
        onCompleteTask={completeProjectTask}
        onToggleProject={completeEvent}
      />
    ) : (
      <MatrixProjectCard
        goal={scheduledGoal}
        glyph={event.glyph}
        completed={isCompleted}
        density={density}
        open={open}
        onOpenChange={onOpenChange}
        tasks={event.projectTasks}
        completingInstanceIds={completingInstanceIds}
        todoRowDensity={todoRowDensity}
        onCompleteTask={completeProjectTask}
        onToggleProject={completeEvent}
      />
    )
  ) : event.habit ? (
    <MatrixHabitCard
      glyph={event.glyph}
      title={event.title}
      subtitle={event.subtitle ?? null}
      pill={isCompleted ? "COMPLETE" : scheduledHabitPill}
      habitType={event.habit.habit_type}
      isFitnessPlanManaged={
        isFitnessPlanScheduleMetadata(event.instance.metadata) ||
        isFitnessPlanManagedHabit(event.habit)
      }
      overdue={false}
      status={cleanStatus}
      completed={isCompleted}
      density={density}
    />
  ) : event.instance.source_type === "EVENT" ? (
    <MatrixHabitCard
      glyph={event.glyph}
      title={event.title}
      pill={isCompleted ? "COMPLETE" : (cleanStatus ?? "EVENT")}
      habitType="EVENT"
      overdue={false}
      status={cleanStatus}
      completed={isCompleted}
      density={density}
    />
  ) : event.instance.source_type === "TASK" ? (
    <MatrixHabitCard
      glyph={event.glyph}
      title={event.title}
      subtitle={event.subtitle ?? null}
      pill={isCompleted ? "COMPLETE" : (cleanStatus ?? "TASK")}
      habitType="TASK"
      overdue={false}
      status={cleanStatus}
      completed={isCompleted}
      density={density}
    />
  ) : null;

  return card ? (
    <div className="h-full min-w-0">
      <div
        data-instance-id={event.instance.id}
        data-creator-xp-source="matrix-card"
        data-creator-xp-kind={matrixXpKind}
        data-creator-xp-source-id={event.instance.id}
        data-matrix-entity-id={
          event.goal?.id ?? event.habit?.id ?? event.instance.source_id
        }
        onClickCapture={handleClickCapture}
        onDoubleClick={handleDoubleClick}
        onPointerDownCapture={handleCardPointerDown}
        onPointerMoveCapture={handleCardPointerMove}
        onPointerUpCapture={cancelLongPress}
        onPointerCancelCapture={cancelLongPress}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") {
            cancelLongPress(event);
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={cn(
          "matrix-event-card-shell relative h-full",
          isCompleted && event.goal ? "overflow-visible" : null
        )}
      >
        {card}
        {mealNutritionAction}
        {fitnessWorkoutAction}
      </div>
    </div>
  ) : null;
}

function DueHabitCard({
  habit,
  density,
  todoRowDensity = "default",
  presentationMode = "default",
  completing,
  onComplete,
  onOpenFitnessWorkout,
}: {
  habit: MatrixHabit;
  density: MatrixCardDensity;
  todoRowDensity?: MatrixTodoRowDensity;
  presentationMode?: MatrixPresentationMode;
  completing: boolean;
  onComplete(
    habitId: string,
    completedToday: boolean,
    source?: MatrixXpSourceCapture | null
  ): boolean | void | Promise<boolean | void>;
  onOpenFitnessWorkout?(habit: MatrixHabit): void;
}) {
  const fabCreation = useFabCreation();
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<{ habitId: string; time: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{
    x: number;
    y: number;
    pointerId: number;
  } | null>(null);
  const suppressTapUntilRef = useRef(0);
  const dueLabel =
    habit.dueStatus?.label ?? (habit.duration_minutes ? "DUE" : "DUE TODAY");
  const isCompletedToday = isMatrixDueHabitCompleted(habit);
  const isFitnessPlanManaged = isFitnessPlanManagedHabit(habit);
  const usesCheckboxOnlyTrailingAction =
    density === "todo" && presentationMode === "checkbox-only";
  const fitnessWorkoutAction =
    isFitnessPlanManaged && onOpenFitnessWorkout && !usesCheckboxOnlyTrailingAction ? (
      <MatrixDueFitnessWorkoutActionButton
        habit={habit}
        onOpen={onOpenFitnessWorkout}
        density={density === "todo" ? todoRowDensity : "default"}
      />
    ) : null;
  const todoTrailingAction =
    usesCheckboxOnlyTrailingAction && isFitnessPlanManaged && onOpenFitnessWorkout ? (
      <MatrixDueFitnessWorkoutActionButton
        habit={habit}
        onOpen={onOpenFitnessWorkout}
        density={todoRowDensity}
        placement="inline"
      />
    ) : null;
  const fitnessRoutineTitle =
    habit.fitnessPlanRoutineAssignment?.fitnessRoutineTitle?.trim() || null;

  const cancelLongPress = useCallback(
    (event?: PointerEvent<HTMLDivElement>) => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      if (event) {
        try {
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture?.(event.pointerId);
          }
        } catch {
          // Pointer capture may already be released.
        }
      }

      longPressStartRef.current = null;
    },
    []
  );

  const handleCardPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (
        event.target instanceof Element &&
        event.target.closest(MATRIX_CARD_INTERACTIVE_ACTION_SELECTOR)
      ) {
        return;
      }
      if (completing || !fabCreation) return;

      const element = event.currentTarget;
      const pointerId = event.pointerId;

      cancelLongPress();
      longPressStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        pointerId,
      };

      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        suppressTapUntilRef.current = Date.now() + MATRIX_CARD_LONG_PRESS_SUPPRESS_MS;
        longPressStartRef.current = null;

        try {
          if (element.hasPointerCapture?.(pointerId)) {
            element.releasePointerCapture?.(pointerId);
          }
        } catch {
          // Pointer capture may already be released.
        }

        fabCreation.requestEntityEdit({
          entityType: "HABIT",
          entityId: habit.id,
          title: habit.name,
          originRect: getMatrixFabOriginRect(element),
        });
      }, MATRIX_CARD_LONG_PRESS_MS);
    },
    [cancelLongPress, completing, fabCreation, habit.id, habit.name]
  );

  const handleCardPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const start = longPressStartRef.current;
      if (!start || start.pointerId !== event.pointerId) return;

      const deltaX = Math.abs(event.clientX - start.x);
      const deltaY = Math.abs(event.clientY - start.y);

      if (
        deltaX > MATRIX_CARD_LONG_PRESS_MOVE_TOLERANCE ||
        deltaY > MATRIX_CARD_LONG_PRESS_MOVE_TOLERANCE
      ) {
        cancelLongPress(event);
      }
    },
    [cancelLongPress]
  );

  const handleClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressTapUntilRef.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);

  const completeHabit = useCallback((source?: MatrixXpSourceCapture | null) => {
    if (completing || Date.now() < suppressTapUntilRef.current) return;
    onComplete(habit.id, isCompletedToday, source);
  }, [completing, habit.id, isCompletedToday, onComplete]);

  const handleDoubleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (completing) return;
      completeHabit(
        getMatrixXpSourceFromInteraction(event, {
          clientX: event.clientX,
          clientY: event.clientY,
        })
      );
    },
    [completeHabit, completing]
  );

  const handleTouchStart = useCallback((event: TouchEvent<HTMLDivElement>) => {
    if (completing) {
      event.stopPropagation();
      return;
    }
    if (event.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, [completing]);

  const handleTouchEnd = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (completing || Date.now() < suppressTapUntilRef.current) {
        event.stopPropagation();
        return;
      }
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || event.changedTouches.length !== 1) return;

      const touch = event.changedTouches[0];
      const deltaX = Math.abs(touch.clientX - start.x);
      const deltaY = Math.abs(touch.clientY - start.y);
      if (deltaX > 12 || deltaY > 12) return;

      const now = Date.now();
      const habitId = event.currentTarget.dataset.habitId ?? "";
      const lastTap = lastTapRef.current;
      if (
        lastTap?.habitId === habitId &&
        now - lastTap.time <= SCHEDULED_EVENT_DOUBLE_TAP_MS
      ) {
        lastTapRef.current = null;
        if (event.cancelable) {
          event.preventDefault();
        }
        event.stopPropagation();
        completeHabit(
          getMatrixXpSourceFromInteraction(event, {
            clientX: touch.clientX,
            clientY: touch.clientY,
          })
        );
        return;
      }

      lastTapRef.current = {
        habitId,
        time: now,
      };
    },
    [completeHabit, completing]
  );

  return (
    <div className="h-full min-w-0">
      <div
        data-habit-id={habit.id}
        data-creator-xp-source="matrix-card"
        data-creator-xp-kind="habit"
        data-creator-xp-source-id={habit.id}
        data-matrix-entity-id={habit.id}
        onClickCapture={handleClickCapture}
        onDoubleClick={handleDoubleClick}
        onPointerDownCapture={handleCardPointerDown}
        onPointerMoveCapture={handleCardPointerMove}
        onPointerUpCapture={cancelLongPress}
        onPointerCancelCapture={cancelLongPress}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") {
            cancelLongPress(event);
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={cn(
          "matrix-event-card-shell relative h-full",
          completing ? "opacity-70" : null
        )}
      >
        {density === "todo" ? (
          <>
            <MatrixTodoRow
              title={isFitnessPlanManaged ? FITNESS_PLAN_HABIT_TITLE : habit.name}
              glyph={isFitnessPlanManaged ? "🏋️" : habit.glyph}
              completed={isCompletedToday}
              disabled={completing}
              density={todoRowDensity}
              meta={
                todoTrailingAction
                  ? null
                  : isFitnessPlanManaged
                  ? fitnessRoutineTitle ?? (isCompletedToday ? "Complete" : dueLabel)
                  : isCompletedToday
                    ? "Complete"
                    : dueLabel
              }
              trailingAction={todoTrailingAction}
              onToggle={(source) => completeHabit(source)}
            />
            {fitnessWorkoutAction}
          </>
        ) : isFitnessPlanManaged ? (
          <>
            {density === "row" ? (
              <div
                className={cn(
                  "relative flex min-h-[56px] w-full min-w-0 select-none rounded-lg border px-3 py-1.5 text-left text-white transition-[filter,transform,border-color,box-shadow] duration-200 [-webkit-touch-callout:none] [-webkit-user-select:none] [user-select:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/40",
                  isCompletedToday
                    ? MATRIX_ROW_NEXUS_COMPLETED_CARD_CLASS
                    : getHabitRowTypeClass(habit.habit_type, true),
                  habit.dueStatus?.isOverdue && !isCompletedToday
                    ? "outline-rose-300/[0.22] shadow-[0_0_0_1px_rgba(244,63,94,0.08),0_18px_36px_rgba(56,16,24,0.26),inset_0_1px_0_rgba(255,255,255,0.09)]"
                    : null
                )}
                style={
                  isCompletedToday ? getMatrixCompleteShimmerStyle() : undefined
                }
              >
                {isCompletedToday ? (
                  <span
                    className="focus-pomo-start-glint pointer-events-none absolute inset-0 rounded-[inherit]"
                    aria-hidden="true"
                  />
                ) : null}
                <div className="relative z-[2] flex w-full min-w-0 items-center gap-2 pr-8">
                  <span
                    className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.08] p-0.5 text-center text-[15px] leading-none text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    aria-hidden="true"
                  >
                    <span className="flex size-6 max-w-full items-center justify-center truncate">
                      🏋️
                    </span>
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-baseline gap-1.5">
                      <span className="shrink-0 text-[13px] font-semibold leading-snug tracking-wide text-white">
                        {FITNESS_PLAN_HABIT_TITLE}
                      </span>
                      {fitnessRoutineTitle ? (
                        <span className="min-w-0 flex-1 truncate text-[10px] font-semibold leading-tight text-white/58">
                          {fitnessRoutineTitle}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex min-w-0 items-center overflow-hidden whitespace-nowrap text-[7px] font-semibold uppercase leading-none tracking-[0.14em] text-white/60 md:text-[8px]">
                      {isCompletedToday ? "COMPLETE" : dueLabel}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={cn(
                  isCompletedToday
                    ? cn(
                        "goal-card group relative flex aspect-[5/6] w-full transform-gpu flex-col text-white transition duration-200 select-none",
                        density === "small"
                          ? "h-full min-h-[108px] rounded-xl p-[0.65rem_0.45rem]"
                          : "min-h-[96px] rounded-2xl p-3 sm:p-4"
                      )
                    : density === "small"
                      ? MATRIX_LIBRARY_SMALL_CARD_CLASS
                      : MATRIX_LIBRARY_CARD_CLASS,
                  isCompletedToday
                    ? ["emerald-completed-compact", "shimmer-border-complete"]
                    : [
                        getHabitCardTypeClass(habit.habit_type, true),
                        getHabitCardBorderClass(habit.habit_type, true),
                        habit.dueStatus?.isOverdue
                          ? "related-habit-due-border"
                          : null,
                      ]
                )}
                style={
                  isCompletedToday ? getMatrixCompleteShimmerStyle() : undefined
                }
              >
                <div className="relative z-[2] flex min-h-0 flex-1 flex-col justify-center gap-1.5 pr-8">
                  <div className="flex min-w-0 items-baseline justify-center gap-1.5">
                    <span className="shrink-0 text-[9px] font-semibold leading-none text-white/92 sm:text-[10px]">
                      {FITNESS_PLAN_HABIT_TITLE}
                    </span>
                    {fitnessRoutineTitle ? (
                      <span className="min-w-0 flex-1 truncate text-[8px] font-semibold leading-none text-white/52 sm:text-[9px]">
                        {fitnessRoutineTitle}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex min-w-0 items-center justify-center">
                    <span className="w-fit max-w-none whitespace-nowrap rounded-full border border-white/10 bg-white/[0.06] px-2 py-[3px] text-[8px] font-semibold uppercase leading-none tracking-[0.06em] text-white/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                      {isCompletedToday ? "COMPLETE" : dueLabel}
                    </span>
                  </div>
                </div>
              </div>
            )}
            {fitnessWorkoutAction}
          </>
        ) : (
          <MatrixHabitCard
            glyph={habit.glyph}
            title={habit.name}
            pill={isCompletedToday ? "COMPLETE" : dueLabel}
            habitType={habit.habit_type}
            isFitnessPlanManaged={false}
            overdue={isCompletedToday ? false : (habit.dueStatus?.isOverdue ?? false)}
            completed={isCompletedToday}
            density={density}
          />
        )}
      </div>
    </div>
  );
}

function MatrixRoutineProgressBar({
  progress,
  density,
}: {
  progress: ReturnType<typeof getMatrixRoutineProgress>;
  density: MatrixCardDensity | "todo";
}) {
  return (
    <span
      role="progressbar"
      aria-valuenow={progress.percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        "block min-w-0 overflow-hidden rounded-full border border-white/[0.06] bg-black/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_-1px_0_rgba(0,0,0,0.45)]",
        density === "row"
          ? "h-1.5 w-20 max-w-[28vw]"
          : density === "todo"
            ? "h-1 w-24 max-w-[32vw]"
            : "h-1.5 w-full"
      )}
    >
      <span
        className="progress-bar-glint block h-full rounded-full bg-emerald-400/55 shadow-[inset_0_1px_0_rgba(209,250,229,0.18),inset_0_-1px_0_rgba(0,0,0,0.24)] transition-[width] duration-200"
        style={{ width: `${progress.percent}%` }}
      >
        <span className="progress-bar-glint-sweep" aria-hidden="true" />
      </span>
    </span>
  );
}

function getMatrixRoutineHabitDisplayPill(habit: MatrixRoutineHabit) {
  if (habit.completed) return "COMPLETE";

  const dueLabel = habit.dueLabel?.trim();
  if (dueLabel) return dueLabel;

  if (habit.sourceInstance) {
    return getMatrixScheduledHabitLabel(habit.sourceInstance.status);
  }

  return (
    habit.sourceHabit.dueStatus?.label ??
    (habit.sourceHabit.duration_minutes ? "DUE" : "DUE TODAY")
  );
}

function getMatrixRoutineHabitDisplayStatus(habit: MatrixRoutineHabit) {
  if (habit.completed) return "Completed";

  const status = habit.sourceInstance?.status;
  if (status && status !== "scheduled") {
    return status.replaceAll("_", " ");
  }

  return null;
}

function getMatrixRoutineHabitSubtitle(habit: MatrixRoutineHabit) {
  const scheduledRoutineAssignment = habit.sourceInstance
    ? readFitnessPlanScheduleRoutineAssignment(habit.sourceInstance.metadata)
    : null;

  return (
    scheduledRoutineAssignment?.fitnessRoutineTitle?.trim() ||
    habit.sourceHabit.fitnessPlanRoutineAssignment?.fitnessRoutineTitle?.trim() ||
    null
  );
}

function MatrixRoutineCard({
  routine,
  density,
  todoRowDensity = "default",
  presentationMode = "default",
  onCompleteHabit,
}: {
  routine: MatrixRoutine;
  density: MatrixCardDensity;
  todoRowDensity?: MatrixTodoRowDensity;
  presentationMode?: MatrixPresentationMode;
  onCompleteHabit(
    habitId: string,
    completedToday: boolean,
    source?: MatrixXpSourceCapture | null
  ): boolean | void | Promise<boolean | void>;
}) {
  const routineCardRef = useRef<HTMLDivElement | null>(null);
  const [areCompactDetailsOpen, setAreCompactDetailsOpen] = useState(false);
  const routineHabitTouchStartRef = useRef<{
    habitId: string;
    x: number;
    y: number;
  } | null>(null);
  const routineHabitLastTapRef = useRef<{
    habitId: string;
    time: number;
  } | null>(null);
  const habitCount = Math.max(0, routine.dueHabitCount);
  const habitCountLabel = `${habitCount} ${habitCount === 1 ? "habit" : "habits"}`;
  const routineName = routine.name?.trim() || "Routine";
  const routineGlyph = routine.glyph || routine.icon?.trim() || "🔁";
  const completed = routine.completed;
  const shouldUseCompactDetails =
    density === "todo" && presentationMode === "checkbox-only";
  const hasRoutineDetails = routine.habits.length > 0;
  const routineProgress = getMatrixRoutineProgress(routine.habits);
  const routineProgressBar =
    !completed && routineProgress.total > 0 ? (
      <MatrixRoutineProgressBar progress={routineProgress} density={density} />
    ) : null;
  const toggleRoutineDetails = useCallback(() => {
    if (!hasRoutineDetails) return;
    setAreCompactDetailsOpen((current) => !current);
  }, [hasRoutineDetails]);
  const handleRoutineCardKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggleRoutineDetails();
    },
    [toggleRoutineDetails]
  );
  const completeRoutineHabit = useCallback(
    (
      habit: MatrixRoutineHabit,
      source?: MatrixXpSourceCapture | null
    ) => {
      if (habit.pending) {
        void hapticWarningPattern();
        return;
      }

      onCompleteHabit(habit.id, Boolean(habit.completed), source);
    },
    [onCompleteHabit]
  );
  const handleRoutineHabitDoubleClick = useCallback(
    (
      habit: MatrixRoutineHabit,
      event: MouseEvent<HTMLDivElement>
    ) => {
      event.preventDefault();
      event.stopPropagation();
      completeRoutineHabit(
        habit,
        getMatrixXpSourceFromInteraction(event, {
          clientX: event.clientX,
          clientY: event.clientY,
        })
      );
    },
    [completeRoutineHabit]
  );
  const handleRoutineHabitKeyDown = useCallback(
    (
      habit: MatrixRoutineHabit,
      event: KeyboardEvent<HTMLDivElement>
    ) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      completeRoutineHabit(habit, {
        rect: getUsableMatrixXpRect(event.currentTarget),
        origin: "card",
      });
    },
    [completeRoutineHabit]
  );
  const handleRoutineHabitTouchStart = useCallback(
    (habit: MatrixRoutineHabit, event: TouchEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (habit.pending || event.touches.length !== 1) {
        routineHabitTouchStartRef.current = null;
        return;
      }

      const touch = event.touches[0];
      routineHabitTouchStartRef.current = {
        habitId: habit.id,
        x: touch.clientX,
        y: touch.clientY,
      };
    },
    []
  );
  const handleRoutineHabitTouchEnd = useCallback(
    (habit: MatrixRoutineHabit, event: TouchEvent<HTMLDivElement>) => {
      event.stopPropagation();
      const start = routineHabitTouchStartRef.current;
      routineHabitTouchStartRef.current = null;
      if (habit.pending || !start || start.habitId !== habit.id) return;
      if (event.changedTouches.length !== 1) return;

      const touch = event.changedTouches[0];
      const deltaX = Math.abs(touch.clientX - start.x);
      const deltaY = Math.abs(touch.clientY - start.y);
      if (deltaX > 12 || deltaY > 12) return;

      const now = Date.now();
      const lastTap = routineHabitLastTapRef.current;
      if (
        lastTap?.habitId === habit.id &&
        now - lastTap.time <= SCHEDULED_EVENT_DOUBLE_TAP_MS
      ) {
        routineHabitLastTapRef.current = null;
        if (event.cancelable) {
          event.preventDefault();
        }
        completeRoutineHabit(
          habit,
          getMatrixXpSourceFromInteraction(event, {
            clientX: touch.clientX,
            clientY: touch.clientY,
          })
        );
        return;
      }

      routineHabitLastTapRef.current = {
        habitId: habit.id,
        time: now,
      };
    },
    [completeRoutineHabit]
  );
  const routineDetails = hasRoutineDetails ? (
    <AnimatePresence initial={false}>
      {areCompactDetailsOpen ? (
        <motion.div
          key="routine-inline-details"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          <div
            className={cn(
              "flex flex-col",
              density === "todo"
                ? todoRowDensity === "compact"
                  ? "gap-0.5 pt-0.5 pl-5"
                  : "gap-0.5 pt-1 pl-6"
                : density === "row"
                  ? "mt-1 gap-1 rounded-xl border border-white/[0.08] bg-black/20 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
                  : "mt-1.5 gap-1.5 rounded-2xl border border-white/[0.08] bg-black/20 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
            )}
          >
            {density === "todo"
              ? routine.habits.map((habit) => (
                  <MatrixTodoRow
                    key={habit.id}
                    title={habit.name}
                    glyph={habit.skillIcon || routineGlyph}
                    completed={Boolean(habit.completed)}
                    disabled={Boolean(habit.pending)}
                    density={todoRowDensity}
                    meta={habit.completed ? "Complete" : habit.dueLabel ?? null}
                    onToggle={(source) => {
                      onCompleteHabit(
                        habit.id,
                        Boolean(habit.completed),
                        source
                      );
                    }}
                  />
                ))
              : routine.habits.map((habit) => {
                  const sourceHabit = habit.sourceHabit;
                  const habitCompleted = Boolean(habit.completed);
                  const isFitnessPlanRoutineHabit =
                    (habit.sourceInstance
                      ? isFitnessPlanScheduleMetadata(
                          habit.sourceInstance.metadata
                        )
                      : false) || isFitnessPlanManagedHabit(sourceHabit);
                  const disabled = Boolean(habit.pending);

                  return (
                    <div
                      key={habit.id}
                      role="button"
                      tabIndex={disabled ? undefined : 0}
                      aria-disabled={disabled || undefined}
                      data-matrix-routine-details-action="true"
                      data-creator-xp-source="matrix-card"
                      data-creator-xp-kind="habit"
                      data-creator-xp-source-id={
                        habit.sourceInstance?.id ?? sourceHabit.id
                      }
                      data-matrix-entity-id={sourceHabit.id}
                      onClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onPointerUp={(event) => event.stopPropagation()}
                      onPointerCancel={(event) => event.stopPropagation()}
                      onTouchStart={(event) =>
                        handleRoutineHabitTouchStart(habit, event)
                      }
                      onTouchEnd={(event) =>
                        handleRoutineHabitTouchEnd(habit, event)
                      }
                      onDoubleClick={(event) =>
                        handleRoutineHabitDoubleClick(habit, event)
                      }
                      onKeyDown={(event) =>
                        handleRoutineHabitKeyDown(habit, event)
                      }
                      className={cn(
                        "min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
                        disabled ? "opacity-70" : "cursor-pointer"
                      )}
                    >
                      <MatrixHabitCard
                        glyph={
                          sourceHabit.glyph ||
                          habit.skillIcon ||
                          getHabitFallbackGlyph(sourceHabit.habit_type)
                        }
                        title={sourceHabit.name}
                        subtitle={
                          isFitnessPlanRoutineHabit
                            ? getMatrixRoutineHabitSubtitle(habit)
                            : null
                        }
                        pill={getMatrixRoutineHabitDisplayPill(habit)}
                        habitType={sourceHabit.habit_type}
                        isFitnessPlanManaged={isFitnessPlanRoutineHabit}
                        overdue={
                          habitCompleted
                            ? false
                            : (sourceHabit.dueStatus?.isOverdue ?? false)
                        }
                        status={getMatrixRoutineHabitDisplayStatus(habit)}
                        completed={habitCompleted}
                        density={density}
                      />
                    </div>
                  );
                })}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  ) : null;

  if (density === "todo") {
    return (
      <div
        ref={routineCardRef}
        data-creator-xp-source="matrix-card"
        data-creator-xp-kind="habit"
        data-creator-xp-source-id={routine.id}
        data-matrix-entity-id={routine.id}
        data-matrix-routine-expanded={areCompactDetailsOpen ? "true" : undefined}
        className={cn(
          "matrix-event-card-shell group/routine-card relative min-w-0",
          shouldUseCompactDetails
            ? todoRowDensity === "compact"
              ? "pr-7"
              : "pr-8"
            : null
        )}
      >
        <MatrixTodoRow
          title={routineName}
          glyph={routineGlyph}
          completed={completed}
          density={todoRowDensity}
          meta={completed ? "Complete" : habitCountLabel}
          onToggle={(source) => {
            const targetHabit = routine.habits.find((habit) => !habit.completed);
            if (!targetHabit) {
              void hapticWarningPattern();
              return;
            }

            onCompleteHabit(
              targetHabit.id,
              Boolean(targetHabit.completed),
              source
            );
          }}
        />
        {shouldUseCompactDetails && hasRoutineDetails ? (
          <button
            type="button"
            aria-label={
              areCompactDetailsOpen
                ? "Hide routine habits"
                : "Show routine habits"
            }
            aria-expanded={areCompactDetailsOpen}
            data-matrix-routine-details-action="true"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toggleRoutineDetails();
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            onDoubleClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            className={cn(
              "absolute z-20 flex shrink-0 items-center justify-center rounded-full text-white/46 transition hover:bg-white/[0.055] hover:text-white/78 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30",
              todoRowDensity === "compact"
                ? "right-0.5 top-0.5 h-7 w-7"
                : "right-1 top-1 h-8 w-8"
            )}
          >
            {areCompactDetailsOpen ? (
              <ChevronUp
                className="h-3.5 w-3.5"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="h-3.5 w-3.5"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}
          </button>
        ) : null}
        {routineProgressBar ? (
          shouldUseCompactDetails ? (
            <div
              className={cn(
                "pointer-events-none",
                todoRowDensity === "compact"
                  ? "ml-10 mr-2 -mt-0.5 pb-1"
                  : "ml-12 mr-3 -mt-0.5 pb-1.5"
              )}
            >
              {routineProgressBar}
            </div>
          ) : (
            <div
              className={cn(
                "pointer-events-none absolute z-[5]",
                todoRowDensity === "compact"
                  ? "bottom-1 left-10 right-2"
                  : "bottom-1.5 left-12 right-3"
              )}
            >
              {routineProgressBar}
            </div>
          )
        ) : null}
        {routineDetails}
      </div>
    );
  }

  if (density === "row") {
    return (
      <div className="min-w-0">
        <div
          ref={routineCardRef}
          role={hasRoutineDetails ? "button" : undefined}
          tabIndex={hasRoutineDetails ? 0 : undefined}
          aria-expanded={hasRoutineDetails ? areCompactDetailsOpen : undefined}
          onClick={hasRoutineDetails ? toggleRoutineDetails : undefined}
          onKeyDown={hasRoutineDetails ? handleRoutineCardKeyDown : undefined}
          className={cn(
            "matrix-event-card-shell group/routine-card relative min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
            hasRoutineDetails ? "cursor-pointer" : null
          )}
          data-creator-xp-source="matrix-card"
          data-creator-xp-kind="habit"
          data-creator-xp-source-id={routine.id}
          data-matrix-entity-id={routine.id}
          data-matrix-routine-expanded={areCompactDetailsOpen ? "true" : undefined}
        >
          <MatrixEventRowCard
            glyph={routineGlyph}
            title={routineName}
            completed={completed}
            className={cn(
              getHabitRowTypeClass(null),
              "transform-gpu transition duration-200 group-hover/routine-card:-translate-y-px group-focus-within/routine-card:-translate-y-px"
            )}
            meta={
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    "w-fit max-w-full rounded-full border px-2 py-[3px] text-[8px] font-semibold uppercase leading-none tracking-[0.08em] shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]",
                    completed
                      ? "border-emerald-200/25 bg-emerald-400/15 text-emerald-50"
                      : "border-white/10 bg-white/[0.06] text-white/65"
                  )}
                >
                  {completed ? "COMPLETE" : habitCountLabel}
                </span>
                {routineProgressBar}
              </span>
            }
          >
            {routineDetails}
          </MatrixEventRowCard>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div
        ref={routineCardRef}
        role={hasRoutineDetails ? "button" : undefined}
        tabIndex={hasRoutineDetails ? 0 : undefined}
        aria-expanded={hasRoutineDetails ? areCompactDetailsOpen : undefined}
        onClick={hasRoutineDetails ? toggleRoutineDetails : undefined}
        onKeyDown={hasRoutineDetails ? handleRoutineCardKeyDown : undefined}
        className={cn(
          "matrix-event-card-shell group/routine-card relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
          hasRoutineDetails ? "cursor-pointer" : null
        )}
        data-creator-xp-source="matrix-card"
        data-creator-xp-kind="habit"
        data-creator-xp-source-id={routine.id}
        data-matrix-entity-id={routine.id}
        data-matrix-routine-expanded={areCompactDetailsOpen ? "true" : undefined}
      >
        <MatrixHabitCard
          glyph={routineGlyph}
          title={routineName}
          pill={completed ? "COMPLETE" : habitCountLabel}
          habitType={null}
          overdue={false}
          completed={completed}
          density={density}
          expanded={areCompactDetailsOpen}
        >
          {routineProgressBar ? (
            <div
              className={cn(
                "pointer-events-none z-[5]",
                areCompactDetailsOpen
                  ? "relative mt-2"
                  : "absolute inset-x-3 bottom-2"
              )}
            >
              {routineProgressBar}
            </div>
          ) : null}
          {routineDetails}
        </MatrixHabitCard>
      </div>
    </div>
  );
}

function EmptyPanel({ label }: { label: string }) {
  return (
    <div className="flex min-h-[96px] items-center rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3">
      <p className="text-sm text-white/50">{label}</p>
    </div>
  );
}

function MatrixViewPill({
  label,
  icon,
  selected = false,
  disabled = false,
  className,
  onClick,
}: {
  label?: string;
  icon?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 min-w-16 items-center justify-center gap-1.5 rounded-full border px-3 text-[10px] font-semibold leading-none text-zinc-500 backdrop-blur-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        selected
          ? "border-zinc-500/35 bg-zinc-300/[0.085] text-zinc-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.065)]"
          : "border-zinc-700/40 bg-zinc-900/35 text-zinc-600",
        disabled
          ? "cursor-default opacity-70"
          : "hover:border-zinc-500/35 hover:bg-zinc-800/40 hover:text-zinc-400",
        className
      )}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="flex h-3 w-3 shrink-0 items-center justify-center"
        >
          {icon}
        </span>
      ) : null}
      {label ? (
        <span className="truncate">{label}</span>
      ) : (
        <span aria-hidden="true">&nbsp;</span>
      )}
    </button>
  );
}

function MatrixSettingsTray({
  activeView,
  activeScope,
  matrixTags,
  onViewChange,
  onScopeChange,
  dashboardCategory,
  onDashboardCategoryChange,
}: {
  activeView: MatrixView;
  activeScope: MatrixScope;
  matrixTags: MatrixTag[];
  onViewChange(view: MatrixView): void;
  onScopeChange(scope: MatrixScope): void;
  dashboardCategory?: string;
  onDashboardCategoryChange?(category: DashboardMatrixCategory): void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-700/35 bg-zinc-950/55 px-3.5 py-3 shadow-[0_18px_48px_-34px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.045)] backdrop-blur-xl">
      <div className="space-y-3.5">
        <section className="space-y-2">
          <h2 className="text-[10px] font-bold uppercase leading-none tracking-[0.18em] text-zinc-600">
            Views
          </h2>
          <div className="flex flex-wrap gap-2">
            {onDashboardCategoryChange ? (
              DASHBOARD_MATRIX_CATEGORIES.map((category) => (
                <MatrixViewPill
                  key={category}
                  label={category}
                  selected={dashboardCategory === category}
                  onClick={() => onDashboardCategoryChange(category)}
                />
              ))
            ) : <>
            <MatrixViewPill
              label="Monuments"
              selected={activeView === "monuments"}
              onClick={() => onViewChange("monuments")}
            />
            <MatrixViewPill
              label="Skills"
              selected={activeView === "skills"}
              onClick={() => onViewChange("skills")}
            />
            <MatrixViewPill
              label="Block"
              selected={activeView === "blocks"}
              onClick={() => onViewChange("blocks")}
            />
            <MatrixViewPill
              label="Type"
              selected={activeView === "types"}
              onClick={() => onViewChange("types")}
            />
            </>}
          </div>
        </section>

        {!onDashboardCategoryChange ? <section className="space-y-2">
          <h2 className="text-[10px] font-bold uppercase leading-none tracking-[0.18em] text-zinc-600">
            SCOPE
          </h2>
          <div className="flex flex-wrap gap-2">
            <MatrixViewPill
              icon={<Calendar className="h-3 w-3" />}
              label="Scheduled"
              selected={activeScope === "scheduled"}
              onClick={() => onScopeChange("scheduled")}
            />
            <MatrixViewPill
              icon={<Pin className="h-3 w-3" />}
              label="Pinned"
              selected={activeScope === "pinned"}
              onClick={() => onScopeChange("pinned")}
            />
            {matrixTags.map((tag) => (
              <MatrixViewPill
                key={tag.id}
                icon={
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full border border-white/10"
                    style={{
                      backgroundColor:
                        tag.color ?? "rgba(113, 113, 122, 0.55)",
                    }}
                  />
                }
                label={tag.name}
                disabled
                className="!min-w-0 max-w-[9rem] px-2.5"
              />
            ))}
          </div>
        </section> : null}
      </div>
    </div>
  );
}

function getVisibleMatrixDueItems(group: MatrixMonumentGroup) {
  const scheduledMatrixHabitIds = new Set<string>();
  const routineChildHabitIds = new Set<string>();

  for (const event of group.scheduledItems) {
    const isScheduledHabit =
      event.instance.source_type === "HABIT" || Boolean(event.habit);
    if (!isScheduledHabit) continue;

    const habitId = normalizeMatrixSourceId(event.habit?.id);
    const sourceId = normalizeMatrixSourceId(event.instance.source_id);

    if (habitId) scheduledMatrixHabitIds.add(habitId);
    if (sourceId) scheduledMatrixHabitIds.add(sourceId);

    if (event.routine) {
      for (const habit of event.routine.habits) {
        const routineHabitId = normalizeMatrixSourceId(habit.id);
        const routineSourceId = normalizeMatrixSourceId(
          habit.sourceInstance?.source_id
        );

        if (routineHabitId) scheduledMatrixHabitIds.add(routineHabitId);
        if (routineSourceId) scheduledMatrixHabitIds.add(routineSourceId);
      }
    }
  }

  for (const item of group.unscheduledDueItems) {
    if (item.kind !== "routine") continue;

    for (const habit of item.routine.habits) {
      const habitId = normalizeMatrixSourceId(habit.id);
      const sourceHabitId = normalizeMatrixSourceId(habit.sourceHabit.id);

      if (habitId) routineChildHabitIds.add(habitId);
      if (sourceHabitId) routineChildHabitIds.add(sourceHabitId);
    }
  }

  return group.unscheduledDueItems.flatMap((item): MatrixDueItem[] => {
    if (item.kind === "habit") {
      if (
        item.habit.routine_id?.trim() &&
        routineChildHabitIds.has(normalizeMatrixSourceId(item.habit.id))
      ) {
        return [];
      }

      return scheduledMatrixHabitIds.has(normalizeMatrixSourceId(item.habit.id))
        ? []
        : [item];
    }

    const visibleHabits = item.routine.habits.filter(
      (habit) => !scheduledMatrixHabitIds.has(normalizeMatrixSourceId(habit.id))
    );
    if (visibleHabits.length === 0) return [];

    if (visibleHabits.length === item.routine.habits.length) {
      return [item];
    }

    const totalDuration = visibleHabits.reduce((sum, habit) => {
      const duration = habit.durationMinutes;
      return typeof duration === "number" && Number.isFinite(duration)
        ? sum + duration
        : sum;
    }, 0);

    return [
      {
        ...item,
        routine: {
          ...item.routine,
          habits: visibleHabits,
          dueHabitCount: visibleHabits.length,
          totalDueDurationMinutes: totalDuration > 0 ? totalDuration : null,
        },
      },
    ];
  });
}

function MatrixGroupLabel({
  group,
  matrixView,
  rightControls,
}: {
  group: MatrixMonumentGroup;
  matrixView: MatrixView;
  rightControls?: ReactNode;
}) {
  const useEnergyIcon = matrixView === "blocks" && Boolean(group.energyLevel);

  return (
    <div className="flex min-h-6 min-w-0 items-center justify-between gap-2 px-0.5">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="grid h-5 w-4 shrink-0 place-items-center overflow-visible text-[10px] leading-none text-white/45">
          {useEnergyIcon && group.energyLevel ? (
            <FlameEmber
              level={group.energyLevel}
              size="xs"
              className="h-3.5 w-3.5 shrink-0 overflow-visible"
            />
          ) : (
            (group.emoji ?? "◇")
          )}
        </span>
        <span className="truncate text-[9px] font-semibold uppercase leading-none tracking-[0.16em] text-white/38">
          {group.title}
        </span>
      </div>
      {rightControls ? (
        <div
          className="flex shrink-0 items-center gap-1.5"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {rightControls}
        </div>
      ) : null}
    </div>
  );
}

const MATRIX_GROUP_REVEAL_BASE_DELAY_SECONDS = 0;
const MATRIX_GROUP_REVEAL_STAGGER_SECONDS = 0.035;
const MATRIX_GROUP_REVEAL_DURATION_SECONDS = 0.18;
const MATRIX_GROUP_REVEAL_BUFFER_SECONDS = 0.04;

function MatrixRevealGroupSection({
  index,
  label,
  children,
  collapsed,
  onToggle,
}: {
  index: number;
  label: ReactNode;
  children: ReactNode;
  collapsed: boolean;
  onToggle(): void;
}) {
  return (
    <section className="space-y-1.5">
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="block w-full min-w-0 rounded-lg text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
      >
        {label}
      </button>
      <motion.div
        initial={{
          height: 0,
          opacity: 0,
          y: -8,
        }}
        animate={
          collapsed
            ? {
                height: 0,
                opacity: 0,
                y: -8,
              }
            : {
                height: "auto",
                opacity: 1,
                y: 0,
              }
        }
        transition={{
          delay: collapsed
            ? 0
            : MATRIX_GROUP_REVEAL_BASE_DELAY_SECONDS +
              index * MATRIX_GROUP_REVEAL_STAGGER_SECONDS,
          height: {
            duration: MATRIX_GROUP_REVEAL_DURATION_SECONDS,
            ease: MATRIX_GROUP_REVEAL_EASE,
          },
          opacity: {
            duration: collapsed ? 0.24 : 0.62,
            ease: "easeOut",
          },
          y: {
            duration: collapsed ? 0.42 : 1.05,
            ease: MATRIX_GROUP_REVEAL_EASE,
          },
        }}
        className="overflow-hidden"
        data-matrix-reveal-row
      >
        {children}
      </motion.div>
    </section>
  );
}


function MatrixGridCarousel({
  groups,
  matrixView,
  matrixScope,
  initialCardDensity,
  todoRowDensity = "default",
  presentationMode = "default",
  persistCardDensity = true,
  onCompleteScheduledEvent,
  onOpenMealNutritionLog,
  onOpenFitnessWorkout,
  onOpenDueFitnessWorkout,
  onCompleteDueHabit,
  completingScheduledEventIds,
  completingDueHabitIds,
  heldScheduledCompletionItemIds,
  heldDueCompletionItemIds,
}: {
  groups: MatrixMonumentGroup[];
  matrixView: MatrixView;
  matrixScope: MatrixScope;
  initialCardDensity?: MatrixCardDensity;
  todoRowDensity?: MatrixTodoRowDensity;
  presentationMode?: MatrixPresentationMode;
  persistCardDensity?: boolean;
  onCompleteScheduledEvent(
    instanceId: string,
    nextStatus: ScheduleInstance["status"],
    options?: MatrixScheduledCompletionOptions
  ): void;
  onOpenMealNutritionLog(event: MatrixEvent): void;
  onOpenFitnessWorkout(event: MatrixEvent): void;
  onOpenDueFitnessWorkout(habit: MatrixHabit): void;
  onCompleteDueHabit(
    habitId: string,
    completedToday: boolean,
    source?: MatrixXpSourceCapture | null
  ): void;
  completingScheduledEventIds: Set<string>;
  completingDueHabitIds: Set<string>;
  heldScheduledCompletionItemIds: ReadonlySet<string>;
  heldDueCompletionItemIds: ReadonlySet<string>;
}) {
  const [matrixPanel, setMatrixPanel] = useState<MatrixPanel>("scheduled");
  const [cardDensity, setCardDensity] = useState<MatrixCardDensity>("large");
  const [openGoalId, setOpenGoalId] = useState<string | null>(null);
  const [areCompletedTodosVisible, setAreCompletedTodosVisible] =
    useState(false);
  const [collapsedMatrixGroupKeys, setCollapsedMatrixGroupKeys] = useState<
    Set<string>
  >(() => new Set());
  const [matrixPanelHeight, setMatrixPanelHeight] = useState<number | null>(
    null
  );
  const [isInitialMatrixRevealActive, setIsInitialMatrixRevealActive] =
    useState(false);
  const [matrixPanelDragOffset, setMatrixPanelDragOffset] = useState(0);
  const [matrixPanelViewportWidth, setMatrixPanelViewportWidth] = useState(0);
  const [matrixPanelTransitionEnabled, setMatrixPanelTransitionEnabled] =
    useState(false);
  const matrixPanelViewportRef = useRef<HTMLDivElement | null>(null);
  const scheduledPanelRef = useRef<HTMLDivElement | null>(null);
  const unscheduledPanelRef = useRef<HTMLDivElement | null>(null);
  const matrixPanelPreferenceRestoredRef = useRef(false);
  const initialCardDensityAppliedRef = useRef(false);
  const initialMatrixRevealActiveRef = useRef(false);
  const initialMatrixRevealTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const matrixPanelWheelLockedRef = useRef(false);
  const matrixPanelWheelCooldownRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const matrixPanelDragStartRef = useRef<{
    x: number;
    y: number;
    pointerId: number;
  } | null>(null);
  const matrixPanelTouchRef = useRef<{
    startX: number;
    startY: number;
    deltaX: number;
    deltaY: number;
    axis: MatrixPanelSwipeAxis;
    width: number;
  } | null>(null);
  const {
    activeScheduledGroups,
    completedScheduledItems,
  } = useMemo(() => {
    const completedItems: Array<{
      group: MatrixMonumentGroup;
      event: MatrixEvent;
    }> = [];
    const activeGroups =
      matrixScope === "pinned"
        ? []
        : groups
            .map((group) => {
              const scheduledItems =
                matrixView === "types"
                  ? group.scheduledItems
                  : sortMatrixScheduledItems(
                      group.scheduledItems,
                      heldScheduledCompletionItemIds
                    );

              if (presentationMode !== "checkbox-only") {
                return {
                  group,
                  items: scheduledItems,
                };
              }

              const activeItems: MatrixEvent[] = [];
              scheduledItems.forEach((event) => {
                if (isMatrixEventCompleted(event)) {
                  completedItems.push({ group, event });
                } else {
                  activeItems.push(event);
                }
              });

              return {
                group,
                items: activeItems,
              };
            })
            .filter(({ items }) => items.length > 0);

    return {
      activeScheduledGroups: activeGroups,
      completedScheduledItems: completedItems,
    };
  }, [
    groups,
    heldScheduledCompletionItemIds,
    matrixScope,
    matrixView,
    presentationMode,
  ]);
  const {
    activeUnscheduledDueHabitGroups,
    completedDueItems,
  } = useMemo(() => {
    const completedItems: Array<{
      group: MatrixMonumentGroup;
      item: MatrixDueItem;
    }> = [];
    const activeGroups = groups
      .map((group) => {
        const dueItems =
          matrixView === "types"
            ? getVisibleMatrixDueItems(group)
            : sortMatrixDueItems(
                getVisibleMatrixDueItems(group),
                heldDueCompletionItemIds
              );

        if (presentationMode !== "checkbox-only") {
          return {
            group,
            items: dueItems,
          };
        }

        const activeItems: MatrixDueItem[] = [];
        dueItems.forEach((item) => {
          if (isMatrixDueItemCompleted(item)) {
            completedItems.push({ group, item });
          } else {
            activeItems.push(item);
          }
        });

        return {
          group,
          items: activeItems,
        };
      })
      .filter(({ items }) => items.length > 0);

    return {
      activeUnscheduledDueHabitGroups: activeGroups,
      completedDueItems: completedItems,
    };
  }, [groups, heldDueCompletionItemIds, matrixView, presentationMode]);
  const completedTodoCount =
    presentationMode === "checkbox-only"
      ? completedScheduledItems.length + completedDueItems.length
      : 0;
  const availableMatrixPanels = useMemo<MatrixPanel[]>(() => {
    const panels: MatrixPanel[] = [];
    if (activeScheduledGroups.length > 0 || matrixScope === "pinned") {
      panels.push("scheduled");
    }
    if (activeUnscheduledDueHabitGroups.length > 0) panels.push("unscheduled");
    return panels;
  }, [
    activeScheduledGroups.length,
    activeUnscheduledDueHabitGroups.length,
    matrixScope,
  ]);
  const canSwitchMatrixPanels = availableMatrixPanels.length > 1;
  const activeMatrixPanelIndex = Math.max(
    0,
    availableMatrixPanels.indexOf(matrixPanel)
  );
  const maxMatrixPanelTransform =
    -Math.max(0, availableMatrixPanels.length - 1) * matrixPanelViewportWidth;
  const matrixPanelBaseTransform =
    matrixPanelViewportWidth > 0
      ? -activeMatrixPanelIndex * matrixPanelViewportWidth
      : 0;
  const matrixPanelTrackTransform = Math.max(
    maxMatrixPanelTransform,
    Math.min(0, matrixPanelBaseTransform + matrixPanelDragOffset)
  );
  const activeMatrixPanel =
    availableMatrixPanels[activeMatrixPanelIndex] ??
    availableMatrixPanels[0] ??
    matrixPanel;
  const activeMatrixPanelLabel =
    activeMatrixPanel === "scheduled" && matrixScope === "pinned"
      ? "Pinned"
      : MATRIX_PANEL_LABELS[activeMatrixPanel];
  const activeMatrixRevealGroupCount =
    activeMatrixPanel === "unscheduled"
      ? activeUnscheduledDueHabitGroups.length
      : activeScheduledGroups.length;
  const activeMatrixRevealGroupSignature = useMemo(() => {
    const activeGroups =
      activeMatrixPanel === "unscheduled"
        ? activeUnscheduledDueHabitGroups
        : activeScheduledGroups;

    return activeGroups.map(({ group }) => group.key).join("|");
  }, [activeMatrixPanel, activeScheduledGroups, activeUnscheduledDueHabitGroups]);
  const effectiveCardDensity =
    presentationMode === "checkbox-only" ? "todo" : cardDensity;
  const isCardDensityToggleEnabled = presentationMode !== "checkbox-only";
  const matrixLibraryGridClass =
    effectiveCardDensity === "row" || effectiveCardDensity === "todo"
      ? MATRIX_LIBRARY_ROW_LIST_CLASS
      : effectiveCardDensity === "small"
        ? MATRIX_LIBRARY_SMALL_GRID_CLASS
        : MATRIX_LIBRARY_GRID_CLASS;
  const isSmallCardDensity = effectiveCardDensity === "small";
  const isRowCardDensity = effectiveCardDensity === "row";
  const isTodoRowDensity = effectiveCardDensity === "todo";

  useEffect(() => {
    if (completedTodoCount === 0) {
      setAreCompletedTodosVisible(false);
    }
  }, [completedTodoCount]);

  const getMatrixPanelElement = useCallback((panel: MatrixPanel) => {
    return panel === "unscheduled"
      ? unscheduledPanelRef.current
      : scheduledPanelRef.current;
  }, []);

  const getMatrixPanelHeight = useCallback(
    (panel: MatrixPanel) => {
      const panelElement = getMatrixPanelElement(panel);
      return panelElement ? Math.ceil(panelElement.scrollHeight) : null;
    },
    [getMatrixPanelElement]
  );

  const handleMatrixPanelChange = useCallback(
    (panel: MatrixPanel) => {
      if (!availableMatrixPanels.includes(panel)) return;
      const nextHeight = getMatrixPanelHeight(panel);
      if (nextHeight) {
        setMatrixPanelHeight(nextHeight);
      }
      setMatrixPanelDragOffset(0);
      setMatrixPanel(panel);
      writeMatrixPreferences((currentPreferences) => ({
        ...currentPreferences,
        panel,
      }));
    },
    [availableMatrixPanels, getMatrixPanelHeight]
  );

  const measureActiveMatrixPanel = useCallback(() => {
    if (initialMatrixRevealActiveRef.current) return;

    const nextHeight = getMatrixPanelHeight(matrixPanel);
    if (!nextHeight) return;

    setMatrixPanelHeight((currentHeight) =>
      currentHeight === nextHeight ? currentHeight : nextHeight
    );
  }, [getMatrixPanelHeight, matrixPanel]);

  const cardDensityPreferenceKey = `${matrixView}:grid`;

  useEffect(() => {
    if (!initialCardDensityAppliedRef.current && initialCardDensity) {
      initialCardDensityAppliedRef.current = true;
      setCardDensity(initialCardDensity);
      return;
    }

    initialCardDensityAppliedRef.current = true;
    const storedDensity = readMatrixCardDensityPreference(
      cardDensityPreferenceKey
    );
    setCardDensity(storedDensity ?? "large");
  }, [cardDensityPreferenceKey, initialCardDensity]);

  useEffect(() => {
    const storedGroupKeys =
      readMatrixPreferences().collapsedGroupKeysByView?.[matrixView] ?? [];
    setCollapsedMatrixGroupKeys(new Set(storedGroupKeys));
  }, [matrixView]);

  useEffect(() => {
    if (matrixPanelPreferenceRestoredRef.current) return;
    if (availableMatrixPanels.length === 0) return;

    matrixPanelPreferenceRestoredRef.current = true;
    const storedPanel = readMatrixPreferences().panel;
    if (storedPanel && availableMatrixPanels.includes(storedPanel)) {
      setMatrixPanelDragOffset(0);
      setMatrixPanel(storedPanel);
    }
  }, [availableMatrixPanels]);

  const handleMatrixGroupToggle = useCallback((groupKey: string) => {
    setCollapsedMatrixGroupKeys((currentKeys) => {
      const nextKeys = new Set(currentKeys);
      if (nextKeys.has(groupKey)) {
        nextKeys.delete(groupKey);
      } else {
        nextKeys.add(groupKey);
      }
      writeMatrixPreferences((currentPreferences) => ({
        ...currentPreferences,
        collapsedGroupKeysByView: {
          ...(currentPreferences.collapsedGroupKeysByView ?? {}),
          [matrixView]: Array.from(nextKeys),
        },
      }));
      return nextKeys;
    });
  }, [matrixView]);

  const handleCardDensityToggle = useCallback(() => {
    setCardDensity((currentDensity) => {
      const nextDensity =
        currentDensity === "large"
          ? "small"
          : currentDensity === "small"
            ? "row"
            : currentDensity === "row"
              ? "todo"
              : "large";

      if (persistCardDensity) {
        writeMatrixCardDensityPreference(cardDensityPreferenceKey, nextDensity);
      }

      return nextDensity;
    });
  }, [cardDensityPreferenceKey, persistCardDensity]);

  const nextCardDensity =
    cardDensity === "large"
      ? "small"
      : cardDensity === "small"
        ? "row"
        : cardDensity === "row"
          ? "todo"
          : "large";
  const nextCardDensityLabel =
    nextCardDensity === "large"
      ? "large Matrix cards"
      : nextCardDensity === "small"
        ? "small Matrix cards"
        : nextCardDensity === "row"
          ? "Matrix row cards"
          : "Matrix checkbox rows";

  const matrixGridHeaderControls = (
    <>
      <span className="rounded-full border border-white/8 bg-white/[0.045] px-2 py-0.5 text-[9px] font-semibold leading-none text-white/50">
        {activeMatrixPanelLabel}
      </span>
      {isCardDensityToggleEnabled ? (
        <button
          type="button"
          aria-label={`Use ${nextCardDensityLabel}`}
          title={`Use ${nextCardDensityLabel}`}
          onClick={handleCardDensityToggle}
          className={cn(
            "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/8 bg-white/[0.03] text-zinc-600 transition hover:border-white/15 hover:bg-white/[0.055] hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
            cardDensity !== "large"
              ? "text-zinc-300 shadow-[0_0_14px_-9px_rgba(255,255,255,0.72)]"
              : null
          )}
        >
          {isSmallCardDensity ? (
            <Grid3x3 className="h-3 w-3" strokeWidth={1.8} aria-hidden />
          ) : isTodoRowDensity ? (
            <ListChecks className="h-3 w-3" strokeWidth={1.8} aria-hidden />
          ) : isRowCardDensity ? (
            <List className="h-3 w-3" strokeWidth={1.8} aria-hidden />
          ) : (
            <Grid2x2 className="h-3 w-3" strokeWidth={1.8} aria-hidden />
          )}
        </button>
      ) : null}
    </>
  );

  useLayoutEffect(() => {
    const viewportElement = matrixPanelViewportRef.current;
    if (!viewportElement) return;

    const measureViewportWidth = () => {
      setMatrixPanelViewportWidth(viewportElement.clientWidth);
    };

    measureViewportWidth();

    const animationFrameId =
      typeof window === "undefined"
        ? null
        : window.requestAnimationFrame(measureViewportWidth);

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measureViewportWidth);
    resizeObserver?.observe(viewportElement);

    if (typeof window === "undefined") {
      return () => {
        resizeObserver?.disconnect();
      };
    }

    window.addEventListener("resize", measureViewportWidth);
    return () => {
      if (animationFrameId !== null) {
        window.cancelAnimationFrame(animationFrameId);
      }
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureViewportWidth);
    };
  }, [availableMatrixPanels.length]);

  useEffect(() => {
    setMatrixPanelDragOffset(0);
    setMatrixPanelTransitionEnabled(true);
  }, []);

  useEffect(() => {
    const firstAvailablePanel = availableMatrixPanels[0];
    if (!firstAvailablePanel || availableMatrixPanels.includes(matrixPanel)) {
      return;
    }

    setMatrixPanelDragOffset(0);
    setMatrixPanel(firstAvailablePanel);
  }, [availableMatrixPanels, matrixPanel]);

  useLayoutEffect(() => {
    measureActiveMatrixPanel();
  }, [
    effectiveCardDensity,
    activeScheduledGroups,
    activeUnscheduledDueHabitGroups,
    measureActiveMatrixPanel,
    openGoalId,
  ]);

  useEffect(() => {
    if (initialMatrixRevealTimeoutRef.current) {
      clearTimeout(initialMatrixRevealTimeoutRef.current);
      initialMatrixRevealTimeoutRef.current = null;
    }

    if (activeMatrixRevealGroupCount <= 0) {
      initialMatrixRevealActiveRef.current = false;
      setIsInitialMatrixRevealActive(false);
      return;
    }

    initialMatrixRevealActiveRef.current = true;
    setIsInitialMatrixRevealActive(true);

    const revealWindowMs =
      (MATRIX_GROUP_REVEAL_BASE_DELAY_SECONDS +
        Math.max(0, activeMatrixRevealGroupCount - 1) *
          MATRIX_GROUP_REVEAL_STAGGER_SECONDS +
        MATRIX_GROUP_REVEAL_DURATION_SECONDS +
        MATRIX_GROUP_REVEAL_BUFFER_SECONDS) *
      1000;

    initialMatrixRevealTimeoutRef.current = setTimeout(() => {
      initialMatrixRevealTimeoutRef.current = null;
      initialMatrixRevealActiveRef.current = false;
      setIsInitialMatrixRevealActive(false);

      if (typeof window === "undefined") {
        measureActiveMatrixPanel();
        return;
      }

      window.requestAnimationFrame(measureActiveMatrixPanel);
    }, revealWindowMs);

    return () => {
      if (initialMatrixRevealTimeoutRef.current) {
        clearTimeout(initialMatrixRevealTimeoutRef.current);
        initialMatrixRevealTimeoutRef.current = null;
      }
    };
  }, [
    activeMatrixPanel,
    activeMatrixRevealGroupCount,
    activeMatrixRevealGroupSignature,
    measureActiveMatrixPanel,
  ]);

  useEffect(() => {
    const activePanel =
      matrixPanel === "unscheduled"
        ? unscheduledPanelRef.current
        : scheduledPanelRef.current;

    if (!activePanel || isInitialMatrixRevealActive) return;

    let animationFrameId: number | null = null;
    const schedulePanelMeasurement = () => {
      if (typeof window === "undefined") {
        measureActiveMatrixPanel();
        return;
      }

      if (animationFrameId !== null) return;

      animationFrameId = window.requestAnimationFrame(() => {
        animationFrameId = null;
        measureActiveMatrixPanel();
      });
    };

    schedulePanelMeasurement();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(schedulePanelMeasurement);
    resizeObserver?.observe(activePanel);

    if (typeof window === "undefined") {
      return () => {
        resizeObserver?.disconnect();
      };
    }

    window.addEventListener("resize", schedulePanelMeasurement);
    return () => {
      if (animationFrameId !== null) {
        window.cancelAnimationFrame(animationFrameId);
      }
      resizeObserver?.disconnect();
      window.removeEventListener("resize", schedulePanelMeasurement);
    };
  }, [isInitialMatrixRevealActive, matrixPanel, measureActiveMatrixPanel]);

  useEffect(() => {
    return () => {
      if (matrixPanelWheelCooldownRef.current) {
        clearTimeout(matrixPanelWheelCooldownRef.current);
      }
    };
  }, []);

  const handleMatrixPanelPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "pen" && event.pointerType !== "mouse") {
        return;
      }
      if (!canSwitchMatrixPanels) return;

      matrixPanelDragStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        pointerId: event.pointerId,
      };
    },
    [canSwitchMatrixPanels]
  );

  const handleMatrixPanelPointerEnd = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const start = matrixPanelDragStartRef.current;
      if (!canSwitchMatrixPanels) {
        matrixPanelDragStartRef.current = null;
        return;
      }
      if (!start || start.pointerId !== event.pointerId) return;
      matrixPanelDragStartRef.current = null;

      const deltaX = event.clientX - start.x;
      const deltaY = event.clientY - start.y;
      const horizontalDistance = Math.abs(deltaX);

      if (
        horizontalDistance < 48 ||
        horizontalDistance < Math.abs(deltaY) * 1.35
      ) {
        return;
      }

      const nextPanelIndex = activeMatrixPanelIndex + (deltaX < 0 ? 1 : -1);
      const nextPanel = availableMatrixPanels[nextPanelIndex];
      if (nextPanel) {
        handleMatrixPanelChange(nextPanel);
      }
    },
    [
      activeMatrixPanelIndex,
      availableMatrixPanels,
      canSwitchMatrixPanels,
      handleMatrixPanelChange,
    ]
  );

  const resetMatrixPanelTouch = useCallback(() => {
    matrixPanelTouchRef.current = null;
    setMatrixPanelDragOffset(0);
  }, []);

  const handleMatrixPanelTouchStart = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (event.touches.length !== 1) {
        resetMatrixPanelTouch();
        return;
      }
      if (!canSwitchMatrixPanels) return;

      const touch = event.touches[0];
      matrixPanelTouchRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        deltaX: 0,
        deltaY: 0,
        axis: null,
        width: event.currentTarget.clientWidth,
      };
      setMatrixPanelDragOffset(0);
    },
    [canSwitchMatrixPanels, resetMatrixPanelTouch]
  );

  const handleMatrixPanelTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (!canSwitchMatrixPanels) return;

      const gesture = matrixPanelTouchRef.current;
      if (!gesture || event.touches.length !== 1) return;

      const touch = event.touches[0];
      const deltaX = touch.clientX - gesture.startX;
      const deltaY = touch.clientY - gesture.startY;
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);

      gesture.deltaX = deltaX;
      gesture.deltaY = deltaY;

      if (!gesture.axis) {
        if (absX > 12 && absX > absY * 1.15) {
          gesture.axis = "horizontal";
        } else if (absY > 12 && absY > absX * 1.15) {
          gesture.axis = "vertical";
        } else {
          return;
        }
      }

      if (gesture.axis !== "horizontal") return;

      if (event.cancelable) {
        event.preventDefault();
      }

      const width = gesture.width || event.currentTarget.clientWidth || 1;
      const baseTransform = -activeMatrixPanelIndex * width;
      const nextTransform = Math.max(
        -width,
        Math.min(0, baseTransform + deltaX)
      );
      setMatrixPanelDragOffset(nextTransform - baseTransform);
    },
    [activeMatrixPanelIndex, canSwitchMatrixPanels]
  );

  const handleMatrixPanelTouchEnd = useCallback(() => {
    const gesture = matrixPanelTouchRef.current;
    if (!canSwitchMatrixPanels) {
      matrixPanelTouchRef.current = null;
      setMatrixPanelDragOffset(0);
      return;
    }
    if (!gesture) return;

    matrixPanelTouchRef.current = null;
    setMatrixPanelDragOffset(0);

    if (gesture.axis !== "horizontal") return;

    const horizontalDistance = Math.abs(gesture.deltaX);
    const releaseThreshold = Math.min(45, Math.max(28, gesture.width * 0.2));
    if (
      horizontalDistance < releaseThreshold ||
      horizontalDistance < Math.abs(gesture.deltaY) * 1.15
    ) {
      return;
    }

    const nextPanelIndex =
      activeMatrixPanelIndex + (gesture.deltaX < 0 ? 1 : -1);
    const nextPanel = availableMatrixPanels[nextPanelIndex];
    if (nextPanel) {
      handleMatrixPanelChange(nextPanel);
    }
  }, [
    activeMatrixPanelIndex,
    availableMatrixPanels,
    canSwitchMatrixPanels,
    handleMatrixPanelChange,
  ]);

  const handleMatrixPanelWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      if (!canSwitchMatrixPanels) return;

      const horizontalDistance = Math.abs(event.deltaX);
      if (
        horizontalDistance < 28 ||
        horizontalDistance <= Math.abs(event.deltaY)
      ) {
        return;
      }

      const nextPanelIndex = activeMatrixPanelIndex + (event.deltaX < 0 ? 1 : -1);
      const nextPanel = availableMatrixPanels[nextPanelIndex];
      if (!nextPanel || nextPanel === matrixPanel || matrixPanelWheelLockedRef.current) {
        return;
      }

      event.preventDefault();
      matrixPanelWheelLockedRef.current = true;
      handleMatrixPanelChange(nextPanel);

      if (matrixPanelWheelCooldownRef.current) {
        clearTimeout(matrixPanelWheelCooldownRef.current);
      }
      matrixPanelWheelCooldownRef.current = setTimeout(() => {
        matrixPanelWheelLockedRef.current = false;
        matrixPanelWheelCooldownRef.current = null;
      }, 650);
    },
    [
      activeMatrixPanelIndex,
      availableMatrixPanels,
      canSwitchMatrixPanels,
      handleMatrixPanelChange,
      matrixPanel,
    ]
  );

  return (
    <section className="min-w-0">
      <div
        className="relative w-full overflow-hidden touch-pan-y transition-[height] duration-[300ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={
          !isInitialMatrixRevealActive && matrixPanelHeight
            ? { height: matrixPanelHeight }
            : undefined
        }
        onPointerDown={handleMatrixPanelPointerDown}
        onPointerUp={handleMatrixPanelPointerEnd}
        onTouchStart={handleMatrixPanelTouchStart}
        onTouchMove={handleMatrixPanelTouchMove}
        onTouchEnd={handleMatrixPanelTouchEnd}
        onTouchCancel={resetMatrixPanelTouch}
        onWheel={handleMatrixPanelWheel}
        onPointerCancel={() => {
          matrixPanelDragStartRef.current = null;
        }}
      >
        <div
          ref={matrixPanelViewportRef}
          className={cn(
            isInitialMatrixRevealActive ? "relative" : "absolute inset-0"
          )}
        >
          <div
            className={cn(
              "flex transition-transform duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              isInitialMatrixRevealActive ? "items-start" : "h-full"
            )}
            style={{
              transform: `translate3d(${matrixPanelTrackTransform}px, 0, 0)`,
              transitionDuration:
                !matrixPanelTransitionEnabled || matrixPanelDragOffset
                  ? "0ms"
                  : undefined,
              width: `${Math.max(1, availableMatrixPanels.length) * 100}%`,
            }}
          >
            {availableMatrixPanels.map((panel) => (
              <div
                key={panel}
                className={cn(
                  "shrink-0 overflow-hidden",
                  isInitialMatrixRevealActive ? null : "h-full"
                )}
                style={{
                  width: `${100 / Math.max(1, availableMatrixPanels.length)}%`,
                }}
              >
                {panel === "scheduled" ? (
                  <div
                    ref={scheduledPanelRef}
                    className="space-y-2 px-0.5 py-0.5"
                  >
                    {matrixScope === "pinned" &&
                    activeScheduledGroups.length === 0 ? (
                      <EmptyPanel label="No pinned Events yet." />
                    ) : (
                      activeScheduledGroups.map(({ group, items }, index) => (
                        <MatrixRevealGroupSection
                          key={group.key}
                          index={index}
                          collapsed={collapsedMatrixGroupKeys.has(group.key)}
                          onToggle={() => handleMatrixGroupToggle(group.key)}
                          label={
                            <MatrixGroupLabel
                              group={group}
                              matrixView={matrixView}
                              rightControls={
                                panel === activeMatrixPanel && index === 0
                                  ? matrixGridHeaderControls
                                  : undefined
                              }
                            />
                          }
                        >
                          <div
                            className={cn(
                              matrixLibraryGridClass,
                              isSmallCardDensity
                                ? "matrix-event-grid--small-cards"
                                : null
                            )}
                          >
                            {items.map((event) => (
                              <motion.div
                                key={event.instance.id}
                                layout="position"
                                transition={MATRIX_REORDER_LAYOUT_TRANSITION}
                                className="h-full min-w-0"
                              >
                                <ScheduledEventCard
                                  event={event}
                                  density={effectiveCardDensity}
                                  todoRowDensity={todoRowDensity}
                                  presentationMode={presentationMode}
                                  completingInstanceIds={
                                    completingScheduledEventIds
                                  }
                                  onComplete={onCompleteScheduledEvent}
                                  onOpenMealNutritionLog={onOpenMealNutritionLog}
                                  onOpenFitnessWorkout={onOpenFitnessWorkout}
                                  open={
                                    Boolean(event.goal?.id) &&
                                    openGoalId === event.goal?.id
                                  }
                                  onOpenChange={(nextOpen) =>
                                    setOpenGoalId(
                                      nextOpen && event.goal?.id
                                        ? event.goal.id
                                        : null
                                    )
                                  }
                                />
                              </motion.div>
                            ))}
                          </div>
                        </MatrixRevealGroupSection>
                      ))
                    )}
                  </div>
                ) : (
                  <div
                    ref={unscheduledPanelRef}
                    className="space-y-2 px-0.5 py-0.5"
                  >
                    {activeUnscheduledDueHabitGroups.map(
                      ({ group, items }, index) => (
                        <MatrixRevealGroupSection
                          key={group.key}
                          index={index}
                          collapsed={collapsedMatrixGroupKeys.has(group.key)}
                          onToggle={() => handleMatrixGroupToggle(group.key)}
                          label={
                            <MatrixGroupLabel
                              group={group}
                              matrixView={matrixView}
                              rightControls={
                                panel === activeMatrixPanel && index === 0
                                  ? matrixGridHeaderControls
                                  : undefined
                              }
                            />
                          }
                        >
                          <div
                            className={cn(
                              matrixLibraryGridClass,
                              isSmallCardDensity
                                ? "matrix-event-grid--small-cards"
                                : null
                            )}
                          >
                            {items.map((item) => (
                              <motion.div
                                key={item.id}
                                layout="position"
                                transition={MATRIX_REORDER_LAYOUT_TRANSITION}
                                className="h-full min-w-0"
                              >
                                {item.kind === "routine" ? (
                                  <MatrixRoutineCard
                                    routine={item.routine}
                                    density={effectiveCardDensity}
                                    todoRowDensity={todoRowDensity}
                                    presentationMode={presentationMode}
                                    onCompleteHabit={onCompleteDueHabit}
                                  />
                                ) : (
                                  <DueHabitCard
                                    habit={item.habit}
                                    density={effectiveCardDensity}
                                    todoRowDensity={todoRowDensity}
                                    presentationMode={presentationMode}
                                    completing={completingDueHabitIds.has(
                                      item.habit.id
                                    )}
                                    onComplete={onCompleteDueHabit}
                                    onOpenFitnessWorkout={onOpenDueFitnessWorkout}
                                  />
                                )}
                              </motion.div>
                            ))}
                          </div>
                        </MatrixRevealGroupSection>
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-center gap-1.5">
        {availableMatrixPanels.map((panel) => {
          const isActive = matrixPanel === panel;
          return (
            <button
              key={panel}
              type="button"
              aria-label={
                panel === "scheduled"
                  ? matrixScope === "pinned"
                    ? "Show pinned Events"
                    : "Show scheduled Events"
                  : "Show unscheduled due habits"
              }
              aria-current={isActive ? "true" : undefined}
              onClick={() => handleMatrixPanelChange(panel)}
              className={`h-1 rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isActive
                  ? "w-4 bg-zinc-500/75"
                  : "w-1 bg-zinc-700/70 hover:bg-zinc-600/80"
              }`}
            />
          );
        })}
      </div>
      {completedTodoCount > 0 ? (
        <div className="pt-1">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setAreCompletedTodosVisible((current) => !current);
            }}
            className="mx-auto block px-3 py-1 text-center text-xs font-medium text-white/38 outline-none transition hover:text-white/58 focus-visible:ring-2 focus-visible:ring-white/30"
          >
            {areCompletedTodosVisible ? "Hide completed" : "Show completed"}
          </button>
          <AnimatePresence initial={false}>
            {areCompletedTodosVisible ? (
              <motion.div
                key="matrix-completed-todos-rows"
                initial={
                  prefersReducedMotion ? false : { height: 0, opacity: 0 }
                }
                animate={{ height: "auto", opacity: 1 }}
                exit={
                  prefersReducedMotion ? undefined : { height: 0, opacity: 0 }
                }
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.22,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="overflow-hidden"
              >
                <div
                  className={cn(
                    "pt-1",
                    matrixLibraryGridClass,
                    isSmallCardDensity ? "matrix-event-grid--small-cards" : null
                  )}
                >
                  {completedScheduledItems.map(({ event }) => (
                    <motion.div
                      key={`scheduled:${event.instance.id}`}
                      layout="position"
                      transition={MATRIX_REORDER_LAYOUT_TRANSITION}
                      className="h-full min-w-0"
                    >
                      <ScheduledEventCard
                        event={event}
                        density={effectiveCardDensity}
                        todoRowDensity={todoRowDensity}
                        presentationMode={presentationMode}
                        completingInstanceIds={completingScheduledEventIds}
                        onComplete={onCompleteScheduledEvent}
                        onOpenMealNutritionLog={onOpenMealNutritionLog}
                        onOpenFitnessWorkout={onOpenFitnessWorkout}
                        open={
                          Boolean(event.goal?.id) &&
                          openGoalId === event.goal?.id
                        }
                        onOpenChange={(nextOpen) =>
                          setOpenGoalId(
                            nextOpen && event.goal?.id ? event.goal.id : null
                          )
                        }
                      />
                    </motion.div>
                  ))}
                  {completedDueItems.map(({ item }) => (
                    <motion.div
                      key={`due:${item.id}`}
                      layout="position"
                      transition={MATRIX_REORDER_LAYOUT_TRANSITION}
                      className="h-full min-w-0"
                    >
                      {item.kind === "routine" ? (
                        <MatrixRoutineCard
                          routine={item.routine}
                          density={effectiveCardDensity}
                          todoRowDensity={todoRowDensity}
                          presentationMode={presentationMode}
                          onCompleteHabit={onCompleteDueHabit}
                        />
                      ) : (
                        <DueHabitCard
                          habit={item.habit}
                          density={effectiveCardDensity}
                          todoRowDensity={todoRowDensity}
                          presentationMode={presentationMode}
                          completing={completingDueHabitIds.has(item.habit.id)}
                          onComplete={onCompleteDueHabit}
                          onOpenFitnessWorkout={onOpenDueFitnessWorkout}
                        />
                      )}
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      ) : null}
      <style jsx global>{`
        @media (max-width: 520px) {
          .matrix-event-grid--small-cards.goal-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 0.4rem;
            padding-left: 0;
            padding-right: 0;
          }
        }
      `}</style>
    </section>
  );
}

export function MatrixContent({
  variant = "page",
  initialCardDensity,
  todoRowDensity = "default",
  presentationMode = "default",
  settingsTriggerTarget,
}: {
  variant?: "page" | "sheet" | "dashboard";
  initialCardDensity?: MatrixCardDensity;
  todoRowDensity?: MatrixTodoRowDensity;
  presentationMode?: MatrixPresentationMode;
  settingsTriggerTarget?: HTMLElement | null;
} = {}) {
  const { user } = useAuth();
  const { localTimeZone } = useProfile();
  const timeZone = useMemo(
    () => normalizeTimeZone(localTimeZone ?? getBrowserTimeZone()),
    [localTimeZone]
  );
  const [creatorDayNow, setCreatorDayNow] = useState(() => new Date());
  const activeCreatorDay = useMemo(
    () => resolveMatrixCreatorDay(timeZone, creatorDayNow),
    [creatorDayNow, timeZone]
  );
  const [state, setState] = useState<MatrixState>(initialState);
  const [matrixView, setMatrixView] = useState<MatrixView>("monuments");
  const [dashboardCategory, setDashboardCategory] =
    useState<DashboardMatrixCategory>(DEFAULT_DASHBOARD_MATRIX_CATEGORY);
  const [dashboardPreferenceLoadedForUser, setDashboardPreferenceLoadedForUser] =
    useState<string | null | undefined>(undefined);
  const [dashboardGroupIndexes, setDashboardGroupIndexes] = useState<Record<string, number>>({});
  const [dashboardNow, setDashboardNow] = useState(() => new Date());
  const dashboardCarouselRef = useRef<HTMLDivElement | null>(null);
  const dashboardPreferenceReady =
    variant !== "dashboard" ||
    dashboardPreferenceLoadedForUser === (user?.id ?? null);
  const [matrixScope, setMatrixScope] = useState<MatrixScope>("scheduled");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [isMatrixTrayOpen, setIsMatrixTrayOpen] = useState(false);
  const [matrixTrayHeight, setMatrixTrayHeight] = useState(0);
  const [completingDueHabitIds, setCompletingDueHabitIds] = useState<
    Set<string>
  >(new Set());
  const [completingScheduledEventIds, setCompletingScheduledEventIds] =
    useState<Set<string>>(new Set());
  const [heldMatrixReorderItemIds, setHeldMatrixReorderItemIds] = useState<{
    scheduled: Set<string>;
    due: Set<string>;
  }>(() => ({
    scheduled: new Set(),
    due: new Set(),
  }));
  const [, setMatrixXpDiagnostics] = useState<
    Record<string, MatrixXpDiagnostic>
  >({});
  const [memoCompletionState, setMemoCompletionState] = useState<{
    habit: MatrixHabit;
    source: "scheduled" | "due";
    instanceId?: string;
    completedToday?: boolean;
    completionDate: string;
    xpSourceRect?: CreatorXpBurstRect | null;
    xpSourceOrigin?: CreatorXpBurstSourceOrigin;
  } | null>(null);
  const matrixTrayRef = useRef<HTMLDivElement | null>(null);
  const matrixStateRef = useRef<MatrixState>(initialState);
  const activeCreatorDayRef = useRef<CreatorDay>(activeCreatorDay);
  const matrixLoadRequestIdRef = useRef(0);
  const scheduledCompletionOverridesRef = useRef<
    Map<string, MatrixScheduledCompletionOverride>
  >(new Map());
  const dueHabitCompletionOverridesRef = useRef<
    Map<string, MatrixDueHabitCompletionOverride>
  >(new Map());
  const completingDueHabitIdsRef = useRef<Set<string>>(new Set());
  const pendingDueHabitCompletionKeysRef = useRef<Set<string>>(new Set());
  const pendingScheduledCompletionIdsRef = useRef<Set<string>>(new Set());
  const pendingInferredMealLogIdsRef = useRef<Set<string>>(new Set());
  const pendingInferredMealReleaseTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const pendingScheduledMealLogIdsRef = useRef<Set<string>>(new Set());
  const pendingScheduledMealReleaseTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const matrixReorderHoldTimeoutsRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const bypassMemoCaptureRef = useRef(false);

  const setMatrixXpDiagnostic = useCallback(
    (
      key: string,
      diagnostic: MatrixXpDiagnosticInput,
      result: MatrixXpResultStatus = diagnostic.result ?? "blocked"
    ) => {
      const nextDiagnostic: MatrixXpDiagnostic = {
        ...diagnostic,
        result,
      };
      setMatrixXpDiagnostics((current) => ({
        ...current,
        [key]: nextDiagnostic,
      }));
    },
    []
  );

  useEffect(() => {
    const { view: storedView, scope: storedScope } = readMatrixPreferences();
    if (storedView) {
      setMatrixView(storedView);
    }
    if (storedScope) {
      setMatrixScope(storedScope);
    }
  }, []);

  const handleMatrixViewChange = useCallback((view: MatrixView) => {
    setMatrixView(view);
    writeMatrixPreferences((currentPreferences) => ({
      ...currentPreferences,
      view,
    }));
  }, []);

  const handleMatrixScopeChange = useCallback((scope: MatrixScope) => {
    setMatrixScope(scope);
    writeMatrixPreferences((currentPreferences) => ({
      ...currentPreferences,
      scope,
    }));
  }, []);

  useEffect(() => {
    matrixStateRef.current = state;
  }, [state]);

  useEffect(() => {
    activeCreatorDayRef.current = activeCreatorDay;
  }, [activeCreatorDay]);

  const getMatrixReorderHoldTimerKey = useCallback(
    (scope: MatrixReorderHoldScope, itemId: string) => `${scope}:${itemId}`,
    []
  );

  const releaseMatrixReorderHold = useCallback(
    (scope: MatrixReorderHoldScope, itemIds: string[]) => {
      const uniqueItemIds = Array.from(new Set(itemIds.filter(Boolean)));
      if (!uniqueItemIds.length) return;

      for (const itemId of uniqueItemIds) {
        const timerKey = getMatrixReorderHoldTimerKey(scope, itemId);
        const timer = matrixReorderHoldTimeoutsRef.current.get(timerKey);
        if (timer) clearTimeout(timer);
        matrixReorderHoldTimeoutsRef.current.delete(timerKey);
      }

      setHeldMatrixReorderItemIds((current) => {
        const key = scope === "scheduled" ? "scheduled" : "due";
        const nextIds = new Set(current[key]);
        let changed = false;

        for (const itemId of uniqueItemIds) {
          if (nextIds.delete(itemId)) changed = true;
        }

        if (!changed) return current;
        return {
          ...current,
          [key]: nextIds,
        };
      });
    },
    [getMatrixReorderHoldTimerKey]
  );

  const holdMatrixReorderItems = useCallback(
    (scope: MatrixReorderHoldScope, itemIds: string[]) => {
      const uniqueItemIds = Array.from(new Set(itemIds.filter(Boolean)));
      if (!uniqueItemIds.length) return;

      setHeldMatrixReorderItemIds((current) => {
        const key = scope === "scheduled" ? "scheduled" : "due";
        const nextIds = new Set(current[key]);
        let changed = false;

        for (const itemId of uniqueItemIds) {
          if (!nextIds.has(itemId)) {
            nextIds.add(itemId);
            changed = true;
          }
        }

        if (!changed) return current;
        return {
          ...current,
          [key]: nextIds,
        };
      });

      for (const itemId of uniqueItemIds) {
        const timerKey = getMatrixReorderHoldTimerKey(scope, itemId);
        const existingTimer =
          matrixReorderHoldTimeoutsRef.current.get(timerKey);
        if (existingTimer) clearTimeout(existingTimer);

        const timer = setTimeout(() => {
          matrixReorderHoldTimeoutsRef.current.delete(timerKey);
          setHeldMatrixReorderItemIds((current) => {
            const key = scope === "scheduled" ? "scheduled" : "due";
            if (!current[key].has(itemId)) return current;

            const nextIds = new Set(current[key]);
            nextIds.delete(itemId);

            return {
              ...current,
              [key]: nextIds,
            };
          });
        }, MATRIX_COMPLETION_REORDER_HOLD_MS);

        matrixReorderHoldTimeoutsRef.current.set(timerKey, timer);
      }
    },
    [getMatrixReorderHoldTimerKey]
  );

  const getScheduledCompletionHoldIds = useCallback((instanceId: string) => {
    const currentState = matrixStateRef.current;
    const itemIds = new Set<string>();
    const groupSets = [
      currentState.eventGroups,
      currentState.skillEventGroups,
      currentState.blockEventGroups,
      currentState.typeEventGroups,
    ];

    for (const groups of groupSets) {
      for (const group of groups) {
        for (const event of group.items) {
          if (event.instance.id === instanceId) {
            itemIds.add(event.instance.id);
            continue;
          }

          if (
            event.routine?.habits.some(
              (habit) => habit.sourceInstance?.id === instanceId
            )
          ) {
            itemIds.add(event.instance.id);
            continue;
          }

          if (
            event.projectTasks.some(
              (task) => task.sourceInstance.id === instanceId
            )
          ) {
            itemIds.add(event.instance.id);
          }
        }
      }
    }

    return itemIds.size ? Array.from(itemIds) : [instanceId];
  }, []);

  const getDueCompletionHoldIds = useCallback((habitId: string) => {
    const currentState = matrixStateRef.current;
    const itemIds = new Set<string>();
    const groupSets = [
      currentState.unscheduledDueHabitGroups,
      currentState.skillUnscheduledDueHabitGroups,
      currentState.blockUnscheduledDueHabitGroups,
      currentState.typeUnscheduledDueHabitGroups,
    ];

    for (const groups of groupSets) {
      for (const group of groups) {
        for (const item of group.items) {
          if (item.kind === "habit" && item.habit.id === habitId) {
            itemIds.add(item.id);
            continue;
          }

          if (
            item.kind === "routine" &&
            item.routine.habits.some((habit) => habit.id === habitId)
          ) {
            itemIds.add(item.id);
          }
        }
      }
    }

    return itemIds.size ? Array.from(itemIds) : [habitId];
  }, []);

  const applyScheduledCompletionOverride = useCallback(
    (instanceId: string, override: MatrixScheduledCompletionOverride) => {
      const overrides = new Map<string, MatrixScheduledCompletionOverride>([
        [instanceId, override],
      ]);

      setState((current) => ({
        ...current,
        eventGroups: current.eventGroups.map((group) => ({
          ...group,
          items: applyMatrixScheduledCompletionOverridesToEvents(
            group.items,
            overrides
          ),
        })),
        skillEventGroups: current.skillEventGroups.map((group) => ({
          ...group,
          items: applyMatrixScheduledCompletionOverridesToEvents(
            group.items,
            overrides
          ),
        })),
        blockEventGroups: current.blockEventGroups.map((group) => ({
          ...group,
          items: applyMatrixScheduledCompletionOverridesToEvents(
            group.items,
            overrides
          ),
        })),
        typeEventGroups: current.typeEventGroups.map((group) => ({
          ...group,
          items: applyMatrixScheduledCompletionOverridesToEvents(
            group.items,
            overrides
          ),
        })),
      }));
    },
    []
  );

  const getDueOccurrenceIdentity = useCallback(
    (habitId: string, dayKey: string): MatrixDueOccurrenceIdentity => {
      const legacyAwardKeyBase = `habit:${habitId}:${dayKey}`;
      const currentState = matrixStateRef.current;
      const groupSets = [
        currentState.unscheduledDueHabitGroups,
        currentState.skillUnscheduledDueHabitGroups,
        currentState.blockUnscheduledDueHabitGroups,
        currentState.typeUnscheduledDueHabitGroups,
      ];

      let standaloneCardId: string | null = null;
      for (const groups of groupSets) {
        for (const group of groups) {
          for (const item of group.items) {
            if (item.kind === "habit" && item.habit.id === habitId) {
              standaloneCardId = item.id;
              continue;
            }

            if (item.kind !== "routine") continue;
            const routineHabit = item.routine.habits.find(
              (habit) => habit.id === habitId || habit.sourceHabit.id === habitId
            );
            if (!routineHabit) continue;

            const routineId = item.routine.id;
            const routineChildId = routineHabit.id || habitId;
            const routinePosition =
              typeof routineHabit.routinePosition === "number" &&
              Number.isFinite(routineHabit.routinePosition)
                ? routineHabit.routinePosition
                : null;
            const positionPart =
              routinePosition === null ? "" : `:pos:${routinePosition}`;
            const awardKeyBase = `matrix_due:routine:${routineId}:habit:${habitId}:day:${dayKey}:child:${routineChildId}${positionPart}`;

            return {
              awardKeyBase,
              legacyAwardKeyBase,
              completionKey: awardKeyBase,
              displayKind: "ROUTINE_HABIT",
              path: `routine:${routineId}/child:${routineChildId}`,
              routineId,
              routineChildId,
              routinePosition,
            };
          }
        }
      }

      const cardId = standaloneCardId ?? habitId;
      const awardKeyBase = `matrix_due:habit:${habitId}:day:${dayKey}:card:${cardId}`;
      return {
        awardKeyBase,
        legacyAwardKeyBase,
        completionKey: awardKeyBase,
        displayKind: "HABIT",
        path: `due:${cardId}`,
        routineId: null,
        routineChildId: null,
        routinePosition: null,
      };
    },
    []
  );

  const buildScheduledXpDiagnostic = useCallback(
    (
      event: MatrixEvent | null,
      path: string,
      reason?: string | null
    ): MatrixXpDiagnosticInput => {
      const sourceType =
        event?.instance.source_type?.trim().toUpperCase() || "UNKNOWN";
      const displayKind = event?.routine
        ? "ROUTINE"
        : event?.goal
          ? "PROJECT"
          : event?.habit
            ? "HABIT"
            : sourceType;

      return {
        matrixKind: "scheduled",
        displayKind,
        xpSourceType: sourceType,
        sourceId: event?.instance.source_id?.trim() || null,
        scheduleInstanceId: event?.instance.id ?? null,
        skillId: event?.skillIds[0] ?? null,
        path,
        reason,
      };
    },
    []
  );

  const buildDueHabitXpDiagnostic = useCallback(
    (
      habit: MatrixHabit | null,
      path: string,
      reason?: string | null,
      occurrence?: MatrixDueOccurrenceIdentity | null,
      completionPersisted?: boolean | null
    ): MatrixXpDiagnosticInput => ({
      matrixKind: "unscheduled due",
      displayKind: occurrence?.displayKind ?? "HABIT",
      xpSourceType: "HABIT",
      sourceId: habit?.id ?? null,
      scheduleInstanceId: null,
      skillId: habit?.skillIds[0] ?? null,
      awardKeyBase: occurrence?.awardKeyBase ?? null,
      legacyAwardKeyBase: occurrence?.legacyAwardKeyBase ?? null,
      completionKey: occurrence?.completionKey ?? null,
      completionPersisted: completionPersisted ?? null,
      path: occurrence?.path ?? path,
      reason,
    }),
    []
  );

  const reverseMatrixXpOccurrence = useCallback(
    async (
      occurrenceStem: string,
      legacyOccurrenceStems: string[] = []
    ): Promise<MatrixXpReverseOutcome> => {
      try {
        const response = await fetch("/api/xp/reverse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            occurrenceStem,
            legacyOccurrenceStems,
          }),
        });
        if (!response.ok) {
          const responseText = await response.text();
          return {
            ok: false,
            status: "failed",
            reversed: 0,
            alreadyReversed: 0,
            activePositivesFound: 0,
            insertedReversalKeys: [],
            reason: responseText || "XP reverse request failed",
          };
        }

        const result = (await response.json().catch(() => null)) as {
          reversed?: number;
          alreadyReversed?: number;
          activePositivesFound?: number;
          insertedReversalKeys?: string[];
        } | null;
        return {
          ok: true,
          status: (result?.reversed ?? 0) > 0 ? "reversed" : "deduped",
          reversed: result?.reversed ?? 0,
          alreadyReversed: result?.alreadyReversed ?? 0,
          activePositivesFound: result?.activePositivesFound ?? 0,
          insertedReversalKeys: result?.insertedReversalKeys ?? [],
        };
      } catch (error) {
        return {
          ok: false,
          status: "failed",
          reversed: 0,
          alreadyReversed: 0,
          activePositivesFound: 0,
          insertedReversalKeys: [],
          reason:
            error instanceof Error ? error.message : "XP reverse request failed",
        };
      }
    },
    []
  );

  useEffect(() => {
    const holdTimeouts = matrixReorderHoldTimeoutsRef.current;
    const inferredMealReleaseTimers = pendingInferredMealReleaseTimersRef.current;
    const scheduledMealReleaseTimers = pendingScheduledMealReleaseTimersRef.current;
    return () => {
      for (const timer of holdTimeouts.values()) {
        clearTimeout(timer);
      }
      holdTimeouts.clear();
      for (const timer of inferredMealReleaseTimers.values()) {
        clearTimeout(timer);
      }
      inferredMealReleaseTimers.clear();
      for (const timer of scheduledMealReleaseTimers.values()) {
        clearTimeout(timer);
      }
      scheduledMealReleaseTimers.clear();
    };
  }, []);

  const dispatchMatrixScheduledXpReward = useCallback(
    async (
      event: MatrixEvent | null,
      completedAt: string,
      sourceRect?: CreatorXpBurstRect | null,
      sourceOrigin?: CreatorXpBurstSourceOrigin
    ): Promise<MatrixXpAwardOutcome> => {
      if (!event) {
        return {
          ok: false,
          status: "blocked",
          reason: "Missing Matrix event",
        };
      }

      const sourceType = event.instance.source_type;
      const isTask = sourceType === "TASK";
      const isProject = sourceType === "PROJECT" || Boolean(event.goal);
      const isHabit = sourceType === "HABIT" || Boolean(event.habit);
      const isEvent = sourceType === "EVENT";
      if (!isTask && !isProject && !isHabit && !isEvent) {
        return {
          ok: false,
          status: "blocked",
          reason: `${sourceType ?? "UNKNOWN"} has no XP source type`,
        };
      }
      if (!event.instance.source_id?.trim()) {
        return {
          ok: false,
          status: "blocked",
          reason: "Missing source id",
        };
      }

      const awardKind = getMatrixScheduledXpKind(event);
      if (!awardKind) {
        return {
          ok: false,
          status: "blocked",
          reason: `${sourceType ?? "UNKNOWN"} has no XP source type`,
        };
      }
      const surgeSourceType = isTask
        ? "TASK"
        : isProject
          ? "PROJECT"
          : isHabit
            ? "HABIT"
            : "EVENT";
      const amount = isTask
        ? MATRIX_XP_AWARD_AMOUNTS.TASK
        : isProject
          ? MATRIX_XP_AWARD_AMOUNTS.PROJECT
          : isHabit
            ? MATRIX_XP_AWARD_AMOUNTS.HABIT
            : MATRIX_XP_AWARD_AMOUNTS.EVENT;
      const uniqueSkillIds = Array.from(
        new Set(
          event.skillIds.filter(
            (skillId): skillId is string =>
              typeof skillId === "string" && skillId.length > 0
          )
        )
      );
      if (uniqueSkillIds.length === 0) {
        return {
          ok: false,
          status: "blocked",
          reason: `${surgeSourceType} has no skill context`,
        };
      }
      const monumentIds =
        event.monumentId && event.monumentId.length > 0
          ? [event.monumentId]
          : [];
      const durationMin =
        typeof event.instance.duration_min === "number" &&
        Number.isFinite(event.instance.duration_min)
          ? Math.max(0, Math.round(event.instance.duration_min))
          : null;
      const occurrenceStem = buildMatrixScheduledOccurrenceStem(
        event.instance.id,
        awardKind
      );
      const legacyOccurrenceStems =
        buildMatrixScheduledLegacyOccurrenceStems(event);

      const body: Record<string, unknown> = {
        scheduleInstanceId: event.instance.id,
        kind: awardKind,
        amount,
        awardKeyBase: occurrenceStem,
        reversible: {
          occurrenceStem,
          legacyOccurrenceStems,
        },
        source: "matrix",
        completion: {
          action: "complete",
          sourceType: surgeSourceType,
          sourceId: event.instance.source_id,
          completedAt,
          scheduleInstanceId: event.instance.id,
          wasScheduled: true,
          durationMin,
          timeZone,
        },
      };
      if (uniqueSkillIds.length > 0) {
        body.skillIds = uniqueSkillIds;
      }
      if (monumentIds.length > 0) {
        body.monumentIds = monumentIds;
      }

      try {
        const response = await fetch("/api/xp/award", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const responseText = await response.text();
          console.error(
            "Failed to award XP for Matrix scheduled completion",
            responseText
          );
          return {
            ok: false,
            status: "failed",
            reason: responseText || "XP award request failed",
          };
        }

        const result = (await response.json().catch(() => null)) as {
          inserted?: number;
          deduped?: boolean;
          skipped?: boolean;
          reason?: string;
          awardKeyBase?: string;
          activePositiveCount?: number;
          alreadyReversedCount?: number;
          surge?: Parameters<typeof dispatchCreatorXpRewardVisual>[0]["surge"];
        } | null;
        if (!result || (result.inserted ?? 0) <= 0) {
          if (isEvent && result?.reason) {
            dispatchCreatorXpBurstStatus(result.reason);
          }
          return {
            ok: false,
            status: result?.deduped
              ? "deduped"
              : result?.skipped
                ? "blocked"
                : "failed",
            inserted: false,
            awardKeyBase: occurrenceStem,
            activePositiveCount: result?.activePositiveCount ?? null,
            cycleAwardKeyBase: result?.awardKeyBase ?? null,
            reason:
              result?.reason ??
              (result?.deduped
                ? "XP award already exists"
                : "XP award inserted no rows"),
          };
        }

        const surge = result.surge ?? null;
        if (!surge) {
          return {
            ok: false,
            status: "blocked",
            inserted: true,
            reason: "XP award returned no surge payload",
          };
        }
        dispatchCreatorXpBurstStatus("XP: matrix visual helper");
        dispatchCreatorXpRewardVisual({
          surge,
          scheduleInstanceId: event.instance.id,
          completedAt,
          sourceRect,
          sourceOrigin,
          amount,
          kind: "schedule_instance_complete",
          burstId: `matrix:${event.instance.id}:${completedAt}`,
          topOffsetPx: 72,
        });
        return {
          ok: true,
          status: "inserted",
          inserted: true,
          awardKeyBase: occurrenceStem,
          cycleAwardKeyBase: result.awardKeyBase ?? occurrenceStem,
          activePositiveCount: result.activePositiveCount ?? null,
        };
      } catch (error) {
        console.error("Failed to award XP for Matrix scheduled completion", error);
        return {
          ok: false,
          status: "failed",
          inserted: false,
          reason:
            error instanceof Error
              ? error.message
              : "Failed to award XP for Matrix scheduled completion",
        };
      }
    },
    [timeZone]
  );

  const commitScheduledEventCompletion = useCallback(
    async (
      instanceId: string,
      nextStatus: ScheduleInstance["status"],
      options?: MatrixScheduledCompletionOptions
    ) => {
      if (!user?.id) {
        void hapticWarningPattern();
        return false;
      }

      const supabase = getSupabaseBrowser();
      if (!supabase) {
        console.error("Supabase client is not available.");
        void hapticWarningPattern();
        return false;
      }

      if (pendingScheduledCompletionIdsRef.current.has(instanceId)) {
        void hapticWarningPattern();
        return false;
      }
      pendingScheduledCompletionIdsRef.current.add(instanceId);
      setCompletingScheduledEventIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.add(instanceId);
        return nextIds;
      });

      let rollbackScheduledCompletionState: (() => void) | null = null;
      try {
        const persistedStatus =
          nextStatus === "completed" ? "completed" : "scheduled";
        const eventBeforeCompletion = findMatrixEventInState(
          matrixStateRef.current,
          instanceId
        );
        const scheduledDiagnosticKeys = getScheduledCompletionHoldIds(instanceId).map(
          (itemId) => getMatrixXpDiagnosticKey("scheduled", itemId)
        );
        if (!scheduledDiagnosticKeys.includes(getMatrixXpDiagnosticKey("scheduled", instanceId))) {
          scheduledDiagnosticKeys.push(getMatrixXpDiagnosticKey("scheduled", instanceId));
        }
        const setScheduledDiagnostics = (
          diagnostic: MatrixXpDiagnosticInput,
          status: MatrixXpResultStatus
        ) => {
          for (const key of scheduledDiagnosticKeys) {
            setMatrixXpDiagnostic(key, diagnostic, status);
          }
        };
        if (
          persistedStatus === "completed" &&
          (!eventBeforeCompletion?.instance.source_id?.trim() ||
            !eventBeforeCompletion.skillIds.length)
        ) {
          const reason = !eventBeforeCompletion?.instance.source_id?.trim()
            ? "Missing source id"
            : eventBeforeCompletion?.routine
              ? "Routine has no XP source type"
              : `${(eventBeforeCompletion?.instance.source_type ?? "UNKNOWN").toUpperCase()} has no skill context`;
          setScheduledDiagnostics(
            buildScheduledXpDiagnostic(
              eventBeforeCompletion,
              "schedule-instance xp",
              reason
            ),
            "blocked"
          );
          void hapticWarningPattern();
          return false;
        }
        if (
          persistedStatus === "completed" &&
          options?.hapticOnComplete !== false
        ) {
          void hapticMediumImpact();
        }

        const scheduledXpKind = getMatrixScheduledXpKind(eventBeforeCompletion);
        const scheduledOccurrenceStem =
          scheduledXpKind && eventBeforeCompletion
            ? buildMatrixScheduledOccurrenceStem(instanceId, scheduledXpKind)
            : null;
        const scheduledLegacyOccurrenceStems =
          buildMatrixScheduledLegacyOccurrenceStems(eventBeforeCompletion);
        const completedAt =
          persistedStatus === "completed" ? new Date().toISOString() : null;
        const previousStatus =
          eventBeforeCompletion?.instance.status === "completed" ||
          eventBeforeCompletion?.instance.status === "canceled"
            ? eventBeforeCompletion.instance.status
            : "scheduled";
        const previousCompletedAt =
          eventBeforeCompletion?.instance.completed_at ?? null;
        const heldItemIds = getScheduledCompletionHoldIds(instanceId);
        const nextCompletionOverride: MatrixScheduledCompletionOverride = {
          status: persistedStatus,
          completedAt,
        };
        rollbackScheduledCompletionState = () => {
          scheduledCompletionOverridesRef.current.delete(instanceId);
          applyScheduledCompletionOverride(instanceId, {
            status: previousStatus,
            completedAt: previousCompletedAt,
          });
          if (previousStatus === "completed") {
            holdMatrixReorderItems("scheduled", heldItemIds);
          } else {
            releaseMatrixReorderHold("scheduled", heldItemIds);
          }
        };

        scheduledCompletionOverridesRef.current.set(
          instanceId,
          nextCompletionOverride
        );
        applyScheduledCompletionOverride(instanceId, nextCompletionOverride);
        if (persistedStatus === "completed") {
          holdMatrixReorderItems("scheduled", heldItemIds);
        } else {
          releaseMatrixReorderHold("scheduled", heldItemIds);
        }

        let repairResult: MatrixXpReverseOutcome | null = null;
        if (persistedStatus === "completed" && scheduledOccurrenceStem) {
          repairResult = await reverseMatrixXpOccurrence(
            scheduledOccurrenceStem,
            scheduledLegacyOccurrenceStems
          );
          if (!repairResult.ok) {
            setScheduledDiagnostics(
              {
                ...buildScheduledXpDiagnostic(
                  eventBeforeCompletion,
                  "schedule-instance xp repair",
                  repairResult.reason
                ),
                awardKeyBase: scheduledOccurrenceStem,
                legacyAwardKeyBase: scheduledLegacyOccurrenceStems[0] ?? null,
                activePositiveCount: repairResult.activePositivesFound,
                reversedCount: repairResult.reversed,
              },
              "failed"
            );
            rollbackScheduledCompletionState();
            void hapticWarningPattern();
            return false;
          }
        }
        const result = await updateInstanceStatus(
          instanceId,
          persistedStatus,
          persistedStatus === "completed" && completedAt
            ? { completedAtUTC: completedAt }
            : undefined,
          supabase as unknown as Parameters<typeof updateInstanceStatus>[3]
        );

        if (result.error) {
          console.error("Failed to toggle scheduled Matrix Event", result.error);
          rollbackScheduledCompletionState();
          void hapticErrorPattern();
          return false;
        }

        if (persistedStatus === "completed" && completedAt) {
          const habitCompletionResult =
            await recordMatrixScheduledHabitCompletion({
              instance: eventBeforeCompletion?.instance ?? null,
              nextStatus: persistedStatus,
              completedAt,
              timeZone,
            });
          if (!habitCompletionResult.ok) {
            console.error(
              "Failed to persist Matrix scheduled Habit completion",
              habitCompletionResult.reason
            );
            const rollback = await updateInstanceStatus(
              instanceId,
              previousStatus,
              previousStatus === "completed"
                ? {
                    completedAtUTC:
                      previousCompletedAt ?? new Date().toISOString(),
                  }
                : undefined,
              supabase as unknown as Parameters<typeof updateInstanceStatus>[3]
            );
            if (rollback.error) {
              console.error(
                "Failed to rollback scheduled Matrix Habit completion",
                rollback.error
              );
            }
            rollbackScheduledCompletionState();
            void hapticWarningPattern();
            return false;
          }

          dispatchCreatorXpBurstStatus("XP: matrix completion");
          const xpResult = await dispatchMatrixScheduledXpReward(
            eventBeforeCompletion,
            completedAt,
            options?.xpSourceRect ?? null,
            options?.xpSourceOrigin
          );
          setScheduledDiagnostics(
            {
              ...buildScheduledXpDiagnostic(
                eventBeforeCompletion,
                "schedule-instance xp",
                xpResult.reason
              ),
              awardKeyBase: scheduledOccurrenceStem,
              legacyAwardKeyBase: scheduledLegacyOccurrenceStems[0] ?? null,
              activePositiveCount:
                xpResult.activePositiveCount ??
                repairResult?.activePositivesFound ??
                null,
              repairedCount: repairResult?.reversed ?? null,
              cycleAwardKeyBase: xpResult.cycleAwardKeyBase ?? null,
            },
            xpResult.status
          );
          const shouldRollbackCompletion =
            !xpResult.ok &&
            xpResult.status !== "deduped" &&
            xpResult.inserted !== true;
          if (shouldRollbackCompletion) {
            const rollback = await updateInstanceStatus(
              instanceId,
              "scheduled",
              undefined,
              supabase as unknown as Parameters<typeof updateInstanceStatus>[3]
            );
            if (rollback.error) {
              console.error(
                "Failed to rollback scheduled Matrix completion after XP failure",
                rollback.error
              );
            }
            rollbackScheduledCompletionState();
            void hapticWarningPattern();
            return false;
          }
        } else if (persistedStatus !== "completed" && scheduledOccurrenceStem) {
          const reverseResult = await reverseMatrixXpOccurrence(
            scheduledOccurrenceStem,
            scheduledLegacyOccurrenceStems
          );
          setScheduledDiagnostics(
            {
              ...buildScheduledXpDiagnostic(
                eventBeforeCompletion,
                "schedule-instance xp reverse",
                reverseResult.reason
              ),
              awardKeyBase: scheduledOccurrenceStem,
              legacyAwardKeyBase: scheduledLegacyOccurrenceStems[0] ?? null,
              activePositiveCount: reverseResult.activePositivesFound,
              reversedCount: reverseResult.reversed,
            },
            reverseResult.status
          );
          if (!reverseResult.ok) {
            const rollback = await updateInstanceStatus(
              instanceId,
              "completed",
              {
                completedAtUTC:
                  eventBeforeCompletion?.instance.completed_at ??
                  new Date().toISOString(),
              },
              supabase as unknown as Parameters<typeof updateInstanceStatus>[3]
            );
            if (rollback.error) {
              console.error(
                "Failed to rollback scheduled Matrix undo after XP reverse failure",
                rollback.error
              );
            }
            rollbackScheduledCompletionState();
            void hapticWarningPattern();
            return false;
          }
        }

        const updateScheduledEventGroups = (
          groups: MonumentGroup<MatrixEvent>[]
        ) =>
          groups.map((group) => ({
            ...group,
            items: group.items.map((event) => {
              const nextEvent =
                event.instance.id === instanceId
                  ? {
                      ...event,
                      instance: {
                        ...event.instance,
                        status: persistedStatus,
                        completed_at: completedAt,
                      },
                    }
                  : event;

              const nextProjectTasks = nextEvent.projectTasks.map((task) => {
                if (task.sourceInstance.id !== instanceId) return task;

                const sourceInstance = {
                  ...task.sourceInstance,
                  status: persistedStatus,
                  completed_at: completedAt,
                };

                return {
                  ...task,
                  completed: persistedStatus === "completed",
                  sourceInstance,
                };
              });
              const projectTasksChanged = nextProjectTasks.some(
                (task, index) => task !== nextEvent.projectTasks[index]
              );
              const nextEventWithProjectTasks = projectTasksChanged
                ? {
                    ...nextEvent,
                    instance: {
                      ...nextEvent.instance,
                      status: nextProjectTasks.every((task) => task.completed)
                        ? "completed"
                        : "scheduled",
                      completed_at: nextProjectTasks.every((task) => task.completed)
                        ? (nextProjectTasks
                            .map((task) => task.sourceInstance.completed_at)
                            .filter((value): value is string => Boolean(value))
                            .sort()
                            .at(-1) ?? null)
                        : null,
                    },
                    projectTasks: nextProjectTasks,
                  }
                : nextEvent;

              if (!nextEventWithProjectTasks.routine) return nextEventWithProjectTasks;

              const nextHabits = nextEventWithProjectTasks.routine.habits.map((habit) => {
                if (habit.sourceInstance?.id !== instanceId) return habit;

                const sourceInstance = {
                  ...habit.sourceInstance,
                  status: persistedStatus,
                  completed_at: completedAt,
                };

                return {
                  ...habit,
                  dueLabel: getMatrixScheduledHabitLabel(nextStatus),
                  completed: isMatrixScheduledRoutineHabitCompleted({
                    sourceInstance,
                  }),
                  sourceInstance,
                };
              });

              return {
                ...nextEventWithProjectTasks,
                routine: {
                  ...nextEventWithProjectTasks.routine,
                  habits: nextHabits,
                  completed: isMatrixScheduledRoutineCompleted(nextHabits),
                },
              };
            }),
          }));

        setState((current) => ({
          ...current,
          eventGroups: updateScheduledEventGroups(current.eventGroups),
          skillEventGroups: updateScheduledEventGroups(
            current.skillEventGroups
          ),
          blockEventGroups: updateScheduledEventGroups(
            current.blockEventGroups
          ),
          typeEventGroups: updateScheduledEventGroups(
            current.typeEventGroups
          ),
        }));

        return true;
      } catch (error) {
        console.error("Failed to toggle scheduled Matrix Event", error);
        rollbackScheduledCompletionState?.();
        void hapticErrorPattern();
        return false;
      } finally {
        pendingScheduledCompletionIdsRef.current.delete(instanceId);
        setCompletingScheduledEventIds((currentIds) => {
          if (!currentIds.has(instanceId)) return currentIds;
          const nextIds = new Set(currentIds);
          nextIds.delete(instanceId);
          return nextIds;
        });
      }
    },
    [
      applyScheduledCompletionOverride,
      getScheduledCompletionHoldIds,
      buildScheduledXpDiagnostic,
      dispatchMatrixScheduledXpReward,
      holdMatrixReorderItems,
      releaseMatrixReorderHold,
      reverseMatrixXpOccurrence,
      setMatrixXpDiagnostic,
      timeZone,
      user?.id,
    ]
  );

  const findMatrixHabit = useCallback(
    (habitId: string): MatrixHabit | null => {
      const groupSets = [
        state.unscheduledDueHabitGroups,
        state.skillUnscheduledDueHabitGroups,
        state.blockUnscheduledDueHabitGroups,
        state.typeUnscheduledDueHabitGroups,
      ];
      for (const groups of groupSets) {
        for (const group of groups) {
          for (const item of group.items) {
            if (item.kind === "habit" && item.habit.id === habitId) {
              return item.habit;
            }

            if (item.kind === "routine") {
              const habit = item.routine.habits.find(
                (routineHabit) => routineHabit.id === habitId
              );
              if (habit) return habit.sourceHabit;
            }
          }
        }
      }
      const eventGroupSets = [
        state.eventGroups,
        state.skillEventGroups,
        state.blockEventGroups,
        state.typeEventGroups,
      ];
      for (const groups of eventGroupSets) {
        for (const group of groups) {
          for (const event of group.items) {
            if (event.habit?.id === habitId) return event.habit;

            const routineHabit = event.routine?.habits.find(
              (habit) => habit.id === habitId
            );
            if (routineHabit) return routineHabit.sourceHabit;
          }
        }
      }
      return null;
    },
    [
      state.blockEventGroups,
      state.blockUnscheduledDueHabitGroups,
      state.eventGroups,
      state.skillEventGroups,
      state.skillUnscheduledDueHabitGroups,
      state.typeEventGroups,
      state.typeUnscheduledDueHabitGroups,
      state.unscheduledDueHabitGroups,
    ]
  );

  const findMatrixEvent = useCallback(
    (instanceId: string): MatrixEvent | null => {
      const groupSets = [
        state.eventGroups,
        state.skillEventGroups,
        state.blockEventGroups,
        state.typeEventGroups,
      ];
      for (const groups of groupSets) {
        for (const group of groups) {
          for (const event of group.items) {
            if (event.instance.id === instanceId) return event;

            const routineHabit = event.routine?.habits.find(
              (habit) => habit.sourceInstance?.id === instanceId
            );
            if (routineHabit?.sourceInstance) {
              return {
                instance: routineHabit.sourceInstance,
                title: routineHabit.sourceHabit.name,
                monumentId: routineHabit.sourceHabit.monumentId,
                skillIds: routineHabit.sourceHabit.skillIds,
                skillResolverSource: routineHabit.sourceHabit.skillIds.length
                  ? "habit.skill_id"
                  : null,
                glyph: routineHabit.sourceHabit.glyph,
                goal: null,
                habit: routineHabit.sourceHabit,
                routine: null,
                projectTasks: [],
                inferredMeal: null,
                scheduledMeal: null,
              };
            }

            const projectTask = event.projectTasks.find(
              (task) => task.sourceInstance.id === instanceId
            );
            if (projectTask) {
              return {
                instance: projectTask.sourceInstance,
                title: projectTask.name,
                subtitle: event.title,
                monumentId: event.monumentId,
                skillIds: projectTask.skillId ? [projectTask.skillId] : event.skillIds,
                skillResolverSource: projectTask.skillId ? "task.skill_id" : null,
                glyph: projectTask.skillIcon ?? event.glyph,
                goal: null,
                habit: null,
                routine: null,
                projectTasks: [],
                inferredMeal: null,
                scheduledMeal: null,
              };
            }
          }
        }
      }
      return null;
    },
    [
      state.blockEventGroups,
      state.eventGroups,
      state.skillEventGroups,
      state.typeEventGroups,
    ]
  );

  const markInferredMealEventCompleted = useCallback(
    ({
      syntheticEventId,
      completedAt,
      mealId,
    }: {
      syntheticEventId: string;
      completedAt: string | null;
      mealId: string | null;
    }) => {
      const updateScheduledEventGroups = (
        groups: MonumentGroup<MatrixEvent>[]
      ) =>
        groups.map((group) => ({
          ...group,
          items: group.items.map((event) => {
            if (event.instance.id !== syntheticEventId || !event.inferredMeal) {
              return event;
            }

            return {
              ...event,
              instance: {
                ...event.instance,
                status: "completed",
                completed_at: completedAt,
              },
              inferredMeal: {
                ...event.inferredMeal,
                completed: true,
                completedAt,
                completedMealId: mealId,
              },
            };
          }),
        }));

      setState((current) => ({
        ...current,
        eventGroups: updateScheduledEventGroups(current.eventGroups),
        skillEventGroups: updateScheduledEventGroups(current.skillEventGroups),
        blockEventGroups: updateScheduledEventGroups(current.blockEventGroups),
        typeEventGroups: updateScheduledEventGroups(current.typeEventGroups),
      }));
    },
    []
  );

  const openInferredMealNutritionLog = useCallback(
    (event: MatrixEvent) => {
      const inferredMeal = event.inferredMeal;
      if (!inferredMeal || inferredMeal.completed) {
        void hapticWarningPattern();
        return;
      }

      const syntheticEventId = inferredMeal.syntheticEventId;
      if (
        !claimMatrixInferredMealLogOpen(
          pendingInferredMealLogIdsRef.current,
          syntheticEventId
        )
      ) {
        void hapticWarningPattern();
        return;
      }

      const existingTimer =
        pendingInferredMealReleaseTimersRef.current.get(syntheticEventId);
      if (existingTimer) clearTimeout(existingTimer);
      pendingInferredMealReleaseTimersRef.current.set(
        syntheticEventId,
        setTimeout(() => {
          releaseMatrixInferredMealLogOpen(
            pendingInferredMealLogIdsRef.current,
            syntheticEventId
          );
          pendingInferredMealReleaseTimersRef.current.delete(syntheticEventId);
        }, 30_000)
      );

      dispatchOpenNutritionLogEvent(
        buildMatrixInferredMealNutritionLogContext({
          inferredMeal,
          timeZone,
        })
      );
    },
    [timeZone]
  );

  const openScheduledMealNutritionLog = useCallback(
    (event: MatrixEvent) => {
      const scheduledMeal = event.scheduledMeal;
      if (!scheduledMeal || isMatrixEventCompleted(event)) {
        void hapticWarningPattern();
        return;
      }

      const scheduleInstanceId = scheduledMeal.scheduleInstanceId;
      if (
        !claimMatrixInferredMealLogOpen(
          pendingScheduledMealLogIdsRef.current,
          scheduleInstanceId
        )
      ) {
        void hapticWarningPattern();
        return;
      }

      const existingTimer =
        pendingScheduledMealReleaseTimersRef.current.get(scheduleInstanceId);
      if (existingTimer) clearTimeout(existingTimer);
      pendingScheduledMealReleaseTimersRef.current.set(
        scheduleInstanceId,
        setTimeout(() => {
          releaseMatrixInferredMealLogOpen(
            pendingScheduledMealLogIdsRef.current,
            scheduleInstanceId
          );
          pendingScheduledMealReleaseTimersRef.current.delete(scheduleInstanceId);
        }, 30_000)
      );

      dispatchOpenNutritionLogEvent(
        buildMatrixScheduledMealNutritionLogContext({
          meal: scheduledMeal,
          timeZone,
        })
      );
    },
    [timeZone]
  );

  const openMealNutritionLog = useCallback(
    (event: MatrixEvent) => {
      if (event.inferredMeal) {
        openInferredMealNutritionLog(event);
        return;
      }
      if (event.scheduledMeal) {
        openScheduledMealNutritionLog(event);
        return;
      }
      void hapticWarningPattern();
    },
    [openInferredMealNutritionLog, openScheduledMealNutritionLog]
  );

  const openFitnessWorkout = useCallback((event: MatrixEvent) => {
    if (!isMatrixFitnessPlanEvent(event)) {
      void hapticWarningPattern();
      return;
    }

    dispatchOpenFitnessWorkoutForMatrixEvent(event);
  }, []);

  const openDueFitnessWorkout = useCallback((habit: MatrixHabit) => {
    if (!isFitnessPlanManagedHabit(habit)) {
      void hapticWarningPattern();
      return;
    }

    dispatchOpenFitnessWorkoutForMatrixDueHabit(habit);
  }, []);

  const handleCompleteScheduledEvent = useCallback(
    (
      instanceId: string,
      nextStatus: ScheduleInstance["status"],
      options?: MatrixScheduledCompletionOptions
    ) => {
      const event = findMatrixEvent(instanceId);
      if (event?.inferredMeal) {
        if (nextStatus === "completed" && !event.inferredMeal.completed) {
          openMealNutritionLog(event);
        }
        return false;
      }
      if (
        nextStatus === "completed" &&
        event?.habit &&
        normalizeRelatedHabitType(event.habit.habit_type) === "MEMO"
      ) {
        setMemoCompletionState({
          habit: event.habit,
          source: "scheduled",
          instanceId,
          completionDate: new Date().toISOString(),
          xpSourceRect: options?.xpSourceRect ?? null,
          xpSourceOrigin: options?.xpSourceOrigin,
        });
        return false;
      }
      return commitScheduledEventCompletion(instanceId, nextStatus, options);
    },
    [commitScheduledEventCompletion, findMatrixEvent, openMealNutritionLog]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleNutritionMealSaved = (savedEvent: Event) => {
      const detail = (savedEvent as CustomEvent<CreatorNutritionMealSavedDetail>)
        .detail;
      const context = detail?.context;
      if (!context) return;

      if (context.source === "matrix-inferred-meal") {
        const syntheticEventId = context.syntheticEventId;
        if (!syntheticEventId) return;

        releaseMatrixInferredMealLogOpen(
          pendingInferredMealLogIdsRef.current,
          syntheticEventId
        );
        const existingTimer =
          pendingInferredMealReleaseTimersRef.current.get(syntheticEventId);
        if (existingTimer) clearTimeout(existingTimer);
        pendingInferredMealReleaseTimersRef.current.delete(syntheticEventId);

        markInferredMealEventCompleted({
          syntheticEventId,
          completedAt: detail.occurredAt ?? new Date().toISOString(),
          mealId: detail.mealId ?? null,
        });
        return;
      }

      if (context.source === "matrix-scheduled-meal") {
        const scheduleInstanceId = context.scheduleInstanceId;
        if (!scheduleInstanceId) return;

        releaseMatrixInferredMealLogOpen(
          pendingScheduledMealLogIdsRef.current,
          scheduleInstanceId
        );
        const existingTimer =
          pendingScheduledMealReleaseTimersRef.current.get(scheduleInstanceId);
        if (existingTimer) clearTimeout(existingTimer);
        pendingScheduledMealReleaseTimersRef.current.delete(scheduleInstanceId);

        void commitScheduledEventCompletion(scheduleInstanceId, "completed");
      }
    };

    window.addEventListener(
      CREATOR_NUTRITION_MEAL_SAVED_EVENT,
      handleNutritionMealSaved
    );
    return () => {
      window.removeEventListener(
        CREATOR_NUTRITION_MEAL_SAVED_EVENT,
        handleNutritionMealSaved
      );
    };
  }, [commitScheduledEventCompletion, markInferredMealEventCompleted]);

  const dispatchMatrixDueHabitXpReward = useCallback(
    async (
      habit: MatrixHabit | null,
      completedAt: string,
      occurrence: MatrixDueOccurrenceIdentity,
      sourceRect?: CreatorXpBurstRect | null,
      sourceOrigin?: CreatorXpBurstSourceOrigin
    ): Promise<MatrixXpAwardOutcome> => {
      if (!habit?.id) {
        return {
          ok: false,
          status: "blocked",
          awardKeyBase: occurrence.awardKeyBase,
          legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
          completionKey: occurrence.completionKey,
          reason: "Missing habit source id",
        };
      }

      const uniqueSkillIds = Array.from(new Set(habit.skillIds));
      if (uniqueSkillIds.length === 0) {
        return {
          ok: false,
          status: "blocked",
          awardKeyBase: occurrence.awardKeyBase,
          legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
          completionKey: occurrence.completionKey,
          reason: "Habit has no skill context",
        };
      }

      const dayKey = activeCreatorDayRef.current.creatorDayDate;
      const amount = MATRIX_XP_AWARD_AMOUNTS.HABIT;
      const durationMin =
        typeof habit.duration_minutes === "number" &&
        Number.isFinite(habit.duration_minutes)
          ? Math.max(0, Math.round(habit.duration_minutes))
          : null;
      const body: Record<string, unknown> = {
        kind: "habit",
        amount,
        skillIds: uniqueSkillIds,
        awardKeyBase: occurrence.awardKeyBase,
        reversible: {
          occurrenceStem: occurrence.awardKeyBase,
          legacyOccurrenceStems: [occurrence.legacyAwardKeyBase],
        },
        source: "matrix",
        completion: {
          action: "complete",
          sourceType: "HABIT",
          sourceId: habit.id,
          completedAt,
          wasScheduled: false,
          durationMin,
          timeZone,
          productivityDayKey: dayKey,
          completionKey: occurrence.completionKey,
        },
      };
      if (habit.monumentId) {
        body.monumentIds = [habit.monumentId];
      }

      try {
        const response = await fetch("/api/xp/award", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const responseText = await response.text();
          console.error(
            "Failed to award XP for Matrix due habit completion",
            responseText
          );
          return {
            ok: false,
            status: "failed",
            awardKeyBase: occurrence.awardKeyBase,
            legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
            completionKey: occurrence.completionKey,
            reason: responseText || "XP award request failed",
          };
        }

        const result = (await response.json().catch(() => null)) as {
          inserted?: number;
          deduped?: boolean;
          skipped?: boolean;
          reason?: string;
          awardKeyBase?: string;
          activePositiveCount?: number;
          alreadyReversedCount?: number;
          surge?: Parameters<typeof dispatchCreatorXpRewardVisual>[0]["surge"];
        } | null;

        if (!result || (result.inserted ?? 0) <= 0) {
          return {
            ok: false,
            status: result?.deduped
              ? "deduped"
              : result?.skipped
                ? "blocked"
                : "failed",
            inserted: false,
            awardKeyBase: occurrence.awardKeyBase,
            legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
            completionKey: occurrence.completionKey,
            activePositiveCount: result?.activePositiveCount ?? null,
            cycleAwardKeyBase: result?.awardKeyBase ?? null,
            reason:
              result?.reason ??
              (result?.deduped
                ? "XP already awarded for this occurrence"
                : "XP award inserted no rows"),
          };
        }

        if (!result.surge) {
          return {
            ok: false,
            status: "blocked",
            inserted: true,
            awardKeyBase: occurrence.awardKeyBase,
            legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
            completionKey: occurrence.completionKey,
            reason: "XP award returned no surge payload",
          };
        }

        dispatchCreatorXpBurstStatus("XP: matrix visual helper");
        dispatchCreatorXpRewardVisual({
          surge: result.surge,
          completedAt,
          sourceRect,
          sourceOrigin,
          amount,
          kind: "xp_reward",
          burstId: `matrix:${occurrence.awardKeyBase}:${completedAt}`,
          topOffsetPx: 72,
        });

        return {
          ok: true,
          status: "inserted",
          inserted: true,
          awardKeyBase: occurrence.awardKeyBase,
          legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
          completionKey: occurrence.completionKey,
          cycleAwardKeyBase: result.awardKeyBase ?? occurrence.awardKeyBase,
          activePositiveCount: result.activePositiveCount ?? null,
        };
      } catch (error) {
        console.error("Failed to award XP for Matrix due habit completion", error);
        return {
          ok: false,
          status: "failed",
          inserted: false,
          awardKeyBase: occurrence.awardKeyBase,
          legacyAwardKeyBase: occurrence.legacyAwardKeyBase,
          completionKey: occurrence.completionKey,
          reason:
            error instanceof Error
              ? error.message
              : "Failed to award XP for Matrix due habit completion",
        };
      }
    },
    [timeZone]
  );

  const handleCompleteDueHabit = useCallback(
    async (
      habitId: string,
      completedToday: boolean,
      source?: MatrixXpSourceCapture | null
    ) => {
      if (!user?.id) return false;

      const habit = findMatrixHabit(habitId);
      if (
        !bypassMemoCaptureRef.current &&
        !completedToday &&
        habit &&
        normalizeRelatedHabitType(habit.habit_type) === "MEMO"
      ) {
        setMemoCompletionState({
          habit,
          source: "due",
          completedToday,
          completionDate: new Date().toISOString(),
          xpSourceRect: source?.rect ?? null,
          xpSourceOrigin: source?.origin,
        });
        return false;
      }

      if (completingDueHabitIdsRef.current.has(habitId)) return false;
      const dueDiagnosticKeys = new Set<string>([
        getMatrixXpDiagnosticKey("due", habitId),
      ]);
      for (const itemId of getDueCompletionHoldIds(habitId)) {
        if (itemId.startsWith("routine:")) {
          dueDiagnosticKeys.add(
            getMatrixXpDiagnosticKey("routine", itemId.slice("routine:".length))
          );
        } else {
          dueDiagnosticKeys.add(getMatrixXpDiagnosticKey("due", itemId));
        }
      }
      const setDueDiagnostics = (
        diagnostic: MatrixXpDiagnosticInput,
        status: MatrixXpResultStatus
      ) => {
        for (const key of dueDiagnosticKeys) {
          setMatrixXpDiagnostic(key, diagnostic, status);
        }
      };
      const creatorDayDate = activeCreatorDayRef.current.creatorDayDate;
      if (!completedToday && (!habit?.id || !habit.skillIds.length)) {
        const dayKey = creatorDayDate;
        const occurrence = habit?.id
          ? getDueOccurrenceIdentity(habit.id, dayKey)
          : null;
        const reason = !habit?.id
          ? "Missing habit source id"
          : "Habit has no skill context";
        setDueDiagnostics(
          buildDueHabitXpDiagnostic(
            habit,
            "habit completion + xp",
            reason,
            occurrence,
            false
          ),
          "blocked"
        );
        void hapticWarningPattern();
        return false;
      }
      completingDueHabitIdsRef.current.add(habitId);
      setCompletingDueHabitIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.add(habitId);
        return nextIds;
      });

      let previousStateForOptimisticRollback: MatrixState | null = null;
      const applyOptimisticDueHabitCompletion = (
        isCompleted: boolean,
        completedAt: string
      ) => {
        previousStateForOptimisticRollback = matrixStateRef.current;
        const displayDate = getMatrixCreatorDayDisplayDate(
          activeCreatorDayRef.current
        );

        setState((current) => {
          const updateHabitInGroups = (
            groups: MonumentGroup<MatrixDueItem>[]
          ) =>
            groups.map((group) => ({
              ...group,
              items: group.items.map((item) => {
                const updateHabit = (matrixHabit: MatrixHabit) => {
                  if (matrixHabit.id !== habitId) return matrixHabit;

                  if (isCompleted) {
                    return {
                      ...matrixHabit,
                      last_completed_at: completedAt,
                      next_due_override: null,
                      dueStatus: {
                        isDue: true,
                        isOverdue: false,
                        isCompletedToday: true,
                        label: "COMPLETE" as const,
                      },
                    };
                  }

                  return {
                    ...matrixHabit,
                    dueStatus: getMatrixHabitDueStatus(
                      matrixHabit,
                      displayDate,
                      timeZone
                    ),
                  };
                };

                if (item.kind === "habit") {
                  const updatedHabit = updateHabit(item.habit);
                  return {
                    ...item,
                    habit: updatedHabit,
                    name: updatedHabit.name,
                    monumentId: updatedHabit.monumentId,
                    skillIds: updatedHabit.skillIds,
                  };
                }

                const updatedRoutineHabits = item.routine.habits.map(
                  (routineHabit): MatrixRoutineHabit => {
                    const updatedHabit = updateHabit(routineHabit.sourceHabit);
                    return {
                      ...routineHabit,
                      dueLabel: updatedHabit.dueStatus?.label ?? null,
                      completed: isMatrixDueHabitCompleted(updatedHabit),
                      sourceHabit: updatedHabit,
                      durationMinutes: updatedHabit.duration_minutes,
                    };
                  }
                );

                return {
                  ...item,
                  routine: {
                    ...item.routine,
                    habits: updatedRoutineHabits,
                    completed:
                      getMatrixRoutineProgress(updatedRoutineHabits).isComplete,
                  },
                };
              }),
            }));

          return {
            ...current,
            unscheduledDueHabitGroups: updateHabitInGroups(
              current.unscheduledDueHabitGroups
            ),
            skillUnscheduledDueHabitGroups: updateHabitInGroups(
              current.skillUnscheduledDueHabitGroups
            ),
            blockUnscheduledDueHabitGroups: updateHabitInGroups(
              current.blockUnscheduledDueHabitGroups
            ),
            typeUnscheduledDueHabitGroups: updateHabitInGroups(
              current.typeUnscheduledDueHabitGroups
            ),
          };
        });
      };
      const rollbackOptimisticDueHabitCompletion = () => {
        if (previousStateForOptimisticRollback) {
          setState(previousStateForOptimisticRollback);
          previousStateForOptimisticRollback = null;
        }
      };

      let pendingCompletionKey: string | null = null;
      try {
        const action = completedToday ? "undo" : "complete";
        const completedAt = new Date().toISOString();
        const dayKey = activeCreatorDayRef.current.creatorDayDate;
        const completionKey = buildMatrixHabitCompletionKey(habitId, dayKey);
        if (pendingDueHabitCompletionKeysRef.current.has(completionKey)) {
          return false;
        }
        pendingDueHabitCompletionKeysRef.current.add(completionKey);
        pendingCompletionKey = completionKey;

        if (!completedToday) {
          void hapticMediumImpact();
        }
        const nextDueHabitOverride: MatrixDueHabitCompletionOverride = {
          completed: !completedToday,
          completedAt: !completedToday ? completedAt : null,
        };
        const occurrence = getDueOccurrenceIdentity(habitId, dayKey);
        let repairResult: MatrixXpReverseOutcome | null = null;
        if (!completedToday) {
          repairResult = await reverseMatrixXpOccurrence(
            occurrence.awardKeyBase,
            [occurrence.legacyAwardKeyBase]
          );
          if (!repairResult.ok) {
            setDueDiagnostics(
              {
                ...buildDueHabitXpDiagnostic(
                  habit,
                  "habit completion xp repair",
                  repairResult.reason,
                  occurrence,
                  false
                ),
                activePositiveCount: repairResult.activePositivesFound,
                reversedCount: repairResult.reversed,
              },
              "failed"
            );
            void hapticWarningPattern();
            return false;
          }
        }
        dueHabitCompletionOverridesRef.current.set(
          habitId,
          nextDueHabitOverride
        );
        applyOptimisticDueHabitCompletion(!completedToday, completedAt);
        const response = await fetch("/api/habits/completion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            habitId,
            completedAt,
            timeZone,
            action,
          }),
        });

        if (!response.ok) {
          throw new Error(
            `Habit completion toggle failed with status ${response.status}`
          );
        }

        if (!completedToday) {
          const xpResult = await dispatchMatrixDueHabitXpReward(
            habit,
            completedAt,
            occurrence,
            source?.rect ?? null,
            source?.origin
          );
          setDueDiagnostics(
            {
              ...buildDueHabitXpDiagnostic(
                habit,
                "habit completion + xp",
                xpResult.reason,
                occurrence,
                true
              ),
              activePositiveCount:
                xpResult.activePositiveCount ??
                repairResult?.activePositivesFound ??
                null,
              repairedCount: repairResult?.reversed ?? null,
              cycleAwardKeyBase: xpResult.cycleAwardKeyBase ?? null,
            },
            xpResult.status
          );
          const shouldRollbackCompletion =
            !xpResult.ok &&
            xpResult.status !== "deduped" &&
            xpResult.inserted !== true;
          if (shouldRollbackCompletion) {
            dueHabitCompletionOverridesRef.current.delete(habitId);
            await fetch("/api/habits/completion", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                habitId,
                completedAt,
                timeZone,
                action: "undo",
              }),
            }).catch((rollbackError) => {
              console.error(
                "Failed to rollback Matrix due habit completion after XP failure",
                rollbackError
              );
            });
            rollbackOptimisticDueHabitCompletion();
            void hapticWarningPattern();
            return false;
          }
        } else {
          const reverseResult = await reverseMatrixXpOccurrence(
            occurrence.awardKeyBase,
            [occurrence.legacyAwardKeyBase]
          );
          setDueDiagnostics(
            {
              ...buildDueHabitXpDiagnostic(
                habit,
                "habit completion xp reverse",
                reverseResult.reason,
                occurrence,
                true
              ),
              activePositiveCount: reverseResult.activePositivesFound,
              reversedCount: reverseResult.reversed,
            },
            reverseResult.status
          );
          if (!reverseResult.ok) {
            dueHabitCompletionOverridesRef.current.delete(habitId);
            await fetch("/api/habits/completion", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                habitId,
                completedAt,
                timeZone,
                action: "complete",
              }),
            }).catch((rollbackError) => {
              console.error(
                "Failed to rollback Matrix due habit undo after XP reverse failure",
                rollbackError
              );
            });
            rollbackOptimisticDueHabitCompletion();
            void hapticWarningPattern();
            return false;
          }
        }

        const heldItemIds = getDueCompletionHoldIds(habitId);
        if (completedToday) {
          releaseMatrixReorderHold("due", heldItemIds);
        } else {
          holdMatrixReorderItems("due", heldItemIds);
        }

        setState((current) => {
          const updateHabitInGroups = (
            groups: MonumentGroup<MatrixDueItem>[]
          ) => {
            return groups
              .map((group) => {
                const items = group.items.flatMap((item): MatrixDueItem[] => {
                  const updateHabit = (habit: MatrixHabit) => {
                    if (habit.id !== habitId) return habit;

                    if (!completedToday) {
                      return {
                        ...habit,
                        last_completed_at: completedAt,
                        next_due_override: null,
                        dueStatus: {
                          isDue: true,
                          isOverdue: false,
                          isCompletedToday: true,
                          label: "COMPLETE" as const,
                        },
                      };
                    }

                    const undoneHabit = {
                      ...habit,
                    };
                    const dueStatus = getMatrixHabitDueStatus(
                      undoneHabit,
                      getMatrixCreatorDayDisplayDate(
                        activeCreatorDayRef.current
                      ),
                      timeZone
                    );

                    return dueStatus.isDue
                      ? {
                          ...undoneHabit,
                          dueStatus,
                        }
                      : null;
                  };

                  if (item.kind === "habit") {
                    const updatedHabit = updateHabit(item.habit);
                    return updatedHabit
                      ? [
                          {
                            ...item,
                            habit: updatedHabit,
                            name: updatedHabit.name,
                            monumentId: updatedHabit.monumentId,
                            skillIds: updatedHabit.skillIds,
                          },
                        ]
                      : [];
                  }

                  const updatedRoutineHabits = item.routine.habits.flatMap(
                    (routineHabit): MatrixRoutineHabit[] => {
                      const updatedHabit = updateHabit(
                        routineHabit.sourceHabit
                      );
                      if (!updatedHabit) return [];

                      return [
                        {
                          ...routineHabit,
                          dueLabel: updatedHabit.dueStatus?.label ?? null,
                          completed: isMatrixDueHabitCompleted(updatedHabit),
                          sourceHabit: updatedHabit,
                          durationMinutes: updatedHabit.duration_minutes,
                        },
                      ];
                    }
                  );

                  if (updatedRoutineHabits.length === 0) return [];

                  const totalDuration = updatedRoutineHabits.reduce(
                    (sum, routineHabit) => {
                      const duration = routineHabit.durationMinutes;
                      return typeof duration === "number" &&
                        Number.isFinite(duration)
                        ? sum + duration
                        : sum;
                    },
                    0
                  );

                  return [
                    {
                      ...item,
                      routine: {
                        ...item.routine,
                        habits: updatedRoutineHabits,
                        completed:
                          getMatrixRoutineProgress(updatedRoutineHabits)
                            .isComplete,
                        dueHabitCount: updatedRoutineHabits.length,
                        totalDueDurationMinutes:
                          totalDuration > 0 ? totalDuration : null,
                      },
                    },
                  ];
                });

                return {
                  ...group,
                  items,
                };
              })
              .filter((group) => group.items.length > 0);
          };

          return {
            ...current,
            unscheduledDueHabitGroups: updateHabitInGroups(
              current.unscheduledDueHabitGroups
            ),
            skillUnscheduledDueHabitGroups: updateHabitInGroups(
              current.skillUnscheduledDueHabitGroups
            ),
            blockUnscheduledDueHabitGroups: updateHabitInGroups(
              current.blockUnscheduledDueHabitGroups
            ),
            typeUnscheduledDueHabitGroups: updateHabitInGroups(
              current.typeUnscheduledDueHabitGroups
            ),
          };
        });
        return true;
      } catch (error) {
        console.error("Failed to toggle due Matrix habit", error);
        dueHabitCompletionOverridesRef.current.delete(habitId);
        rollbackOptimisticDueHabitCompletion();
        return false;
      } finally {
        completingDueHabitIdsRef.current.delete(habitId);
        if (pendingCompletionKey) {
          pendingDueHabitCompletionKeysRef.current.delete(pendingCompletionKey);
        }
        setCompletingDueHabitIds((currentIds) => {
          if (!currentIds.has(habitId)) return currentIds;
          const nextIds = new Set(currentIds);
          nextIds.delete(habitId);
          return nextIds;
        });
      }
    },
    [
      findMatrixHabit,
      buildDueHabitXpDiagnostic,
      dispatchMatrixDueHabitXpReward,
      getDueCompletionHoldIds,
      getDueOccurrenceIdentity,
      holdMatrixReorderItems,
      releaseMatrixReorderHold,
      reverseMatrixXpOccurrence,
      setMatrixXpDiagnostic,
      timeZone,
      user?.id,
    ]
  );

  const handlePullRefresh = useCallback(async () => {
    setRefreshVersion((current) => current + 1);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleCreatorEntitySaved = (event: Event) => {
      const detail = (event as CustomEvent<{ entityType?: string }>).detail;
      const entityType = detail?.entityType;
      if (
        entityType !== "GOAL" &&
        entityType !== "PROJECT" &&
        entityType !== "TASK" &&
        entityType !== "HABIT" &&
        entityType !== "ROUTINE"
      ) {
        return;
      }

      setRefreshVersion((current) => current + 1);
    };

    window.addEventListener("creator:entity-saved", handleCreatorEntitySaved);
    return () => {
      window.removeEventListener("creator:entity-saved", handleCreatorEntitySaved);
    };
  }, []);

  useEffect(() => {
    pendingDueHabitCompletionKeysRef.current.clear();
    completingDueHabitIdsRef.current.clear();
    pendingScheduledCompletionIdsRef.current.clear();
    scheduledCompletionOverridesRef.current.clear();
    dueHabitCompletionOverridesRef.current.clear();
    setCompletingDueHabitIds(new Set());
    setCompletingScheduledEventIds(new Set());
    setHeldMatrixReorderItemIds((current) => ({
      ...current,
      scheduled: new Set(),
      due: new Set(),
    }));
  }, [activeCreatorDay.creatorDayDate]);

  const revalidateMatrixCreatorDay = useCallback(() => {
    const nextCreatorDay = resolveMatrixCreatorDay(timeZone);
    const currentCreatorDay = activeCreatorDayRef.current;
    if (
      nextCreatorDay.creatorDayDate === currentCreatorDay.creatorDayDate &&
      nextCreatorDay.startsAt === currentCreatorDay.startsAt &&
      nextCreatorDay.endsAt === currentCreatorDay.endsAt
    ) {
      return;
    }
    setCreatorDayNow(new Date());
  }, [timeZone]);

  useEffect(() => {
    const endsAtMs = Date.parse(activeCreatorDay.endsAt);
    if (!Number.isFinite(endsAtMs)) return;

    const delay = Math.max(0, endsAtMs - Date.now() + 1_000);
    const timer = setTimeout(() => {
      revalidateMatrixCreatorDay();
    }, delay);

    return () => {
      clearTimeout(timer);
    };
  }, [activeCreatorDay.endsAt, revalidateMatrixCreatorDay]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        revalidateMatrixCreatorDay();
      }
    };
    const handleFocus = () => {
      revalidateMatrixCreatorDay();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, [revalidateMatrixCreatorDay]);

  useEffect(() => {
    if (!user?.id) return;

    const userId = user.id;
    let cancelled = false;
    const loadRequestId = ++matrixLoadRequestIdRef.current;

    async function loadMatrix() {
      const loaderStartedAt = performance.now();
      const measureRequest = <T,>(label: string, request: PromiseLike<T>) => {
        const startedAt = performance.now();
        return Promise.resolve(request).finally(() => {
          console.info(`[Matrix perf] request ${label}: ${(performance.now() - startedAt).toFixed(1)}ms`);
        });
      };
      const logCpuDuration = (label: string, startedAt: number) => {
        console.info(`[Matrix perf] CPU ${label}: ${(performance.now() - startedAt).toFixed(1)}ms`);
      };
      const measureCpu = <T,>(label: string, operation: () => T): T => {
        const startedAt = performance.now();
        try {
          return operation();
        } finally {
          logCpuDuration(label, startedAt);
        }
      };
      const supabase = getSupabaseBrowser();
      if (!supabase) {
        setState({
          ...initialState,
          loading: false,
          error: "Supabase client is not available.",
        });
        return;
      }

      const creatorDay = activeCreatorDay;
      const today = getMatrixCreatorDayDisplayDate(creatorDay);
      const dayStart = new Date(creatorDay.startsAt);
      const dayEnd = new Date(creatorDay.endsAt);
      const dayKey = creatorDay.creatorDayDate;

      try {
        setState((current) => ({ ...current, loading: true, error: null }));

        const { data: instanceData, error: instanceError } = await measureRequest("schedule_instances", supabase
          .from("schedule_instances")
          .select(
            "id, source_id, source_type, start_utc, end_utc, duration_min, status, completed_at, weight_snapshot, event_name, project_name, time_block_id, day_type_time_block_id, window_id, energy_resolved, metadata"
          )
          .eq("user_id", userId)
          .in("source_type", MATRIX_SCHEDULED_SOURCE_TYPES)
          .in("status", ["scheduled", "in_progress", "completed"])
          .lt("start_utc", dayEnd.toISOString())
          .gt("end_utc", dayStart.toISOString())
          .order("start_utc", { ascending: true }));

        if (instanceError) throw instanceError;

        const instances = (instanceData ?? []) as ScheduleInstance[];
        const taskIds = collectMatrixScheduledTaskIds(instances);
        const timeBlockIds = Array.from(
          new Set(
            instances
              .map((item) => item.time_block_id)
              .filter((id): id is string => Boolean(id))
          )
        );
        const dayTypeTimeBlockIds = Array.from(
          new Set(
            instances
              .map((item) => item.day_type_time_block_id)
              .filter((id): id is string => Boolean(id))
          )
        );
        const taskResultPromise = measureRequest("scheduled tasks", taskIds.length
          ? supabase
              .from("tasks")
              .select("id, project_id, name, stage, skill_id, priority, completed_at")
              .eq("user_id", userId)
              .in("id", taskIds)
          : Promise.resolve({ data: [], error: null }));
        const windowsForDatePromise = (async () => {
          const params = new URLSearchParams();
          params.set("dayKey", dayKey);
          params.set("timeZone", timeZone);
          params.set("mode", "creator-day");
          const response = await fetch(`/api/windows/for-date?${params.toString()}`, {
            cache: "no-store",
          });
          if (!response.ok) {
            throw new Error(`Failed to fetch Matrix Time Blocks (${response.status})`);
          }
          const payload = (await response.json().catch(() => null)) as {
            windows?: MatrixMealTimeBlockWindow[];
          } | null;
          return payload?.windows ?? [];
        })().catch((error) => {
          console.error("Failed to load Matrix Time Blocks", error);
          return [] as MatrixMealTimeBlockWindow[];
        });
        const measuredWindowsForDatePromise = measureRequest("windows API", windowsForDatePromise);
        const nutritionMealsPromise = (async () => {
          const params = new URLSearchParams();
          params.set("start", dayStart.toISOString());
          params.set("end", dayEnd.toISOString());
          params.set("limit", "100");
          const response = await fetch(`/api/nutrition/meals?${params.toString()}`, {
            cache: "no-store",
          });
          if (!response.ok) {
            throw new Error(`Failed to fetch Matrix Nutrition meals (${response.status})`);
          }
          const payload = (await response.json().catch(() => null)) as {
            meals?: MatrixNutritionMealCompletionRow[];
          } | null;
          return payload?.meals ?? [];
        })().catch((error) => {
          console.error("Failed to load Matrix Nutrition meals", error);
          return [] as MatrixNutritionMealCompletionRow[];
        });
        const measuredNutritionMealsPromise = measureRequest("nutrition API", nutritionMealsPromise);

        const monumentsPromise = getMonumentsForUser(userId).catch((error) => {
          console.error("Failed to load Matrix monuments", error);
          return [] as Monument[];
        });
        const measuredMonumentsPromise = measureRequest("monuments", monumentsPromise);

        const [
          taskResult,
          allHabitsResult,
          goalResult,
          skillResult,
          timeBlockResult,
          dayTypeTimeBlockByIdResult,
          dayTypeTimeBlockByBlockResult,
          matrixTags,
          monuments,
          matrixWindowsForDate,
          nutritionMeals,
        ] =
          await Promise.all([
            taskResultPromise,
            measureRequest("habits", supabase
              .from("habits")
              .select(
                "id, name, created_at, updated_at, last_completed_at, current_streak_days, longest_streak_days, habit_type, memo_capture_config, duration_minutes, energy, recurrence, recurrence_days, recurrence_mode, anchor_type, anchor_value, anchor_start_date, skill_id, goal_id, completion_target, location_context_id, daylight_preference, window_edge_preference, next_due_override, routine_id, routine_position"
              )
              .eq("user_id", userId)
              .is("circle_id", null)),
            measureRequest("goals", supabase
              .from("goals")
              .select("id, name, monument_id")
              .eq("user_id", userId)),
            measureRequest("skills", supabase
              .from("skills")
              .select("id, name, monument_id, icon")
              .eq("user_id", userId)),
            measureRequest("time blocks", timeBlockIds.length
              ? supabase
                  .from("time_blocks")
                  .select("id, label, start_local, end_local")
                  .eq("user_id", userId)
                  .in("id", timeBlockIds)
              : Promise.resolve({ data: [], error: null })),
            measureRequest("day-type time blocks by ID", dayTypeTimeBlockIds.length
              ? supabase
                  .from("day_type_time_blocks")
                  .select("id, time_block_id, energy")
                  .eq("user_id", userId)
                  .in("id", dayTypeTimeBlockIds)
              : Promise.resolve({ data: [], error: null })),
            measureRequest("day-type time blocks by block", timeBlockIds.length
              ? supabase
                  .from("day_type_time_blocks")
                  .select("id, time_block_id, energy")
                  .eq("user_id", userId)
                  .in("time_block_id", timeBlockIds)
              : Promise.resolve({ data: [], error: null })),
            measureRequest("Matrix tags", loadMatrixTags(supabase, userId)),
            measuredMonumentsPromise,
            measuredWindowsForDatePromise,
            measuredNutritionMealsPromise,
          ]);

        if (taskResult.error) throw taskResult.error;

        const scheduledTasks = (taskResult.data ?? []) as TaskRow[];
        const projectIds = collectMatrixScheduledProjectIds({
          instances,
          tasks: scheduledTasks,
        });
        const scheduledHabitIds = new Set(
          instances
            .filter((item) => item.source_type === "HABIT")
            .map((item) => normalizeMatrixSourceId(item.source_id))
            .filter(Boolean)
        );

        if (allHabitsResult.error) throw allHabitsResult.error;
        if (goalResult.error) throw goalResult.error;
        if (skillResult.error) throw skillResult.error;
        if (timeBlockResult.error) throw timeBlockResult.error;
        if (dayTypeTimeBlockByIdResult.error)
          throw dayTypeTimeBlockByIdResult.error;
        if (dayTypeTimeBlockByBlockResult.error)
          throw dayTypeTimeBlockByBlockResult.error;

        const allHabitRows = (allHabitsResult.data ?? []) as HabitRow[];
        const routineIds = Array.from(
          new Set(
            allHabitRows
              .map((habit) => habit.routine_id)
              .filter((routineId): routineId is string =>
                Boolean(routineId?.trim())
              )
          )
        );
        const allProjectIds = projectIds;
        const allHabitIds = Array.from(
          new Set(
            allHabitRows
              .map((habit) => habit.id)
              .filter((id): id is string => Boolean(id))
          )
        );
        const [routineResult, projectResult, habitCompletionResult] =
          await Promise.all([
            measureRequest("routines", routineIds.length
              ? supabase
                  .from("habit_routines")
                  .select("id, name, description, icon")
                  .eq("user_id", userId)
                  .in("id", routineIds)
              : Promise.resolve({ data: [], error: null })),
            measureRequest("projects", allProjectIds.length
              ? supabase
                  .from("projects")
                  .select(
                    `
                      id, name, goal_id, stage, completed_at, duration_min, created_at, due_date,
                      priority,
                      energy,
                      tasks (
                        id, project_id, stage, name, skill_id, priority, completed_at
                      ),
                      project_skills (
                        skill_id
                      )
                    `
                  )
                  .eq("user_id", userId)
                  .in("id", allProjectIds)
              : Promise.resolve({ data: [], error: null })),
            measureRequest("habit completion days", allHabitIds.length
              ? supabase
                  .from("habit_completion_days")
                  .select("habit_id")
                  .eq("user_id", userId)
                  .eq("completion_day", creatorDay.creatorDayDate)
                  .in("habit_id", allHabitIds)
              : Promise.resolve({ data: [], error: null })),
          ]);

        if (routineResult.error) throw routineResult.error;
        if (projectResult.error) throw projectResult.error;
        if (habitCompletionResult.error) throw habitCompletionResult.error;

        const loadedCompletedHabitIdsForCreatorDay = new Set(
          ((habitCompletionResult.data ?? []) as HabitCompletionDayRow[])
            .map((row) => row.habit_id)
            .filter((id): id is string => Boolean(id))
        );
        const completedHabitIdsForCreatorDay =
          applyMatrixDueHabitCompletionOverridesToCompletedIds(
            loadedCompletedHabitIdsForCreatorDay,
            dueHabitCompletionOverridesRef.current
          );

        const mapConstructionStartedAt = performance.now();
        const skillIdToMonumentId = new Map<string, string>();
        const skillIdToIcon = new Map<string, string>();
        const skillLookup = new Map<string, SkillRow>();
        for (const skill of (skillResult.data ?? []) as SkillRow[]) {
          skillLookup.set(skill.id, skill);
          if (skill.id && skill.monument_id) {
            skillIdToMonumentId.set(skill.id, skill.monument_id);
          }
          if (skill.id && skill.icon) {
            skillIdToIcon.set(skill.id, skill.icon);
          }
        }
        const monumentIdToEmoji = new Map(
          monuments
            .filter((monument) => monument.emoji)
            .map((monument) => [monument.id, monument.emoji as string])
        );

        const projectMap = new Map(
          ((projectResult.data ?? []) as ProjectRow[]).map((project) => [
            project.id,
            project,
          ])
        );
        const taskMap = new Map(
          scheduledTasks.map((task) => [task.id, task])
        );
        const habitMap = new Map(
          allHabitRows
            .filter((habit) => scheduledHabitIds.has(normalizeMatrixSourceId(habit.id)))
            .map((habit) => [
            habit.id,
            habit,
          ])
        );
        const goalMap = new Map(
          ((goalResult.data ?? []) as GoalRow[]).map((goal) => [goal.id, goal])
        );
        const routineMap = new Map(
          ((routineResult.data ?? []) as RoutineRow[]).map((routine) => [
            routine.id,
            routine,
          ])
        );
        const timeBlockMap = new Map(
          ((timeBlockResult.data ?? []) as TimeBlockRow[]).map((block) => [
            block.id,
            block,
          ])
        );
        for (const window of matrixWindowsForDate) {
          const timeBlockId =
            window.timeBlockId ??
            window.time_block_id ??
            window.sourceWindowId ??
            window.id;
          if (!timeBlockId || timeBlockMap.has(timeBlockId)) continue;
          timeBlockMap.set(timeBlockId, {
            id: timeBlockId,
            label: window.label ?? "Meal",
            start_local: window.start_local ?? "",
            end_local: window.end_local ?? "",
          });
        }
        const dayTypeTimeBlockRows = [
          ...((dayTypeTimeBlockByIdResult.data ?? []) as DayTypeTimeBlockRow[]),
          ...((dayTypeTimeBlockByBlockResult.data ??
            []) as DayTypeTimeBlockRow[]),
        ];
        for (const window of matrixWindowsForDate) {
          const dayTypeTimeBlockId =
            window.dayTypeTimeBlockId ?? window.day_type_time_block_id ?? null;
          if (!dayTypeTimeBlockId) continue;
          dayTypeTimeBlockRows.push({
            id: dayTypeTimeBlockId,
            time_block_id:
              window.timeBlockId ??
              window.time_block_id ??
              window.sourceWindowId ??
              window.id,
            energy: null,
          });
        }
        const dayTypeTimeBlockById = new Map<string, DayTypeTimeBlockRow>();
        const dayTypeTimeBlockByTimeBlockId = new Map<
          string,
          DayTypeTimeBlockRow
        >();
        for (const row of dayTypeTimeBlockRows) {
          if (row.id) {
            dayTypeTimeBlockById.set(row.id, row);
          }
          if (row.time_block_id && !dayTypeTimeBlockByTimeBlockId.has(row.time_block_id)) {
            dayTypeTimeBlockByTimeBlockId.set(row.time_block_id, row);
          }
        }
        logCpuDuration("map construction", mapConstructionStartedAt);

        const scheduledEventConstructionStartedAt = performance.now();
        const rawEvents = buildSharedMatrixEvents({
          instances,
          projects: projectMap,
          tasks: taskMap,
          habits: habitMap,
          goals: goalMap,
          skillIdToMonumentId,
          skillIdToIcon,
          monumentIdToEmoji,
          mealWindows: matrixWindowsForDate,
          dateKey: dayKey,
          date: today,
          timeZone,
          completedHabitIds: completedHabitIdsForCreatorDay,
        });
        const events = buildSharedMatrixScheduledEvents({
          events: rawEvents,
          routines: routineMap,
          projects: projectMap,
          goals: goalMap,
          tasks: taskMap,
          skillIdToIcon,
          monumentIdToEmoji,
        });
        const inferredMealEvents = buildSharedMatrixInferredMealMatrixEvents({
          inferredMeals: buildMatrixInferredMealEvents({
            windows: matrixWindowsForDate,
            instances,
            meals: nutritionMeals,
            dateKey: dayKey,
          }),
          userId,
        });
        const scheduledEvents = sortSharedMatrixScheduledItems([
          ...events,
          ...inferredMealEvents,
        ]);
        const scheduledTodayHabitIds = new Set(scheduledHabitIds);
        for (const event of scheduledEvents) {
          const habitId = normalizeMatrixSourceId(event.habit?.id ?? event.instance.source_id);
          if (event.instance.source_type === "HABIT" && habitId) {
            scheduledTodayHabitIds.add(habitId);
          }
        }
        logCpuDuration("scheduled event construction", scheduledEventConstructionStartedAt);

        const dueHabitStartedAt = performance.now();
        const dueHabitRows = allHabitRows.filter(
          (habit) =>
            isHabitDueToday(habit, today, timeZone) ||
            completedHabitIdsForCreatorDay.has(habit.id)
        );

        const duplicateScheduledDueHabits = dueHabitRows.filter((habit) =>
          scheduledTodayHabitIds.has(normalizeMatrixSourceId(habit.id))
        );

        if (duplicateScheduledDueHabits.length) {
          console.warn("[Matrix] scheduled habits excluded from Due", {
            scheduledTodayHabitIds: Array.from(scheduledTodayHabitIds),
            duplicates: duplicateScheduledDueHabits.map((habit) => ({
              id: habit.id,
              name: habit.name,
            })),
          });
        }

        const unscheduledDueHabits = dueHabitRows
          .filter((habit) => !scheduledTodayHabitIds.has(normalizeMatrixSourceId(habit.id)))
          .map((habit) => {
            const dueStatus = getMatrixHabitDisplayStatus(
              habit,
              today,
              timeZone,
              completedHabitIdsForCreatorDay
            );
            const fitnessPlanRoutineAssignment = isFitnessPlanManagedHabit(habit)
              ? resolveFitnessPlanDueRoutineAssignment({
                  memoCaptureConfig: habit.memo_capture_config ?? null,
                  occurrenceDate: dueStatus.dueStart ?? today,
                  horizonStart: today,
                  timeZone,
                })
              : null;

            return {
              ...habit,
              dueStatus,
              fitnessPlanRoutineAssignment,
              monumentId: resolveHabitMonumentId({
                habit,
                goals: goalMap,
                skillIdToMonumentId,
              }),
              glyph: habit.skill_id
                ? (skillIdToIcon.get(habit.skill_id) ??
                  getHabitFallbackGlyph(habit.habit_type))
                : getHabitFallbackGlyph(habit.habit_type),
              skillIcon: habit.skill_id
                ? (skillIdToIcon.get(habit.skill_id) ?? null)
                : null,
              skillIds: habit.skill_id ? [habit.skill_id] : [],
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name));
        logCpuDuration("due-habit filtering and transformation", dueHabitStartedAt);
        const buildDueItemsStartedAt = performance.now();
        const unscheduledDueItems = buildMatrixDueItems({
          habits: unscheduledDueHabits,
          routines: routineMap,
        });
        logCpuDuration("buildMatrixDueItems", buildDueItemsStartedAt);

        if (!cancelled && loadRequestId === matrixLoadRequestIdRef.current) {
          const effectiveScheduledEvents =
            applyMatrixScheduledCompletionOverridesToEvents(
              scheduledEvents,
              scheduledCompletionOverridesRef.current
            );
          const effectiveUnscheduledDueItems =
            applyMatrixDueHabitCompletionOverridesToItems(
              unscheduledDueItems,
              dueHabitCompletionOverridesRef.current,
              today,
              timeZone
            );
          setState({
            loading: false,
            error: null,
            matrixTags,
            eventGroups: measureCpu("scheduled monument grouping", () => groupByMonument({
              items: effectiveScheduledEvents,
              monuments,
            })),
            unscheduledDueHabitGroups: measureCpu("due-habit monument grouping", () => groupByMonument({
              items: effectiveUnscheduledDueItems,
              monuments,
            })),
            skillEventGroups: measureCpu("scheduled skill grouping", () => groupBySkill({
              items: effectiveScheduledEvents,
              skills: skillLookup,
            })),
            skillUnscheduledDueHabitGroups: measureCpu("due-habit skill grouping", () => groupBySkill({
              items: effectiveUnscheduledDueItems,
              skills: skillLookup,
            })),
            blockEventGroups: measureCpu("scheduled block grouping", () => groupEventsByBlock({
              items: effectiveScheduledEvents,
              timeBlocks: timeBlockMap,
              dayTypeTimeBlockById,
              dayTypeTimeBlockByTimeBlockId,
            })),
            blockUnscheduledDueHabitGroups:
              measureCpu("due-habit block grouping", () => groupUnscheduledDueHabitsByNoBlock(effectiveUnscheduledDueItems)),
            typeEventGroups: measureCpu("scheduled type grouping", () => groupByType({
              items: effectiveScheduledEvents,
              skills: skillLookup,
              getTypeGroupKey: getMatrixEventTypeGroupKey,
              sortItems: sortMatrixScheduledItems,
            })),
            typeUnscheduledDueHabitGroups: measureCpu("due-habit type grouping", () => groupByType({
              items: effectiveUnscheduledDueItems,
              skills: skillLookup,
              getTypeGroupKey: getMatrixDueItemTypeGroupKey,
              sortItems: sortMatrixDueItems,
            })),
            dayLabel: formatDayLabel(today, timeZone),
          });
        }
      } catch (error) {
        console.error("Failed to load Matrix", error);
        if (!cancelled && loadRequestId === matrixLoadRequestIdRef.current) {
          setState({
            ...initialState,
            loading: false,
            error:
                error instanceof Error
                  ? error.message
                  : typeof error === "object" && error !== null && "message" in error
                    ? String((error as { message?: unknown }).message)
                    : "Failed to load Matrix.",
          });
        }
      } finally {
        logCpuDuration("total loader", loaderStartedAt);
      }
    }

    loadMatrix();

    return () => {
      cancelled = true;
    };
  }, [activeCreatorDay, refreshVersion, timeZone, user?.id]);

  const matrixMonumentGroups = useMemo(
    () =>
      mergeMatrixMonumentGroups({
        scheduledGroups: state.eventGroups,
        unscheduledDueHabitGroups: state.unscheduledDueHabitGroups,
      }),
    [state.eventGroups, state.unscheduledDueHabitGroups]
  );

  const matrixSkillGroups = useMemo(
    () =>
      mergeMatrixMonumentGroups({
        scheduledGroups: state.skillEventGroups,
        unscheduledDueHabitGroups: state.skillUnscheduledDueHabitGroups,
      }),
    [state.skillEventGroups, state.skillUnscheduledDueHabitGroups]
  );

  const matrixBlockGroups = useMemo(
    () =>
      mergeMatrixMonumentGroups({
        scheduledGroups: state.blockEventGroups,
        unscheduledDueHabitGroups: state.blockUnscheduledDueHabitGroups,
      }),
    [state.blockEventGroups, state.blockUnscheduledDueHabitGroups]
  );

  const matrixTypeGroups = useMemo(
    () =>
      mergeMatrixMonumentGroups({
        scheduledGroups: state.typeEventGroups,
        unscheduledDueHabitGroups: state.typeUnscheduledDueHabitGroups,
      }),
    [state.typeEventGroups, state.typeUnscheduledDueHabitGroups]
  );

  const activeMatrixGroups =
    matrixView === "blocks"
      ? matrixBlockGroups
      : matrixView === "types"
        ? matrixTypeGroups
        : matrixView === "skills"
        ? matrixSkillGroups
        : matrixMonumentGroups;
  const shouldShowMatrixCarousel =
    activeMatrixGroups.length > 0 || matrixScope === "pinned";

  const timeOfDayGroups = [
    { key: "morning", title: "Morning", emoji: "☀️", scheduledItems: [] as MatrixEvent[], unscheduledDueItems: [] as MatrixDueItem[] },
    { key: "afternoon", title: "Afternoon", emoji: "🌤️", scheduledItems: [] as MatrixEvent[], unscheduledDueItems: [] as MatrixDueItem[] },
    { key: "evening", title: "Evening", emoji: "🌙", scheduledItems: [] as MatrixEvent[], unscheduledDueItems: [] as MatrixDueItem[] },
  ];
  for (const group of matrixBlockGroups) {
    const hour = Number.parseInt(group.sortValue?.slice(0, 2) ?? "", 10);
    const period = !Number.isFinite(hour) || hour < 4 || hour >= 17
      ? 2
      : hour < 12
        ? 0
        : 1;
    timeOfDayGroups[period].scheduledItems.push(...group.scheduledItems);
    timeOfDayGroups[period].unscheduledDueItems.push(...group.unscheduledDueItems);
  }
  const dashboardSlides = [
    { title: "Time of Day", view: "blocks" as MatrixView, groups: timeOfDayGroups.filter((group) => group.scheduledItems.length || group.unscheduledDueItems.length) },
    { title: "Blocks", view: "blocks" as MatrixView, groups: matrixBlockGroups },
    { title: "Skills", view: "skills" as MatrixView, groups: matrixSkillGroups },
    { title: "Types", view: "types" as MatrixView, groups: matrixTypeGroups },
    { title: "Monuments", view: "monuments" as MatrixView, groups: matrixMonumentGroups },
  ];
  const activeDashboardSlide =
    dashboardSlides.find((item) => item.title === dashboardCategory) ?? dashboardSlides[4];
  const dashboardAutoGroupKey = getRecommendedDashboardGroupKey({
    category: dashboardCategory,
    groups: activeDashboardSlide.groups,
    now: dashboardNow,
    timeZone,
  });
  const dashboardAutoGroupIndex = activeDashboardSlide.groups.findIndex(
    (group) => group.key === dashboardAutoGroupKey
  );

  useEffect(() => {
    if (
      variant !== "dashboard" ||
      !dashboardPreferenceReady ||
      !dashboardAutoGroupKey ||
      dashboardAutoGroupIndex < 0
    ) return;
    setDashboardGroupIndexes((current) => ({
      ...current,
      [dashboardCategory]: dashboardAutoGroupIndex,
    }));
    const rail = dashboardCarouselRef.current;
    const groupElement = rail?.children.item(dashboardAutoGroupIndex) as HTMLElement | null;
    if (rail && groupElement) {
      const railBounds = rail.getBoundingClientRect();
      const groupBounds = groupElement.getBoundingClientRect();
      rail.scrollTo({
        left: rail.scrollLeft + groupBounds.left - railBounds.left,
        behavior: "smooth",
      });
    }
  }, [
    dashboardAutoGroupKey,
    dashboardAutoGroupIndex,
    dashboardCategory,
    dashboardPreferenceReady,
    timeZone,
    variant,
  ]);

  const handleMemoCompletionSubmitted = useCallback(async () => {
    if (!memoCompletionState) return;

    if (memoCompletionState.source === "scheduled") {
      if (memoCompletionState.instanceId) {
        await commitScheduledEventCompletion(
          memoCompletionState.instanceId,
          "completed",
          {
            xpSourceRect: memoCompletionState.xpSourceRect ?? null,
            xpSourceOrigin: memoCompletionState.xpSourceOrigin,
          }
        );
      }
      setMemoCompletionState(null);
      return;
    }

    bypassMemoCaptureRef.current = true;
    try {
      await handleCompleteDueHabit(
        memoCompletionState.habit.id,
        memoCompletionState.completedToday ?? false,
        {
          rect: memoCompletionState.xpSourceRect ?? null,
          origin: memoCompletionState.xpSourceOrigin,
        }
      );
      setMemoCompletionState(null);
    } finally {
      bypassMemoCaptureRef.current = false;
    }
  }, [
    commitScheduledEventCompletion,
    handleCompleteDueHabit,
    memoCompletionState,
  ]);

  useLayoutEffect(() => {
    if (!isMatrixTrayOpen) return;

    const trayElement = matrixTrayRef.current;
    if (!trayElement) return;

    const measureTray = () => {
      setMatrixTrayHeight(Math.ceil(trayElement.scrollHeight));
    };

    measureTray();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measureTray);
    resizeObserver?.observe(trayElement);

    if (typeof window === "undefined") {
      return () => {
        resizeObserver?.disconnect();
      };
    }

    window.addEventListener("resize", measureTray);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureTray);
    };
  }, [isMatrixTrayOpen]);

  useEffect(() => {
    if (variant !== "dashboard") return;
    const updateDashboardNow = () => setDashboardNow(new Date());
    const interval = window.setInterval(updateDashboardNow, 60_000);
    return () => window.clearInterval(interval);
  }, [variant]);

  useEffect(() => {
    if (variant !== "dashboard") return;
    const userId = user?.id ?? null;
    let category: DashboardMatrixCategory = DEFAULT_DASHBOARD_MATRIX_CATEGORY;
    if (userId) {
      try {
        const storedCategory = window.localStorage.getItem(
          `${DASHBOARD_MATRIX_CATEGORY_STORAGE_PREFIX}${userId}`
        );
        if (
          storedCategory &&
          DASHBOARD_MATRIX_CATEGORIES.includes(storedCategory as DashboardMatrixCategory)
        ) {
          category = storedCategory as DashboardMatrixCategory;
        }
      } catch {
        // Keep the dashboard usable when browser storage is unavailable.
      }
    }
    setDashboardCategory(category);
    setDashboardPreferenceLoadedForUser(userId);
  }, [user?.id, variant]);

  useEffect(() => {
    const userId = user?.id;
    if (
      variant !== "dashboard" ||
      !userId ||
      dashboardPreferenceLoadedForUser !== userId
    ) {
      return;
    }
    try {
      window.localStorage.setItem(
        `${DASHBOARD_MATRIX_CATEGORY_STORAGE_PREFIX}${userId}`,
        dashboardCategory
      );
    } catch {
      // Preference persistence is best effort; the in-memory selection still works.
    }
  }, [
    dashboardCategory,
    dashboardPreferenceLoadedForUser,
    user?.id,
    variant,
  ]);

  const matrixSettingsToggle = (
    <button
      type="button"
      aria-label="Toggle Matrix views"
      aria-expanded={isMatrixTrayOpen}
      onClick={() => setIsMatrixTrayOpen((current) => !current)}
      className={cn(
        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-zinc-600 transition hover:border-zinc-700/45 hover:bg-zinc-900/45 hover:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        isMatrixTrayOpen ? "bg-zinc-900/55 text-zinc-400" : null
      )}
    >
      <LayoutGrid
        className="h-4 w-4"
        strokeWidth={1.8}
        aria-hidden="true"
      />
    </button>
  );
  const matrixSheetSettingsToggle = (
    <button
      type="button"
      aria-label="Matrix filters"
      title="Matrix filters"
      aria-expanded={isMatrixTrayOpen}
      onPointerDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setIsMatrixTrayOpen((current) => !current);
      }}
      className={cn(
        "flex h-6 w-6 items-center justify-center rounded-lg border border-white/[0.08] bg-black/24 p-0 text-white/54 shadow-[inset_0_1px_0_rgba(255,255,255,0.055)] outline-none transition hover:border-white/[0.14] hover:bg-white/[0.055] hover:text-white/84 focus-visible:ring-2 focus-visible:ring-white/35",
        isMatrixTrayOpen ? "bg-white/[0.055] text-white/84" : null
      )}
    >
      <Filter className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
  const matrixBody = (
    <>
      {variant === "dashboard" ? (
        <section className="w-full min-w-0 space-y-3 text-white">
          <div className="relative top-4 mb-3 mx-1 flex items-center justify-between sm:mx-0">
            <Link href="/schedule/matrix" className="h-label app-dashboard-luxury-heading block transition-colors hover:text-white">Matrix</Link>
            {matrixSettingsToggle}
          </div>
          <AnimatePresence initial={false}>
            {isMatrixTrayOpen && dashboardPreferenceReady ? (
              <motion.div
                key="matrix-dashboard-settings-tray"
                initial={{ height: 0, opacity: 0, y: -6 }}
                animate={{ height: matrixTrayHeight, opacity: 1, y: 0 }}
                exit={{ height: 0, opacity: 0, y: -6 }}
                transition={MATRIX_TRAY_TRANSITION}
                className="overflow-hidden px-1"
              >
                <div ref={matrixTrayRef} className="pb-1">
                  <MatrixSettingsTray
                    activeView={matrixView}
                    activeScope={matrixScope}
                    matrixTags={state.matrixTags}
                    onViewChange={handleMatrixViewChange}
                    onScopeChange={handleMatrixScopeChange}
                    dashboardCategory={dashboardCategory}
                    onDashboardCategoryChange={(category) => {
                      setDashboardCategory(category);
                      setDashboardGroupIndexes((current) => ({ ...current, [category]: 0 }));
                      setIsMatrixTrayOpen(false);
                    }}
                  />
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
          {dashboardPreferenceReady ? (() => {
            const slide = activeDashboardSlide;
            const activeIndex = dashboardGroupIndexes[slide.title] ?? 0;
            return <section className="min-w-0 space-y-2">
              {state.loading && !slide.groups.length ? <MatrixLoadingRows /> : slide.groups.length ? <>
                <div ref={dashboardCarouselRef} key={slide.title} className="flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain scroll-smooth pb-1 [scrollbar-width:none] [scrollbar-color:transparent_transparent] [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:hidden" onScroll={(event) => { const rail = event.currentTarget; const step = rail.firstElementChild?.getBoundingClientRect().width ?? rail.clientWidth; if (step) setDashboardGroupIndexes((current) => ({ ...current, [slide.title]: Math.max(0, Math.min(slide.groups.length - 1, Math.round(rail.scrollLeft / (step + 8)))) })); }}>
                {slide.groups.map((group, index) => {
                  const dashboardItems = [
                    ...group.scheduledItems.map((event) => {
                      const completed = isMatrixEventCompleted(event);

                      const routineHabit = event.routine
                        ? completed
                          ? [...event.routine.habits].reverse().find(
                              (habit) => habit.completed && habit.sourceInstance
                            )
                          : event.routine.habits.find(
                              (habit) => !habit.completed && habit.sourceInstance
                            )
                        : null;

                      const projectTask = event.projectTasks.length
                        ? completed
                          ? [...event.projectTasks].reverse().find((task) => task.completed)
                          : event.projectTasks.find((task) => !task.completed)
                        : null;

                      const targetId = event.routine
                        ? routineHabit?.sourceInstance?.id
                        : event.projectTasks.length
                          ? projectTask?.sourceInstance.id
                          : event.instance.id;

                      return {
                        key: event.instance.id,
                        title: event.title,
                        glyph: event.glyph || group.emoji || "•",
                        completed,
                        disabled:
                          !targetId ||
                          completingScheduledEventIds.has(targetId) ||
                          Boolean(event.inferredMeal?.completed),
                        onToggle: (source: MatrixXpSourceCapture) => {
                          if (!targetId) return false;

                          return handleCompleteScheduledEvent(
                            targetId,
                            completed ? "scheduled" : "completed",
                            {
                              xpSourceRect: source.rect,
                              xpSourceOrigin: source.origin,
                              hapticOnComplete: true,
                            }
                          );
                        },
                        time: (() => {
                          const start = Date.parse(event.instance.start_utc ?? event.instance.scheduled_at);
                          return Number.isFinite(start)
                            ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(start)
                            : null;
                        })(),
                      };
                    }),
                    ...group.unscheduledDueItems.map((item) => {
                      const completed = isMatrixDueItemCompleted(item);
                      const targetHabit = item.kind === "habit"
                        ? item.habit
                        : completed
                          ? [...item.routine.habits].reverse().find((habit) => habit.completed)?.sourceHabit
                          : item.routine.habits.find((habit) => !habit.completed)?.sourceHabit;

                      return {
                        key: `${item.kind}:${item.id}`,
                        title: item.name,
                        glyph: item.kind === "habit" ? item.habit.glyph : item.routine.glyph,
                        completed,
                        disabled: !targetHabit || completingDueHabitIds.has(targetHabit.id),
                        onToggle: (source: MatrixXpSourceCapture) => {
                          if (!targetHabit) return false;
                          return handleCompleteDueHabit(
                            targetHabit.id,
                            completed,
                            source
                          );
                        },
                        time: null,
                      };
                    }),
                  ];
                  const totalItemCount = group.scheduledItems.length + group.unscheduledDueItems.length;
                  return <div id={`matrix-dashboard-${slide.title}-${index}`} key={group.key} className="w-full shrink-0 snap-start px-0.5">
                    <div className="mb-2 flex items-center gap-2 border-b border-white/[0.08] pb-2">
                      {group.emoji ? <span className="text-sm" aria-hidden="true">{group.emoji}</span> : null}
                      <h3 className="text-sm font-semibold tracking-wide text-white/90">{group.title}</h3>
                      <span className="text-[11px] tabular-nums text-white/35">{totalItemCount}</span>
                    </div>
                    <div className="max-h-48 space-y-0.5 overflow-y-auto pr-1">
                      {dashboardItems.map((item) => <MatrixTodoRow
                        key={item.key}
                        dashboardCheckbox
                        title={item.title}
                        glyph={item.glyph}
                        completed={item.completed}
                        disabled={item.disabled}
                        density="default"
                        meta={item.time}
                        onToggle={item.onToggle}
                      />)}
                    </div>
                  </div>;
                })}
                </div>
                {slide.groups.length > 1 ? <div className="mt-1.5 flex justify-center gap-1.5" role="group" aria-label={`${slide.title} groups`}>
                  {slide.groups.map((group, index) => <button key={group.key} type="button" aria-label={`${slide.title}: ${group.title}`} aria-current={activeIndex === index ? "true" : undefined} onClick={() => { setDashboardGroupIndexes((current) => ({ ...current, [slide.title]: index })); document.getElementById(`matrix-dashboard-${slide.title}-${index}`)?.scrollIntoView({ block: "nearest", inline: "start", behavior: "smooth" }); }} className={cn("h-1.5 rounded-full transition-all", activeIndex === index ? "w-4 bg-white/80 shadow-[0_0_8px_rgba(255,255,255,0.25)]" : "w-1.5 bg-white/25 hover:bg-white/45")} />)}
                </div> : null}
              </> : <p className="py-2 text-xs text-white/40">Nothing scheduled yet</p>}
            </section>;
          })() : <MatrixLoadingRows />}
        </section>
      ) : null}
      {variant !== "dashboard" ? <>
      {variant === "sheet" && settingsTriggerTarget
        ? createPortal(matrixSheetSettingsToggle, settingsTriggerTarget)
        : null}
      {variant === "page" ? (
        <header className="flex items-center justify-between gap-3 px-1 text-zinc-500">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/dashboard"
              aria-label="Back to dashboard"
              className="inline-flex h-6 w-5 items-center justify-center text-[18px] font-medium leading-none text-zinc-500 transition hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
            >
              ‹
            </Link>
            <h1 className="text-xs font-bold uppercase tracking-[0.24em] text-zinc-500">
              MATRIX
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {matrixSettingsToggle}
          </div>
        </header>
      ) : settingsTriggerTarget ? null : (
        <div className="flex justify-end gap-1.5 px-0.5">
          {matrixSettingsToggle}
        </div>
      )}

        <AnimatePresence initial={false}>
          {isMatrixTrayOpen ? (
            <motion.div
              key="matrix-settings-tray"
              initial={{ height: 0, opacity: 0, y: -6 }}
              animate={{
                height: matrixTrayHeight,
                opacity: 1,
                y: 0,
              }}
              exit={{ height: 0, opacity: 0, y: -6 }}
              transition={MATRIX_TRAY_TRANSITION}
              className="overflow-hidden px-1"
            >
              <div ref={matrixTrayRef} className="pb-1">
                <MatrixSettingsTray
                  activeView={matrixView}
                  activeScope={matrixScope}
                  matrixTags={state.matrixTags}
                  onViewChange={handleMatrixViewChange}
                  onScopeChange={handleMatrixScopeChange}
                />
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {state.error ? (
          <MatrixCard className="p-4">
            <p className="text-sm text-red-200">{state.error}</p>
          </MatrixCard>
        ) : null}

        <section className="px-0.5 py-0.5">
          {state.loading ? (
            <MatrixLoadingRows />
          ) : shouldShowMatrixCarousel ? (
            <MatrixGridCarousel
              groups={activeMatrixGroups}
              matrixView={matrixView}
              matrixScope={matrixScope}
              initialCardDensity={initialCardDensity}
              todoRowDensity={todoRowDensity}
              presentationMode={presentationMode}
              persistCardDensity={variant !== "sheet"}
              onCompleteScheduledEvent={handleCompleteScheduledEvent}
              onOpenMealNutritionLog={openMealNutritionLog}
              onOpenFitnessWorkout={openFitnessWorkout}
              onOpenDueFitnessWorkout={openDueFitnessWorkout}
              onCompleteDueHabit={handleCompleteDueHabit}
              completingScheduledEventIds={completingScheduledEventIds}
              completingDueHabitIds={completingDueHabitIds}
              heldScheduledCompletionItemIds={
                heldMatrixReorderItemIds.scheduled
              }
              heldDueCompletionItemIds={heldMatrixReorderItemIds.due}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <EmptyPanel label="No scheduled Events found for today." />
              <EmptyPanel label="No due habits are waiting outside scheduled Events." />
            </div>
          )}
        </section>
      </> : null}
    </>
  );

  return (
    <>
    {variant === "page" ? (
      <main className="min-h-screen bg-[#030406] text-white">
        <PullRefreshShell
          onRefresh={handlePullRefresh}
          lockDocumentScroll={false}
          contentClassName="px-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] pt-1 sm:px-6 lg:px-8"
        >
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3">
            {matrixBody}
          </div>
        </PullRefreshShell>
      </main>
    ) : (
      <div className="flex w-full min-w-0 flex-col gap-2 overflow-x-hidden text-white">
        {matrixBody}
      </div>
    )}
    <MemoCompletionDialog
      open={Boolean(memoCompletionState)}
      context={
        memoCompletionState
          ? {
              habitId: memoCompletionState.habit.id,
              habitName: memoCompletionState.habit.name,
              habitType: memoCompletionState.habit.habit_type,
              skillId: memoCompletionState.habit.skill_id,
              skillIcon: memoCompletionState.habit.skillIcon,
              memoCaptureConfig: memoCompletionState.habit.memo_capture_config,
              completionDate: memoCompletionState.completionDate,
            }
          : null
      }
      onOpenChange={(open) => {
        if (!open) setMemoCompletionState(null);
      }}
      onCompleted={handleMemoCompletionSubmitted}
    />
    </>
  );
}
