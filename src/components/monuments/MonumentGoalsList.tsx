"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type TouchEvent,
  type WheelEvent,
} from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import { Grid2x2, Grid3x3, List, Plus } from "lucide-react";
import { getSupabaseBrowser } from "@/lib/supabase";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  hapticLevelUp,
  hapticSnap,
  hapticSoftTick,
} from "@/lib/haptics/creatorHaptics";
import { getGoalStatusById } from "@/lib/queries/goals";
import type { Goal as GoalRow } from "@/lib/queries/goals";
import { GoalCard } from "@/app/(app)/goals/components/GoalCard";
import MixedRoadmapCard from "@/app/(app)/goals/components/MixedRoadmapCard";
import { RoadmapCard } from "@/app/(app)/goals/components/RoadmapCard";
import {
  buildCreatorXpSurgePayload,
  type CreatorXpSurgePayload,
} from "@/components/xp/CreatorXpSurgeHud";
import type { ProjectCardMorphOrigin } from "@/app/(app)/goals/components/ProjectRow";
import type { Goal, Project, Task } from "@/app/(app)/goals/types";
import type { AreaFeaturedGoalControls } from "@/components/goals/AreaFeaturedGoal";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LazyFab } from "@/components/ui/LazyFab";
import { useFabCreation } from "@/components/ui/FabCreationContext";
import type { FabEditTarget } from "@/components/ui/Fab";
import { useToast, useToastHelpers } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  projectWeight,
  taskWeight,
  type TaskLite,
  type ProjectLite,
} from "@/lib/scheduler/weight";
import { getSkillsForUser } from "@/lib/queries/skills";
import {
  ensureAreaGoalsInTrueRoadmap,
  ensureMonumentGoalsInTrueRoadmap,
  listGoalCampaignCards,
  listRoadmapsWithItems,
  type GoalCampaignCardData,
  type Roadmap,
  type RoadmapCampaign,
  type RoadmapCampaignGoal,
  type RoadmapGoal,
  type RoadmapMixedItem,
  type RoadmapWithItems,
} from "@/lib/queries/roadmaps";
import {
  findRoadmapCampaignGoalIds,
  findRedundantStandaloneRoadmapItemIds,
} from "@/lib/queries/roadmap-reconciliation";
import { computeGoalWeight } from "@/lib/goals/weight";
import { normalizeGoalStatus } from "@/lib/goals/status";
import { dispatchCreatorXpRewardVisual } from "@/lib/effects/creatorXpRewardVisual";
import {
  CREATOR_MATRIX_XP_DEBUG_STORAGE_KEY,
  type CreatorXpBurstRect,
} from "@/lib/effects/creatorXpBurstBus";
import {
  HABIT_TYPE_LABELS,
  HABIT_TYPE_ORDER,
  normalizeCampaignPriority,
  normalizeHabitBucket,
  normalizePriority,
  parseGlobalRank,
  PRIORITY_LABELS,
  PRIORITY_ORDER,
  sortHabitRoadmapItems,
  sortGlobalPriorityItems,
  type GlobalPriorityRoadmapItem,
  type HabitBucketId,
  type PriorityBucketId,
  type RoadmapHabitItem,
  type RoadmapPriorityGoal,
  type RoadmapPriorityProject,
  type RoadmapPriorityTask,
} from "@/app/(app)/schedule/priorities/utils";
import {
  GlobalPriorityRoadmap,
  applyCampaignGoalOrder,
  buildCampaignGoalPriorityUpdates,
  buildGlobalPriorityOrderPayload,
  campaignGoalOrdersMatch,
  clearGlobalPriorityRanks,
  globalPriorityOrdersMatch,
  mergeVisibleCampaignGoalOrder,
  moveCampaignGoal,
  moveGlobalPriorityItem,
  parseCampaignGoalBucketId,
  parseGlobalPriorityBucketId,
  usePriorityRoadmapSensors,
  type CampaignGoalPriorityUpdate,
  type GlobalPriorityGoalLongPressEditHandler,
  type GlobalPriorityOrderPayloadItem,
} from "@/app/(app)/schedule/priorities/GlobalPriorityRoadmap";

type GoalRowWithRelations = GoalRow & {
  circle_id?: string | null;
  area_id?: string | null;
  due_date?: string | null;
  priority_code?: string | null;
  priority_order?: number | string | null;
  energy_code?: string | null;
  emoji?: string | null;
  projects?: {
    id: string;
    name: string;
    goal_id: string;
    priority: string | null;
    energy: string | null;
    stage: string | null;
    completed_at?: string | null;
    duration_min?: number | null;
    created_at: string;
    global_rank?: number | null;
    due_date?: string | null;
    tasks?: {
      id: string;
      project_id: string | null;
      stage: string;
      completed_at: string | null;
      name: string | null;
      skill_id: string | null;
      priority: string | null;
      energy: string | null;
    }[];
    project_skills?: {
      skill_id: string | null;
    }[];
  }[];
  priority_rank?: number | null;
  global_rank?: number | string | null;
};

type GoalPanel = "active" | "completed";
type GoalPanelSwipeAxis = "horizontal" | "vertical" | null;
type GoalCardDensity = "large" | "small";
type GoalLibraryView = "cards" | "list";

const GOAL_RELATIONS_BASE_SELECT =
  "id, name, priority, energy, priority_code, priority_order, energy_code, why, created_at, active, status, monument_id, circle_id, area_id, roadmap_id, weight, weight_boost, due_date, emoji, priority_rank, global_rank";
const GOAL_RELATIONS_SELECT = `
  ${GOAL_RELATIONS_BASE_SELECT},
  projects (
    id, name, goal_id, stage, completed_at, duration_min, created_at, due_date, global_rank,
    priority,
    energy,
    tasks (
      id, project_id, stage, completed_at, name, skill_id, priority, energy
    ),
    project_skills (
      skill_id
    )
  )
`;

function mapPriority(
  priority: { name?: string | null } | string | null | undefined
): Goal["priority"] {
  const normalized = extractLookupName(priority)?.toUpperCase();
  switch (normalized) {
    case "NO":
      return "No";
    case "ULTRA-CRITICAL":
      return "Ultra";
    case "CRITICAL":
      return "Critical";
    case "HIGH":
      return "High";
    case "MEDIUM":
      return "Medium";
    case "LOW":
      return "Low";
    default:
      return "Low";
  }
}

function mapEnergy(
  energy: { name?: string | null } | string | null | undefined
): Goal["energy"] {
  const normalized = extractLookupName(energy)?.toUpperCase();
  switch (normalized) {
    case "LOW":
      return "Low";
    case "MEDIUM":
      return "Medium";
    case "HIGH":
      return "High";
    case "ULTRA":
      return "Ultra";
    case "EXTREME":
      return "Extreme";
    default:
      return "No";
  }
}

function projectStageToStatus(stage: string): Project["status"] {
  switch (stage) {
    case "RESEARCH":
      return "Todo";
    case "RELEASE":
      return "Done";
    default:
      return "In-Progress";
  }
}

function buildProjectFromUpdates(
  projectId: string,
  updates: Partial<Project>
): Project {
  return {
    id: projectId,
    name: updates.name ?? "New project",
    status: updates.status ?? "In-Progress",
    progress: updates.progress ?? 0,
    dueDate: updates.dueDate,
    energy: updates.energy ?? "No",
    emoji: updates.emoji ?? null,
    tasks: updates.tasks ?? [],
    stage: updates.stage ?? "BUILD",
    energyCode: updates.energyCode ?? "NO",
    priorityCode: updates.priorityCode ?? "NO",
    durationMinutes: updates.durationMinutes ?? null,
    skillIds: updates.skillIds ?? [],
    weight: updates.weight,
    isNew: updates.isNew,
  };
}

function updateGoalTaskCompletion(
  goal: Goal,
  goalId: string,
  projectId: string,
  taskId: string,
  nextCompletedAt: string | null
): Goal {
  if (goal.id !== goalId) return goal;
  let projectChanged = false;
  const updatedProjects = goal.projects.map((project) => {
    if (project.id !== projectId) return project;
    projectChanged = true;
    const updatedTasks = project.tasks.map((task) =>
      task.id === taskId
        ? {
            ...task,
            completedAt: nextCompletedAt,
            stage:
              nextCompletedAt || task.stage !== "PERFECT"
                ? task.stage
                : "PRODUCE",
          }
        : task
    );
    const total = updatedTasks.length;
    const done = updatedTasks.filter((task) => Boolean(task.completedAt)).length;
    const progress = total ? Math.round((done / total) * 100) : 0;
    const schedulerTasks = updatedTasks.map(toSchedulerTask);
    const relatedTaskWeightSum = schedulerTasks.reduce(
      (sum, task) => sum + taskWeight(task),
      0
    );
    const projectWeightValue = projectWeight(
      toSchedulerProject({
        id: project.id,
        priorityCode: project.priorityCode ?? undefined,
        stage: project.stage ?? undefined,
        dueDate: project.dueDate ?? null,
      }),
      relatedTaskWeightSum
    );

    return {
      ...project,
      tasks: updatedTasks,
      progress,
      weight: projectWeightValue,
    };
  });

  if (!projectChanged) return goal;
  const goalProgress =
    updatedProjects.length > 0
      ? Math.round(
          updatedProjects.reduce(
            (sum, project) => sum + (project.progress ?? 0),
            0
          ) / updatedProjects.length
        )
      : 0;

  return {
    ...goal,
    projects: updatedProjects,
    progress: goalProgress,
  };
}

function markRoadmapGoalCompleted(
  roadmaps: RoadmapWithItems[],
  goalId: string
): RoadmapWithItems[] {
  return roadmaps.map((roadmap) => ({
    ...roadmap,
    goals: roadmap.goals.map((goal) =>
      goal.id === goalId ? { ...goal, status: "COMPLETED" } : goal
    ),
    items: roadmap.items.map((item) => ({
      ...item,
      goal:
        item.goal?.id === goalId
          ? { ...item.goal, status: "COMPLETED" }
          : item.goal,
      campaign: item.campaign
        ? {
            ...item.campaign,
            goals: item.campaign.goals.map((goal) =>
              goal.id === goalId ? { ...goal, status: "COMPLETED" } : goal
            ),
          }
        : item.campaign,
    })),
  }));
}

function removeGoalFromPriorityRoadmapItems(
  items: GlobalPriorityRoadmapItem[],
  goalId: string
): GlobalPriorityRoadmapItem[] {
  return items
    .map((item) => {
      if (item.type === "goal") {
        return item.id === goalId ? null : item;
      }

      return {
        ...item,
        goals: (item.goals ?? []).filter((goal) => goal.id !== goalId),
      };
    })
    .filter((item): item is GlobalPriorityRoadmapItem => Boolean(item));
}

type GoalXpAwardResponse = {
  success?: boolean;
  deduped?: boolean;
  inserted?: number;
  surge?: CreatorXpSurgePayload | null;
};

function reportCampaignDrawerXpTiming(
  label: string,
  detail: Record<string, unknown>
) {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") {
    return;
  }
  if (window.localStorage.getItem(CREATOR_MATRIX_XP_DEBUG_STORAGE_KEY) !== "1") {
    return;
  }
  console.info(`Campaign drawer XP timing: ${label}`, detail);
}

function collectGoalCompletionSkillIds(goal: Goal): string[] {
  const skillIds = new Set<string>();

  for (const project of goal.projects ?? []) {
    for (const skillId of project.skillIds ?? []) {
      if (typeof skillId === "string" && skillId.trim()) {
        skillIds.add(skillId.trim());
      }
    }
    for (const task of project.tasks ?? []) {
      if (typeof task.skillId === "string" && task.skillId.trim()) {
        skillIds.add(task.skillId.trim());
      }
    }
  }

  return Array.from(skillIds);
}

async function awardGoalCompletionXp({
  goal,
  completedAt,
  monumentId,
  sourceRect,
}: {
  goal: Goal;
  completedAt: string;
  monumentId: string | null;
  sourceRect?: CreatorXpBurstRect | DOMRect | null;
}): Promise<boolean> {
  const body: Record<string, unknown> = {
    kind: "goal",
    awardKeyBase: `goal:${goal.id}:goal`,
    reversible: {
      occurrenceStem: `goal:${goal.id}:goal`,
    },
    completion: {
      action: "complete",
      sourceType: "GOAL",
      sourceId: goal.id,
      completedAt,
      wasScheduled: false,
    },
  };

  const skillIds = collectGoalCompletionSkillIds(goal);
  if (skillIds.length > 0) {
    body.skillIds = skillIds;
  }
  if (monumentId) {
    body.monumentIds = [monumentId];
  }

  try {
    const response = await fetch("/api/xp/award", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      console.error("Failed to award XP for goal completion", await response.text());
      return false;
    }

    const payload = (await response.json().catch(() => null)) as
      | GoalXpAwardResponse
      | null;
    if (!payload?.success) {
      return false;
    }
    if (payload.deduped || (payload.inserted ?? 0) <= 0) {
      return true;
    }

    const fallbackGoalSurge = buildCreatorXpSurgePayload({
      sourceType: "GOAL",
      sourceTitle: goal.title,
      sourceIcon: goal.emoji ?? goal.monumentEmoji ?? null,
    });
    const goalSurge = payload.surge
      ? {
          ...fallbackGoalSurge,
          ...payload.surge,
          title: payload.surge.title ?? fallbackGoalSurge.title,
          sourceIcon:
            payload.surge.sourceIcon ??
            fallbackGoalSurge.sourceIcon ??
            goal.emoji ??
            goal.monumentEmoji ??
            null,
          displayXp: payload.surge.displayXp ?? fallbackGoalSurge.displayXp,
          currentLevel:
            payload.surge.currentLevel ?? fallbackGoalSurge.currentLevel ?? null,
          progressFrom:
            payload.surge.progressFrom ?? fallbackGoalSurge.progressFrom,
          progressTo: payload.surge.progressTo ?? fallbackGoalSurge.progressTo,
          levelBreak: payload.surge.levelBreak ?? fallbackGoalSurge.levelBreak,
        }
      : fallbackGoalSurge;

    dispatchCreatorXpRewardVisual({
      surge: goalSurge,
      completedAt,
      sourceRect,
      sourceOrigin: sourceRect ? "card" : undefined,
      amount: goalSurge.displayXp ?? undefined,
      kind: "goal_complete",
      burstId: `goal:${goal.id}:${completedAt}`,
    });
    reportCampaignDrawerXpTiming("goal visual dispatch", {
      goalId: goal.id,
      visualDispatchAt: performance.now(),
      inserted: payload.inserted ?? 0,
      hasServerSurge: Boolean(payload.surge),
    });
    return true;
  } catch (error) {
    console.error("Failed to award XP for goal completion", error);
    return false;
  }
}

async function reverseCampaignDrawerXp(occurrenceStem: string) {
  try {
    const response = await fetch("/api/xp/reverse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ occurrenceStem }),
    });
    if (!response.ok) {
      console.error("Failed to reverse campaign drawer XP", await response.text());
      return false;
    }
    return true;
  } catch (error) {
    console.error("Failed to reverse campaign drawer XP", error);
    return false;
  }
}

async function awardCampaignDrawerTaskCompletionXp({
  task,
  completedAt,
  sourceRect,
}: {
  task: Task;
  completedAt: string;
  sourceRect?: CreatorXpBurstRect | DOMRect | null;
}) {
  const body: Record<string, unknown> = {
    kind: "task",
    amount: 1,
    awardKeyBase: `task:${task.id}:complete`,
    reversible: {
      occurrenceStem: `task:${task.id}:complete`,
    },
    completion: {
      action: "complete",
      sourceType: "TASK",
      sourceId: task.id,
      completedAt,
      wasScheduled: false,
    },
  };

  if (task.skillId) {
    body.skillIds = [task.skillId];
  }

  try {
    const response = await fetch("/api/xp/award", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      console.error("Failed to award XP for campaign drawer task completion", await response.text());
      return false;
    }

    const payload = (await response.json().catch(() => null)) as
      | GoalXpAwardResponse
      | null;
    if (!payload?.success) {
      return false;
    }
    if (payload.deduped || (payload.inserted ?? 0) <= 0 || !payload.surge) {
      return true;
    }

    dispatchCreatorXpRewardVisual({
      surge: {
        sourceType: "TASK",
        ...payload.surge,
        title: payload.surge.title ?? task.name,
        sourceIcon: payload.surge.sourceIcon ?? task.skillIcon ?? null,
        displayXp: payload.surge.displayXp ?? undefined,
        currentLevel: payload.surge.currentLevel ?? null,
      },
      completedAt,
      sourceRect,
      sourceOrigin: sourceRect ? "card" : undefined,
      amount: payload.surge.displayXp ?? undefined,
      kind: "task_complete",
      burstId: `campaign-drawer:task:${task.id}:${completedAt}`,
    });
    reportCampaignDrawerXpTiming("task visual dispatch", {
      taskId: task.id,
      visualDispatchAt: performance.now(),
      inserted: payload.inserted ?? 0,
    });
    return true;
  } catch (error) {
    console.error("Failed to award XP for campaign drawer task completion", error);
    return false;
  }
}

const SCHEDULER_PRIORITY_MAP: Record<string, string> = {
  NO: "NO",
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  CRITICAL: "Critical",
  "ULTRA-CRITICAL": "Ultra",
};

const TASK_STAGE_MAP: Record<string, string> = {
  PREPARE: "Prepare",
  PRODUCE: "Produce",
  PERFECT: "Perfect",
};

const COMPLETED_PROJECT_STAGES = new Set([
  "RELEASE",
  "COMPLETE",
  "COMPLETED",
  "DONE",
]);

const NORMALIZED_PRIORITY_VALUES = new Set([
  "NO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
  "ULTRA-CRITICAL",
]);
const NORMALIZED_ENERGY_VALUES = new Set([
  "NO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "ULTRA",
  "EXTREME",
]);
const GOAL_SMALL_GRID_CLASS =
  "goal-grid goal-grid--small grid w-full max-w-full grid-cols-5 gap-1 overflow-visible px-0 py-0.5";
const GOAL_GRID_CLASS =
  "-mx-3 grid grid-cols-3 gap-2.5 px-3 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6";
const GOAL_GRID_MIN_HEIGHT_CLASS = "min-h-[112px] sm:min-h-[260px]";
const GOAL_PANEL_CONTENT_CLASS = "px-0 py-0.5 sm:px-1.5 sm:py-1.5";
const GOAL_REVEAL_CLASS = "monument-goal-reveal";
const RECENTLY_COMPLETED_GOAL_HOLD_MS = 1100;



const normalizePriorityCode = (value?: string | null): string => {
  if (typeof value !== "string") return "NO";
  const upper = value.toUpperCase();
  return NORMALIZED_PRIORITY_VALUES.has(upper) ? upper : "NO";
};

const normalizeEnergyCode = (value?: string | null): string => {
  if (typeof value !== "string") return "NO";
  const upper = value.toUpperCase();
  return NORMALIZED_ENERGY_VALUES.has(upper) ? upper : "NO";
};

const extractLookupName = (
  field: { name?: string | null } | string | null | undefined
) => {
  if (!field) return null;
  if (typeof field === "string") return field;
  if (typeof field === "object" && "name" in field) {
    const candidate = field.name;
    return typeof candidate === "string" ? candidate : null;
  }
  return null;
};

const isProjectStageComplete = (stage?: string | null): boolean => {
  if (typeof stage !== "string") return false;
  return COMPLETED_PROJECT_STAGES.has(stage.toUpperCase());
};

function mapSchedulerPriority(priority?: string | null): string {
  if (typeof priority !== "string") return "NO";
  const upper = priority.toUpperCase();
  return SCHEDULER_PRIORITY_MAP[upper] || "NO";
}

function mapSchedulerTaskStage(stage?: string | null): string {
  if (typeof stage !== "string") return "Produce";
  const upper = stage.toUpperCase();
  return TASK_STAGE_MAP[upper] || "Produce";
}

function toSchedulerTask(task: {
  id: string;
  name: string;
  stage: string;
  priorityCode?: string | null;
}): TaskLite {
  return {
    id: task.id,
    name: task.name,
    stage: mapSchedulerTaskStage(task.stage),
    priority: mapSchedulerPriority(task.priorityCode ?? null),
    duration_min: 0,
    energy: null,
  };
}

function toSchedulerProject(project: {
  id: string;
  priorityCode?: string | null;
  stage?: string | null;
  dueDate?: string | null;
}): ProjectLite {
  return {
    id: project.id,
    priority: mapSchedulerPriority(project.priorityCode ?? null),
    stage: project.stage ?? "BUILD",
    due_date: project.dueDate ?? null,
  };
}

type GoalsSourceType = "monument" | "circle" | "area";

function getGoalOwnerColumn(sourceType: GoalsSourceType) {
  if (sourceType === "circle") return "circle_id";
  if (sourceType === "area") return "area_id";
  return "monument_id";
}

function getGoalsOwnerLabel(sourceType: GoalsSourceType) {
  if (sourceType === "circle") return "Circle";
  if (sourceType === "area") return "area";
  return "monument";
}

function isGoalLinkedToSource(
  sourceType: GoalsSourceType,
  sourceId: string | null,
  goal: {
    monumentId?: string | null;
    circleId?: string | null;
    areaId?: string | null;
    monument_id?: string | null;
    circle_id?: string | null;
    area_id?: string | null;
  }
) {
  if (!sourceId) return false;
  if (sourceType === "circle") {
    return (goal.circleId ?? goal.circle_id ?? null) === sourceId;
  }
  if (sourceType === "area") {
    return (goal.areaId ?? goal.area_id ?? null) === sourceId;
  }
  return (goal.monumentId ?? goal.monument_id ?? null) === sourceId;
}

async function fetchGoalsWithRelationsForSource(
  sourceType: GoalsSourceType,
  sourceId: string,
  userId: string
) {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [] as GoalRowWithRelations[];

  const ownerColumn = getGoalOwnerColumn(sourceType);

  let query = supabase
    .from("goals")
    .select(GOAL_RELATIONS_BASE_SELECT)
    .eq("user_id", userId)
    .eq(ownerColumn, sourceId);

  if (sourceType === "area") {
    query = query.is("monument_id", null);
  }

  const { data, error } = await query.order("created_at", {
    ascending: false,
  });

  if (error) {
    console.error(`Error fetching ${sourceType} goals:`, error);
    return [];
  }
  return data ?? [];
}

async function fetchGoalsFullRelationsForSource(
  sourceType: GoalsSourceType,
  sourceId: string,
  userId: string
) {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [] as GoalRowWithRelations[];

  const ownerColumn = getGoalOwnerColumn(sourceType);
  const ownerLabel = getGoalsOwnerLabel(sourceType);
  const runQuery = (select: string) => {
    let query = supabase
      .from("goals")
      .select(select)
      .eq("user_id", userId)
      .eq(ownerColumn, sourceId);

    if (sourceType === "area") {
      query = query.is("monument_id", null);
    }

    return query.order("created_at", { ascending: false });
  };

  const variants = [
    { description: "enum column project fetch", select: GOAL_RELATIONS_SELECT },
    {
      description: "lookup relation project fetch",
      select: GOAL_RELATIONS_SELECT,
    },
  ];

  for (const variant of variants) {
    const { data, error } = await runQuery(variant.select);
    if (!error) {
      return data ?? [];
    }
    console.warn(
      `${ownerLabel} goal relation fetch variant failed (${variant.description}):`,
      error
    );
  }

  console.warn(`Falling back to basic ${sourceType} goal relation fetch`);

  const fallback = await runQuery(GOAL_RELATIONS_BASE_SELECT);
  if (fallback.error) {
    console.error(`Error fetching ${sourceType} goal relations:`, fallback.error);
    return [];
  }
  return fallback.data ?? [];
}

async function fetchGoalWithRelationsById(
  goalId: string,
  userId: string,
  sourceType: GoalsSourceType,
  sourceId: string
) {
  const supabase = getSupabaseBrowser();
  if (!supabase) return null;

  const ownerColumn = getGoalOwnerColumn(sourceType);
  const runQuery = (select: string) =>
    supabase
      .from("goals")
      .select(select)
      .eq("id", goalId)
      .eq("user_id", userId)
      .eq(ownerColumn, sourceId)
      .single();

  const variants = [
    { description: "enum column goal display fetch", select: GOAL_RELATIONS_SELECT },
    {
      description: "lookup relation goal display fetch",
      select: GOAL_RELATIONS_SELECT,
    },
  ];

  for (const variant of variants) {
    const { data, error } = await runQuery(variant.select);

    if (!error && data) {
      return data as GoalRowWithRelations;
    }

    if (error) {
      console.warn(
        `Goal display fetch variant failed (${variant.description}):`,
        error
      );
    }
  }

  const fallback = await runQuery(GOAL_RELATIONS_BASE_SELECT);

  if (fallback.error) {
    console.error("Error fetching goal for display:", fallback.error);
    return null;
  }

  return (fallback.data as GoalRowWithRelations | null) ?? null;
}

function sortGoalsForDisplay(goals: Goal[]): Goal[] {
  goals.sort((a, b) => {
    const w = (b.weight ?? 0) - (a.weight ?? 0);
    if (w !== 0) return w;
    const ad = Date.parse(a.updatedAt);
    const bd = Date.parse(b.updatedAt);
    if (Number.isFinite(ad) && Number.isFinite(bd) && ad !== bd) {
      return bd - ad;
    }
    return a.title.localeCompare(b.title);
  });
  return goals;
}

async function fetchTrueRoadmapsForMonument(
  userId: string,
  monumentId: string,
  options: { reconcile?: boolean } = {}
): Promise<RoadmapWithItems[]> {
  if (options.reconcile) {
    await ensureMonumentGoalsInTrueRoadmap(userId, monumentId).catch((err) => {
      console.error("Error reconciling true monument roadmap:", err);
    });
  }

  const allRoadmapsWithItems = await listRoadmapsWithItems(userId).catch(
    (err) => {
      console.error("Error fetching true monument roadmaps:", err);
      return [];
    }
  );

  return allRoadmapsWithItems.filter(
    (roadmap) => roadmap.monument_id === monumentId
  );
}

async function fetchTrueRoadmapsForArea(
  userId: string,
  areaId: string,
  options: { reconcile?: boolean } = {}
): Promise<RoadmapWithItems[]> {
  if (options.reconcile) {
    await ensureAreaGoalsInTrueRoadmap(userId, areaId).catch((err) => {
      console.error("Error reconciling true area roadmap:", err);
    });
  }

  const allRoadmapsWithItems = await listRoadmapsWithItems(userId).catch(
    (err) => {
      console.error("Error fetching true area roadmaps:", err);
      return [];
    }
  );

  return allRoadmapsWithItems.filter((roadmap) => roadmap.area_id === areaId);
}

type MonumentPriorityGoalRow = {
  id: string;
  name?: string | null;
  emoji?: string | null;
  monument_id?: string | null;
  circle_id?: string | null;
  area_id?: string | null;
  roadmap_id?: string | null;
  status?: string | null;
  priority?: string | null;
  priority_code?: string | null;
  priority_order?: number | string | null;
  global_rank?: number | string | null;
  priority_rank?: number | string | null;
  created_at?: string | null;
  monument?: {
    emoji?: string | null;
  } | null;
};

type MonumentPriorityCampaignRow = {
  id: string;
  name?: string | null;
  description?: string | null;
  emoji?: string | null;
  priority_code?: string | null;
  priority_order?: number | string | null;
  scheduling_state?: string | null;
  position?: number | string | null;
  roadmap_id?: string | null;
  primary_monument_id?: string | null;
  primary_circle_id?: string | null;
  primary_area_id?: string | null;
  created_at?: string | null;
};

type MonumentPriorityCampaignGoalRow = {
  campaign_id: string;
  goal_id: string;
  position?: number | string | null;
  created_at?: string | null;
};

async function fetchAreaPriorityRoadmapItems(
  userId: string,
  areaId: string
): Promise<GlobalPriorityRoadmapItem[]> {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("goals")
    .select(
      "id,name,emoji,monument_id,circle_id,area_id,roadmap_id,status,priority,priority_code,priority_order,global_rank,priority_rank,created_at,monument:monuments(emoji)"
    )
    .eq("user_id", userId)
    .eq("area_id", areaId)
    .is("monument_id", null)
    .order("priority_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error fetching Area priority goals:", error);
    return [];
  }

  const goalRows = ((data ?? []) as MonumentPriorityGoalRow[]).filter(
    (goal) => normalizeGoalStatus(goal.status) !== "COMPLETED"
  );

  return sortGlobalPriorityItems(
    goalRows.map((goal) => {
      const normalizedGoal = normalizeMonumentPriorityGoal(goal);

      return {
        id: goal.id,
        type: "goal" as const,
        name: normalizedGoal.name,
        emoji: normalizedGoal.emoji,
        monumentId: normalizedGoal.monumentId,
        areaId: normalizedGoal.areaId,
        monumentEmoji: normalizedGoal.monumentEmoji,
        priority: normalizedGoal.priority,
        priorityOrder: normalizedGoal.priorityOrder,
        globalRank: normalizedGoal.globalRank,
        priorityRank: normalizedGoal.priorityRank,
        createdAt: normalizedGoal.createdAt,
      };
    })
  );
}

type CircleHabitSkillRow = {
  id?: string | null;
  name?: string | null;
  icon?: string | null;
  monument_id?: string | null;
};

type CircleHabitGoalRow = {
  id?: string | null;
  monument_id?: string | null;
};

type CircleHabitRoadmapRow = {
  id: string;
  name?: string | null;
  habit_type?: string | null;
  global_order?: number | string | null;
  skill_id?: string | null;
  goal_id?: string | null;
  routine_id?: string | null;
  routine_position?: number | string | null;
  duration_minutes?: number | null;
  energy?: string | null;
  recurrence_mode?: string | null;
  current_streak_days?: number | null;
  last_completed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  circle_id?: string | null;
  skill?: CircleHabitSkillRow | CircleHabitSkillRow[] | null;
  goal?: CircleHabitGoalRow | CircleHabitGoalRow[] | null;
};

type MonumentPrioritySupabaseClient = NonNullable<
  ReturnType<typeof getSupabaseBrowser>
> & {
  rpc(
    fn: "save_global_priority_order",
    args: { p_items: GlobalPriorityOrderPayloadItem[] }
  ): Promise<{ error: { message?: string } | null }>;
};

function comparePriorityRoadmapText(a?: string | null, b?: string | null) {
  return (a ?? "").localeCompare(b ?? "");
}

function normalizeMonumentPriorityGoal(
  goal: MonumentPriorityGoalRow,
  campaignGoal?: MonumentPriorityCampaignGoalRow
): RoadmapPriorityGoal {
  return {
    id: goal.id,
    name: (goal.name ?? "").trim() || "Untitled Goal",
    emoji: goal.emoji ?? null,
    monumentId: goal.monument_id ?? null,
    areaId: goal.area_id ?? null,
    monumentEmoji: goal.monument?.emoji ?? null,
    priority: normalizePriority(goal.priority_code ?? goal.priority),
    status: goal.status ?? null,
    globalRank: parseGlobalRank(goal.global_rank),
    priorityOrder: parseGlobalRank(goal.priority_order),
    priorityRank: parseGlobalRank(goal.priority_rank),
    campaignPosition: parseGlobalRank(campaignGoal?.position),
    campaignGoalCreatedAt: campaignGoal?.created_at ?? null,
    createdAt: goal.created_at ?? null,
  };
}

function compareMonumentPriorityCampaignGoals(
  a: RoadmapPriorityGoal,
  b: RoadmapPriorityGoal
) {
  const priorityDelta =
    PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority);
  if (priorityDelta !== 0) return priorityDelta;

  const orderDelta = compareNullableRank(
    a.priorityOrder ?? a.priorityRank,
    b.priorityOrder ?? b.priorityRank
  );
  if (orderDelta !== 0) return orderDelta;

  const campaignPositionDelta = compareNullableRank(
    a.campaignPosition,
    b.campaignPosition
  );
  if (campaignPositionDelta !== 0) return campaignPositionDelta;

  const campaignCreatedDelta = comparePriorityRoadmapText(
    a.campaignGoalCreatedAt,
    b.campaignGoalCreatedAt
  );
  if (campaignCreatedDelta !== 0) return campaignCreatedDelta;

  const createdDelta = comparePriorityRoadmapText(a.createdAt, b.createdAt);
  if (createdDelta !== 0) return createdDelta;

  return comparePriorityRoadmapText(a.id, b.id);
}

function compareNullableRank(a?: number, b?: number) {
  const aValue =
    typeof a === "number" && Number.isFinite(a) && a > 0
      ? a
      : Number.POSITIVE_INFINITY;
  const bValue =
    typeof b === "number" && Number.isFinite(b) && b > 0
      ? b
      : Number.POSITIVE_INFINITY;

  if (aValue === bValue) return 0;
  return aValue < bValue ? -1 : 1;
}

function dedupeMonumentPriorityGoals(goals: RoadmapPriorityGoal[]) {
  const goalsById = new Map<string, RoadmapPriorityGoal>();

  for (const goal of goals) {
    const existingGoal = goalsById.get(goal.id);
    goalsById.set(
      goal.id,
      existingGoal
        ? {
            ...goal,
            ...existingGoal,
            emoji: existingGoal.emoji ?? goal.emoji,
            monumentId: existingGoal.monumentId ?? goal.monumentId,
            monumentName: existingGoal.monumentName ?? goal.monumentName,
            monumentIcon: existingGoal.monumentIcon ?? goal.monumentIcon,
            monumentEmoji: existingGoal.monumentEmoji ?? goal.monumentEmoji,
            skills: existingGoal.skills ?? goal.skills,
            globalRank: existingGoal.globalRank ?? goal.globalRank,
            priorityOrder: existingGoal.priorityOrder ?? goal.priorityOrder,
            priorityRank: existingGoal.priorityRank ?? goal.priorityRank,
            campaignPosition:
              existingGoal.campaignPosition ?? goal.campaignPosition,
            campaignGoalCreatedAt:
              existingGoal.campaignGoalCreatedAt ?? goal.campaignGoalCreatedAt,
            createdAt: existingGoal.createdAt ?? goal.createdAt,
          }
        : goal
    );
  }

  return Array.from(goalsById.values()).sort(compareMonumentPriorityCampaignGoals);
}

function dedupeMonumentPriorityStandaloneGoals(
  items: GlobalPriorityRoadmapItem[],
  monumentId?: string | null
) {
  const goalsById = new Map<string, GlobalPriorityRoadmapItem>();

  for (const item of items) {
    if (item.type !== "goal") continue;
    if (monumentId && item.monumentId !== monumentId) continue;

    const existing = goalsById.get(item.id);
    goalsById.set(
      item.id,
      existing
        ? {
            ...item,
            ...existing,
            emoji: existing.emoji ?? item.emoji,
            monumentId: existing.monumentId ?? item.monumentId,
            monumentName: existing.monumentName ?? item.monumentName,
            monumentIcon: existing.monumentIcon ?? item.monumentIcon,
            monumentEmoji: existing.monumentEmoji ?? item.monumentEmoji,
            skills: existing.skills ?? item.skills,
            priorityOrder: existing.priorityOrder ?? item.priorityOrder,
            globalRank: existing.globalRank ?? item.globalRank,
            priorityRank: existing.priorityRank ?? item.priorityRank,
            position: existing.position ?? item.position,
            createdAt: existing.createdAt ?? item.createdAt,
          }
        : item
    );
  }

  return Array.from(goalsById.values());
}

function getMonumentPriorityCampaignId(item: GlobalPriorityRoadmapItem) {
  return item.sourceIds?.[0] ?? item.id;
}

function getMonumentPriorityCampaignNameKey(item: GlobalPriorityRoadmapItem) {
  return item.name.trim().toLowerCase().replace(/\s+/g, " ");
}

function getVisibleMonumentPriorityCampaignGoals(
  goals: RoadmapPriorityGoal[],
  monumentId?: string | null
) {
  return goals.filter(
    (goal) =>
      (!monumentId || goal.monumentId === monumentId) &&
      normalizeGoalStatus(goal.status) !== "COMPLETED"
  );
}

function hasOverlappingMonumentPriorityCampaignGoals(
  a: GlobalPriorityRoadmapItem,
  b: GlobalPriorityRoadmapItem
) {
  const aGoalIds = new Set((a.goals ?? []).map((goal) => goal.id));
  if (aGoalIds.size === 0) return false;

  return (b.goals ?? []).some((goal) => aGoalIds.has(goal.id));
}

function compareMonumentPriorityCampaignPreference(
  a: GlobalPriorityRoadmapItem,
  b: GlobalPriorityRoadmapItem,
  monumentId?: string | null
) {
  const aPrimary = monumentId && a.monumentId === monumentId ? 1 : 0;
  const bPrimary = monumentId && b.monumentId === monumentId ? 1 : 0;
  if (aPrimary !== bPrimary) return bPrimary - aPrimary;

  const goalCountDelta = (b.goals?.length ?? 0) - (a.goals?.length ?? 0);
  if (goalCountDelta !== 0) return goalCountDelta;

  const aHasEmoji = a.emoji?.trim() ? 1 : 0;
  const bHasEmoji = b.emoji?.trim() ? 1 : 0;
  if (aHasEmoji !== bHasEmoji) return bHasEmoji - aHasEmoji;

  const orderDelta = compareNullableRank(
    a.priorityOrder ?? a.position,
    b.priorityOrder ?? b.position
  );
  if (orderDelta !== 0) return orderDelta;

  const createdDelta = comparePriorityRoadmapText(a.createdAt, b.createdAt);
  if (createdDelta !== 0) return createdDelta;

  return comparePriorityRoadmapText(
    getMonumentPriorityCampaignId(a),
    getMonumentPriorityCampaignId(b)
  );
}

function mergeMonumentPriorityCampaignGroup(
  items: GlobalPriorityRoadmapItem[],
  monumentId?: string | null
) {
  const preferred = [...items].sort((a, b) =>
    compareMonumentPriorityCampaignPreference(a, b, monumentId)
  )[0];
  const preferredId = getMonumentPriorityCampaignId(preferred);
  const sourceIds = new Set<string>([preferredId]);

  for (const item of items) {
    sourceIds.add(getMonumentPriorityCampaignId(item));
    for (const sourceId of item.sourceIds ?? []) {
      sourceIds.add(sourceId);
    }
  }

  return {
    ...preferred,
    id: preferredId,
    sourceIds: Array.from(sourceIds),
    goals: dedupeMonumentPriorityGoals(
      items.flatMap((item) => item.goals ?? [])
    ),
  };
}

function mergeOverlappingMonumentPriorityCampaignNames(
  items: GlobalPriorityRoadmapItem[],
  monumentId?: string | null
) {
  const campaignsByName = new Map<string, GlobalPriorityRoadmapItem[]>();

  for (const item of items) {
    const nameKey = getMonumentPriorityCampaignNameKey(item);
    const campaigns = campaignsByName.get(nameKey) ?? [];
    campaigns.push(item);
    campaignsByName.set(nameKey, campaigns);
  }

  const mergedCampaigns: GlobalPriorityRoadmapItem[] = [];

  for (const campaigns of campaignsByName.values()) {
    const visitedIndexes = new Set<number>();

    for (let index = 0; index < campaigns.length; index += 1) {
      if (visitedIndexes.has(index)) continue;

      const componentIndexes = [index];
      const queue = [index];
      visitedIndexes.add(index);

      while (queue.length > 0) {
        const currentIndex = queue.shift();
        if (currentIndex === undefined) continue;

        for (let nextIndex = 0; nextIndex < campaigns.length; nextIndex += 1) {
          if (visitedIndexes.has(nextIndex)) continue;
          if (
            !hasOverlappingMonumentPriorityCampaignGoals(
              campaigns[currentIndex],
              campaigns[nextIndex]
            )
          ) {
            continue;
          }

          visitedIndexes.add(nextIndex);
          componentIndexes.push(nextIndex);
          queue.push(nextIndex);
        }
      }

      mergedCampaigns.push(
        mergeMonumentPriorityCampaignGroup(
          componentIndexes.map((componentIndex) => campaigns[componentIndex]),
          monumentId
        )
      );
    }
  }

  return mergedCampaigns;
}

function mergeMonumentPriorityCampaignItems(
  items: GlobalPriorityRoadmapItem[],
  monumentId?: string | null
): GlobalPriorityRoadmapItem[] {
  const campaignsById = new Map<string, GlobalPriorityRoadmapItem>();

  for (const item of items) {
    if (item.type !== "campaign") continue;

    const campaignId = getMonumentPriorityCampaignId(item);
    const itemGoals = dedupeMonumentPriorityGoals(
      getVisibleMonumentPriorityCampaignGoals(item.goals ?? [], monumentId)
    );
    const campaignItem: GlobalPriorityRoadmapItem = {
      ...item,
      id: campaignId,
      sourceIds: Array.from(new Set([campaignId, ...(item.sourceIds ?? [])])),
      goals: itemGoals,
    };
    const existing = campaignsById.get(campaignId);
    if (!existing) {
      campaignsById.set(campaignId, campaignItem);
      continue;
    }

    campaignsById.set(
      campaignId,
      mergeMonumentPriorityCampaignGroup([existing, campaignItem], monumentId)
    );
  }

  const campaignItems = Array.from(campaignsById.values()).filter(
    (campaign) => (campaign.goals ?? []).length > 0
  );

  return mergeOverlappingMonumentPriorityCampaignNames(campaignItems, monumentId);
}

function finalizeMonumentPriorityRoadmapItems(
  items: GlobalPriorityRoadmapItem[],
  monumentId?: string | null
) {
  const visibleCampaignItems = mergeMonumentPriorityCampaignItems(
    items,
    monumentId
  );
  const visibleCampaignGoalIds = new Set<string>(
    visibleCampaignItems.flatMap((campaign) =>
      (campaign.goals ?? []).map((goal) => goal.id)
    )
  );
  const standaloneGoalItems = dedupeMonumentPriorityStandaloneGoals(
    items,
    monumentId
  ).filter((goal) => !visibleCampaignGoalIds.has(goal.id));

  return sortGlobalPriorityItems([...visibleCampaignItems, ...standaloneGoalItems]);
}

function mapGoalProjectToRoadmapPriorityProject(
  project: Project
): RoadmapPriorityProject {
  const tasks: RoadmapPriorityTask[] = project.tasks.map((task) => ({
    id: task.id,
    name: task.name?.trim() || "Untitled Task",
    skillId: task.skillId ?? null,
    skillIcon: task.skillIcon ?? null,
    priority: normalizePriority(task.priorityCode),
    energy: task.energyCode ?? null,
    stage: task.stage ?? null,
    completedAt: task.completedAt ?? null,
  }));
  const taskSkillIds = tasks.map((task) => task.skillId ?? null);

  return {
    id: project.id,
    name: project.name?.trim() || "Untitled Project",
    emoji: project.emoji ?? null,
    skillId: project.skillIds?.[0] ?? taskSkillIds.find(Boolean) ?? null,
    skillIcon:
      project.emoji ?? tasks.find((task) => task.skillIcon)?.skillIcon ?? null,
    skillIds: project.skillIds ?? [],
    taskSkillIds,
    priority: normalizePriority(project.priorityCode),
    energy: project.energyCode ?? project.energy ?? null,
    stage: project.status === "Done" ? "RELEASE" : project.stage ?? null,
    completedAt: null,
    globalRank: project.globalRank ?? undefined,
    tasks,
  };
}

function enrichMonumentPriorityItemsWithGoalRelations(
  items: GlobalPriorityRoadmapItem[],
  goals: Goal[]
): GlobalPriorityRoadmapItem[] {
  if (goals.length === 0) return items;

  const goalsById = new Map(goals.map((goal) => [goal.id, goal]));
  const mapGoalProjects = (goalId: string) =>
    goalsById.get(goalId)?.projects.map(mapGoalProjectToRoadmapPriorityProject);

  return items.map((item) => {
    if (item.type === "campaign") {
      return {
        ...item,
        goals: item.goals?.map((goal) => ({
          ...goal,
          projects: mapGoalProjects(goal.id) ?? goal.projects,
        })),
      };
    }

    return {
      ...item,
      projects: mapGoalProjects(item.id) ?? item.projects,
    };
  });
}

async function fetchMonumentPriorityRoadmapItems(
  userId: string
): Promise<GlobalPriorityRoadmapItem[]> {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [];

  const [goalsResult, campaignsResult] = await Promise.all([
    supabase
      .from("goals")
      .select(
        "id,name,emoji,monument_id,circle_id,area_id,roadmap_id,status,priority,priority_code,priority_order,global_rank,priority_rank,created_at,monument:monuments(emoji)"
      )
      .eq("user_id", userId)
      .is("circle_id", null),
    supabase
      .from("campaigns")
      .select(
        "id,name,description,emoji,priority_code,priority_order,scheduling_state,position,roadmap_id,primary_monument_id,primary_circle_id,primary_area_id,created_at"
      )
      .eq("user_id", userId)
      .order("position", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
  ]);

  if (goalsResult.error) {
    console.error("Error fetching Monument priority goals:", goalsResult.error);
    return [];
  }
  if (campaignsResult.error) {
    console.error(
      "Error fetching Monument priority campaigns:",
      campaignsResult.error
    );
    return [];
  }

  const goalRows = ((goalsResult.data ?? []) as MonumentPriorityGoalRow[]).filter(
    (goal) => normalizeGoalStatus(goal.status) !== "COMPLETED"
  );
  const campaignRows = (campaignsResult.data ?? []) as MonumentPriorityCampaignRow[];
  const campaignIds = campaignRows.map((campaign) => campaign.id);
  const campaignGoalRows =
    campaignIds.length > 0
      ? await supabase
          .from("campaign_goals")
          .select("campaign_id,goal_id,position,created_at")
          .eq("user_id", userId)
          .in("campaign_id", campaignIds)
          .order("position", { ascending: true, nullsFirst: false })
      : { data: [], error: null };

  if (campaignGoalRows.error) {
    console.error(
      "Error fetching Monument priority campaign goals:",
      campaignGoalRows.error
    );
    return [];
  }

  const goalsById = new Map(goalRows.map((goal) => [goal.id, goal]));
  const campaignGoalIds = new Set(
    ((campaignGoalRows.data ?? []) as MonumentPriorityCampaignGoalRow[]).map(
      (campaignGoal) => campaignGoal.goal_id
    )
  );
  const campaignGoalsByCampaignId = new Map<
    string,
    MonumentPriorityCampaignGoalRow[]
  >();
  for (const campaignGoal of
    (campaignGoalRows.data ?? []) as MonumentPriorityCampaignGoalRow[]) {
    const goals = campaignGoalsByCampaignId.get(campaignGoal.campaign_id) ?? [];
    goals.push(campaignGoal);
    campaignGoalsByCampaignId.set(campaignGoal.campaign_id, goals);
  }

  const campaignItems: GlobalPriorityRoadmapItem[] = [];
  for (const campaign of campaignRows) {
    const nestedGoals = (campaignGoalsByCampaignId.get(campaign.id) ?? [])
      .map((campaignGoal) => {
        const goal = goalsById.get(campaignGoal.goal_id);
        if (!goal) return null;
        return normalizeMonumentPriorityGoal(goal, campaignGoal);
      })
      .filter(
        (goal): goal is RoadmapPriorityGoal =>
          goal !== null && normalizeGoalStatus(goal.status) !== "COMPLETED"
      )
      .sort(compareMonumentPriorityCampaignGoals);

    if (nestedGoals.length === 0) continue;

    campaignItems.push({
      id: campaign.id,
      type: "campaign",
      sourceIds: [campaign.id],
      name: (campaign.name ?? "").trim() || "Untitled Campaign",
      emoji: campaign.emoji ?? null,
      monumentId: campaign.primary_monument_id ?? null,
      priority: normalizeCampaignPriority(campaign.priority_code),
      priorityOrder: parseGlobalRank(campaign.priority_order),
      position: parseGlobalRank(campaign.position),
      createdAt: campaign.created_at ?? null,
      goals: nestedGoals,
    });
  }

  const standaloneGoalItems: GlobalPriorityRoadmapItem[] = goalRows
    .filter((goal) => !campaignGoalIds.has(goal.id))
    .map((goal) => {
      const normalizedGoal = normalizeMonumentPriorityGoal(goal);

      return {
        id: goal.id,
        type: "goal",
        name: normalizedGoal.name,
        emoji: normalizedGoal.emoji,
        monumentId: normalizedGoal.monumentId,
        monumentEmoji: normalizedGoal.monumentEmoji,
        priority: normalizedGoal.priority,
        priorityOrder: normalizedGoal.priorityOrder,
        globalRank: normalizedGoal.globalRank,
        priorityRank: normalizedGoal.priorityRank,
        createdAt: normalizedGoal.createdAt,
      };
    });

  return sortGlobalPriorityItems([
    ...mergeMonumentPriorityCampaignItems(campaignItems),
    ...standaloneGoalItems,
  ]);
}

function firstRelatedRow<T>(value?: T | T[] | null): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }

  return value ?? null;
}

async function fetchCirclePriorityRoadmapItems(
  userId: string,
  circleId: string
): Promise<GlobalPriorityRoadmapItem[]> {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [];

  const [goalsResult, campaignsResult] = await Promise.all([
    supabase
      .from("goals")
      .select(
        "id,name,emoji,monument_id,circle_id,area_id,roadmap_id,status,priority,priority_code,priority_order,global_rank,priority_rank,created_at,monument:monuments(emoji)"
      )
      .eq("user_id", userId)
      .eq("circle_id", circleId),
    supabase
      .from("campaigns")
      .select(
        "id,name,description,emoji,priority_code,priority_order,scheduling_state,position,roadmap_id,primary_monument_id,primary_circle_id,primary_area_id,created_at"
      )
      .eq("user_id", userId)
      .eq("primary_circle_id", circleId)
      .order("position", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
  ]);

  if (goalsResult.error) {
    console.error("Error fetching Circle priority goals:", goalsResult.error);
    return [];
  }
  if (campaignsResult.error) {
    console.error(
      "Error fetching Circle priority campaigns:",
      campaignsResult.error
    );
    return [];
  }

  const goalRows = ((goalsResult.data ?? []) as MonumentPriorityGoalRow[]).filter(
    (goal) => normalizeGoalStatus(goal.status) !== "COMPLETED"
  );
  const campaignRows = (campaignsResult.data ?? []) as MonumentPriorityCampaignRow[];
  const campaignIds = campaignRows.map((campaign) => campaign.id);
  const campaignGoalRows =
    campaignIds.length > 0
      ? await supabase
          .from("campaign_goals")
          .select("campaign_id,goal_id,position,created_at")
          .eq("user_id", userId)
          .in("campaign_id", campaignIds)
          .order("position", { ascending: true, nullsFirst: false })
      : { data: [], error: null };

  if (campaignGoalRows.error) {
    console.error(
      "Error fetching Circle priority campaign goals:",
      campaignGoalRows.error
    );
    return [];
  }

  const goalsById = new Map(goalRows.map((goal) => [goal.id, goal]));
  const campaignGoalIds = new Set(
    ((campaignGoalRows.data ?? []) as MonumentPriorityCampaignGoalRow[]).map(
      (campaignGoal) => campaignGoal.goal_id
    )
  );
  const campaignGoalsByCampaignId = new Map<
    string,
    MonumentPriorityCampaignGoalRow[]
  >();

  for (const campaignGoal of
    (campaignGoalRows.data ?? []) as MonumentPriorityCampaignGoalRow[]) {
    const goals = campaignGoalsByCampaignId.get(campaignGoal.campaign_id) ?? [];
    goals.push(campaignGoal);
    campaignGoalsByCampaignId.set(campaignGoal.campaign_id, goals);
  }

  const campaignItems: GlobalPriorityRoadmapItem[] = [];
  for (const campaign of campaignRows) {
    const nestedGoals = (campaignGoalsByCampaignId.get(campaign.id) ?? [])
      .map((campaignGoal) => {
        const goal = goalsById.get(campaignGoal.goal_id);
        if (!goal || goal.circle_id !== circleId) return null;
        return normalizeMonumentPriorityGoal(goal, campaignGoal);
      })
      .filter(
        (goal): goal is RoadmapPriorityGoal =>
          goal !== null && normalizeGoalStatus(goal.status) !== "COMPLETED"
      )
      .sort(compareMonumentPriorityCampaignGoals);

    if (nestedGoals.length === 0) continue;

    campaignItems.push({
      id: campaign.id,
      type: "campaign",
      sourceIds: [campaign.id],
      name: (campaign.name ?? "").trim() || "Untitled Campaign",
      emoji: campaign.emoji ?? null,
      monumentId: campaign.primary_monument_id ?? null,
      priority: normalizeCampaignPriority(campaign.priority_code),
      priorityOrder: parseGlobalRank(campaign.priority_order),
      position: parseGlobalRank(campaign.position),
      createdAt: campaign.created_at ?? null,
      goals: nestedGoals,
    });
  }

  const standaloneGoalItems: GlobalPriorityRoadmapItem[] = goalRows
    .filter((goal) => !campaignGoalIds.has(goal.id))
    .map((goal) => {
      const normalizedGoal = normalizeMonumentPriorityGoal(goal);

      return {
        id: goal.id,
        type: "goal",
        name: normalizedGoal.name,
        emoji: normalizedGoal.emoji,
        monumentId: normalizedGoal.monumentId,
        monumentEmoji: normalizedGoal.monumentEmoji,
        priority: normalizedGoal.priority,
        priorityOrder: normalizedGoal.priorityOrder,
        globalRank: normalizedGoal.globalRank,
        priorityRank: normalizedGoal.priorityRank,
        createdAt: normalizedGoal.createdAt,
      };
    });

  return sortGlobalPriorityItems([
    ...mergeMonumentPriorityCampaignItems(campaignItems),
    ...standaloneGoalItems,
  ]);
}

function normalizeCircleHabitRoadmapItem(
  row: CircleHabitRoadmapRow
): RoadmapHabitItem {
  const skill = firstRelatedRow(row.skill);
  const goal = firstRelatedRow(row.goal);

  return {
    id: row.id,
    name: (row.name ?? "").trim() || "Untitled Habit",
    habitType: normalizeHabitBucket(row.habit_type),
    rawHabitType: row.habit_type ?? null,
    circleId: row.circle_id ?? null,
    globalOrder: parseGlobalRank(row.global_order),
    skillId: row.skill_id ?? skill?.id ?? null,
    skillName: skill?.name ?? null,
    skillIcon: skill?.icon ?? null,
    skillMonumentId: skill?.monument_id ?? null,
    goalId: row.goal_id ?? goal?.id ?? null,
    goalMonumentId: goal?.monument_id ?? null,
    monumentId: skill?.monument_id ?? goal?.monument_id ?? null,
    routineId: row.routine_id ?? null,
    routinePosition: parseGlobalRank(row.routine_position),
    durationMinutes: row.duration_minutes ?? null,
    energy: row.energy ?? null,
    recurrenceMode: row.recurrence_mode ?? null,
    currentStreakDays: row.current_streak_days ?? null,
    lastCompletedAt: row.last_completed_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

async function fetchCircleHabitRoadmapItems(
  userId: string,
  circleId: string
): Promise<RoadmapHabitItem[]> {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("habits")
    .select(
      `id,name,habit_type,global_order,skill_id,goal_id,routine_id,routine_position,duration_minutes,energy,recurrence_mode,current_streak_days,last_completed_at,created_at,updated_at,circle_id,
      skill:skills(id,name,icon,monument_id),
      goal:goals(id,monument_id)`
    )
    .eq("user_id", userId)
    .eq("circle_id", circleId);

  if (error) {
    console.error("Error fetching Circle Habit roadmap items:", error);
    return [];
  }

  return sortHabitRoadmapItems(
    ((data ?? []) as CircleHabitRoadmapRow[]).map(normalizeCircleHabitRoadmapItem)
  );
}

async function saveMonumentCampaignGoalPriorityOrder(
  supabase: MonumentPrioritySupabaseClient,
  updates: CampaignGoalPriorityUpdate[]
) {
  await Promise.all(
    updates.map(async (update) => {
      const { error } = await supabase
        .from("goals")
        .update({
          priority_code: update.priority,
          priority_order: update.priorityOrder,
        })
        .eq("id", update.id);

      if (error) {
        throw error;
      }
    })
  );

  const { error: rankError } = await supabase.rpc(
    "recalculate_goal_global_rank"
  );
  if (rankError) {
    throw rankError;
  }
}

type CircleRoadmapRow = {
  id: string;
  title: string;
  emoji?: string | null;
  monument_id?: string | null;
  circle_id?: string | null;
};

type CircleCampaignRow = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
  scheduling_state?: string | null;
  position?: number | null;
  roadmap_id?: string | null;
  primary_monument_id?: string | null;
  primary_circle_id?: string | null;
};

type CircleRoadmapGoalRow = {
  id: string;
  name: string;
  emoji?: string | null;
  monument_id?: string | null;
  circle_id?: string | null;
  roadmap_id?: string | null;
  status?: string | null;
  global_rank?: number | null;
  priority_rank?: number | null;
  monument?: {
    emoji?: string | null;
  } | null;
};

type CircleRoadmapItemRow = {
  id: string;
  roadmap_id: string;
  item_type: "CAMPAIGN" | "GOAL";
  position: number;
  campaign_id: string | null;
  goal_id: string | null;
};

type CircleCampaignGoalRow = {
  campaign_id: string;
  goal_id: string;
  position: number;
};

type CircleProjectRow = {
  id: string;
  goal_id: string | null;
  completed_at: string | null;
};

function buildAllProjectsCompletedMap(
  projects: CircleProjectRow[]
): Map<string, boolean> {
  const projectCountsByGoalId = new Map<string, number>();
  const completedCountsByGoalId = new Map<string, number>();

  for (const project of projects) {
    if (!project.goal_id) continue;
    projectCountsByGoalId.set(
      project.goal_id,
      (projectCountsByGoalId.get(project.goal_id) ?? 0) + 1
    );
    if (project.completed_at) {
      completedCountsByGoalId.set(
        project.goal_id,
        (completedCountsByGoalId.get(project.goal_id) ?? 0) + 1
      );
    }
  }

  const completedMap = new Map<string, boolean>();
  for (const [goalId, projectCount] of projectCountsByGoalId) {
    completedMap.set(
      goalId,
      projectCount > 0 &&
        (completedCountsByGoalId.get(goalId) ?? 0) === projectCount
    );
  }
  return completedMap;
}

function normalizeRoadmapGoalForCircle(
  goal: CircleRoadmapGoalRow,
  allProjectsCompleted = false
): RoadmapGoal {
  return {
    id: goal.id,
    name: goal.name,
    emoji: goal.emoji ?? null,
    monument_id: goal.monument_id ?? null,
    circle_id: goal.circle_id ?? null,
    monumentEmoji: goal.monument?.emoji ?? null,
    roadmap_id: goal.roadmap_id ?? null,
    status: goal.status ?? null,
    allProjectsCompleted,
    global_rank: goal.global_rank ?? null,
    priority_rank: goal.priority_rank ?? null,
  };
}

function isRoadmapDisplayGoalCompleted(goal: {
  status?: string | null;
  allProjectsCompleted?: boolean;
}): boolean {
  return normalizeGoalStatus(goal.status) === "COMPLETED";
}

function isRoadmapGoalLinkedToContext(
  goal: { monument_id?: string | null; circle_id?: string | null },
  context: { monument_id?: string | null; circle_id?: string | null }
): boolean {
  if (context.circle_id) {
    return goal.circle_id === context.circle_id;
  }
  if (context.monument_id) {
    return goal.monument_id === context.monument_id;
  }
  return true;
}

function isGoalCompletedForSection(goal: Goal): boolean {
  return normalizeGoalStatus(goal.status, goal.active) === "COMPLETED";
}

function isMonumentGoalReadyToComplete(goal: Goal): boolean {
  const hasCompletedProjects =
    goal.projects.length > 0 &&
    goal.projects.every(
      (project) =>
        project.status === "Done" ||
        project.stage === "RELEASE" ||
        Number(project.progress ?? 0) >= 100
    );
  return (
    hasCompletedProjects &&
    normalizeGoalStatus(goal.status, goal.active) !== "COMPLETED"
  );
}

async function fetchTrueRoadmapsForCircle(
  userId: string,
  circleId: string
): Promise<RoadmapWithItems[]> {
  const supabase = getSupabaseBrowser();
  if (!supabase) return [];

  const { data: roadmapRows, error: roadmapsError } = await supabase
    .from("roadmaps")
    .select("id, title, emoji, created_at, monument_id, circle_id")
    .eq("user_id", userId)
    .eq("circle_id", circleId)
    .order("created_at", { ascending: false });

  if (roadmapsError) {
    console.error("Error fetching true Circle roadmaps:", roadmapsError);
    return [];
  }

  const roadmaps = ((roadmapRows ?? []) as CircleRoadmapRow[]).map((row) => ({
    id: row.id,
    title: row.title,
    emoji: row.emoji ?? null,
    monument_id: row.monument_id ?? null,
    circle_id: row.circle_id ?? null,
  }));

  if (roadmaps.length === 0) {
    return [];
  }

  const roadmapIds = roadmaps.map((roadmap) => roadmap.id);

  const [
    legacyGoalsResult,
    roadmapItemsResult,
    campaignsResult,
  ] = await Promise.all([
    supabase
      .from("goals")
      .select(
        "id, name, emoji, monument_id, circle_id, roadmap_id, status, global_rank, priority_rank, monument:monuments(emoji)"
      )
      .in("roadmap_id", roadmapIds)
      .order("priority_rank", { ascending: true, nullsFirst: false }),
    supabase
      .from("roadmap_items")
      .select("id, user_id, roadmap_id, item_type, position, campaign_id, goal_id")
      .in("roadmap_id", roadmapIds)
      .order("position", { ascending: true }),
    supabase
      .from("campaigns")
      .select(
        "id, name, description, emoji, scheduling_state, position, roadmap_id, primary_monument_id, primary_circle_id"
      )
      .eq("user_id", userId)
      .or(`primary_circle_id.eq.${circleId},roadmap_id.in.(${roadmapIds.join(",")})`)
      .order("position", { ascending: true, nullsFirst: false }),
  ]);

  if (legacyGoalsResult.error) {
    console.error("Error fetching Circle roadmap goals:", legacyGoalsResult.error);
    return [];
  }
  if (roadmapItemsResult.error) {
    console.error("Error fetching Circle roadmap items:", roadmapItemsResult.error);
    return [];
  }
  if (campaignsResult.error) {
    console.error("Error fetching Circle roadmap campaigns:", campaignsResult.error);
    return [];
  }

  const roadmapItems = (roadmapItemsResult.data ?? []) as CircleRoadmapItemRow[];
  const campaignRows = (campaignsResult.data ?? []) as CircleCampaignRow[];
  const campaignIds = Array.from(
    new Set([
      ...roadmapItems
        .map((item) => item.campaign_id)
        .filter((id): id is string => Boolean(id)),
      ...campaignRows.map((campaign) => campaign.id),
    ])
  );
  const roadmapGoalIds = Array.from(
    new Set(
      roadmapItems
        .map((item) => item.goal_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [roadmapGoalsResult, campaignGoalsResult] = await Promise.all([
    roadmapGoalIds.length > 0
      ? supabase
          .from("goals")
          .select(
            "id, name, emoji, monument_id, circle_id, roadmap_id, status, global_rank, priority_rank, monument:monuments(emoji)"
          )
          .in("id", roadmapGoalIds)
      : Promise.resolve({ data: [], error: null }),
    campaignIds.length > 0
      ? supabase
          .from("campaign_goals")
          .select("campaign_id, goal_id, position")
          .in("campaign_id", campaignIds)
          .order("position", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (roadmapGoalsResult.error) {
    console.error("Error fetching Circle roadmap item goals:", roadmapGoalsResult.error);
    return [];
  }
  if (campaignGoalsResult.error) {
    console.error("Error fetching Circle campaign goals:", campaignGoalsResult.error);
    return [];
  }

  const campaignGoalRows =
    (campaignGoalsResult.data ?? []) as CircleCampaignGoalRow[];
  const campaignGoalIdsByRoadmapId = findRoadmapCampaignGoalIds({
    roadmapItems,
    campaignGoals: campaignGoalRows,
  });
  const redundantStandaloneItemIds = findRedundantStandaloneRoadmapItemIds({
    roadmapItems,
    campaignGoals: campaignGoalRows,
  });
  const visibleRoadmapItems = roadmapItems.filter(
    (item) => !redundantStandaloneItemIds.has(item.id)
  );
  const campaignGoalIds = Array.from(
    new Set(campaignGoalRows.map((row) => row.goal_id).filter(Boolean))
  );

  const campaignGoalGoalsResult =
    campaignGoalIds.length > 0
      ? await supabase
          .from("goals")
          .select(
            "id, name, emoji, monument_id, circle_id, roadmap_id, status, global_rank, priority_rank, monument:monuments(emoji)"
          )
          .in("id", campaignGoalIds)
      : { data: [], error: null };

  if (campaignGoalGoalsResult.error) {
    console.error(
      "Error fetching Circle campaign goal records:",
      campaignGoalGoalsResult.error
    );
    return [];
  }

  const projectGoalIds = Array.from(
    new Set([
      ...roadmapGoalIds,
      ...campaignGoalIds,
      ...((legacyGoalsResult.data ?? []) as CircleRoadmapGoalRow[]).map(
        (goal) => goal.id
      ),
    ])
  );
  const projectRowsResult =
    projectGoalIds.length > 0
      ? await supabase
          .from("projects")
          .select("id, goal_id, completed_at")
          .in("goal_id", projectGoalIds)
      : { data: [], error: null };

  if (projectRowsResult.error) {
    console.error("Error fetching Circle roadmap goal projects:", projectRowsResult.error);
    return [];
  }

  const completedMap = buildAllProjectsCompletedMap(
    (projectRowsResult.data ?? []) as CircleProjectRow[]
  );
  const roadmapGoalsById = new Map<string, RoadmapGoal>(
    ((roadmapGoalsResult.data ?? []) as CircleRoadmapGoalRow[]).map((goal) => [
      goal.id,
      normalizeRoadmapGoalForCircle(goal, completedMap.get(goal.id) ?? false),
    ])
  );
  const campaignGoalsByGoalId = new Map<string, RoadmapGoal>(
    ((campaignGoalGoalsResult.data ?? []) as CircleRoadmapGoalRow[]).map(
      (goal) => [
        goal.id,
        normalizeRoadmapGoalForCircle(goal, completedMap.get(goal.id) ?? false),
      ]
    )
  );

  const campaignContextById = new Map(
    campaignRows.map((campaign) => [
      campaign.id,
      {
        monument_id: campaign.primary_monument_id ?? null,
        circle_id: campaign.primary_circle_id ?? null,
      },
    ])
  );

  const campaignGoalsByCampaignId = new Map<string, RoadmapCampaignGoal[]>();
  for (const campaignGoal of campaignGoalRows) {
    const goal = campaignGoalsByGoalId.get(campaignGoal.goal_id);
    if (!goal) continue;
    const campaignContext = campaignContextById.get(campaignGoal.campaign_id);
    if (
      campaignContext &&
      !isRoadmapGoalLinkedToContext(goal, campaignContext)
    ) {
      continue;
    }
    const goals = campaignGoalsByCampaignId.get(campaignGoal.campaign_id) ?? [];
    goals.push({
      id: goal.id,
      name: goal.name,
      emoji: goal.emoji ?? null,
      monument_id: goal.monument_id ?? null,
      circle_id: goal.circle_id ?? null,
      monumentEmoji: goal.monumentEmoji ?? null,
      position: campaignGoal.position,
      status: goal.status ?? null,
      allProjectsCompleted: goal.allProjectsCompleted,
      global_rank: goal.global_rank ?? null,
      priority_rank: goal.priority_rank ?? null,
    });
    campaignGoalsByCampaignId.set(campaignGoal.campaign_id, goals);
  }

  const campaignsById = new Map<string, RoadmapCampaign>(
    campaignRows
      .map((campaign) => ({
        id: campaign.id,
        name: campaign.name,
        description: campaign.description ?? null,
        emoji: campaign.emoji ?? null,
        scheduling_state:
          (campaign.scheduling_state ?? "ACTIVE") as RoadmapCampaign["scheduling_state"],
        position: campaign.position ?? null,
        roadmap_id: campaign.roadmap_id ?? null,
        primary_monument_id: campaign.primary_monument_id ?? null,
        primary_circle_id: campaign.primary_circle_id ?? null,
        goals: campaignGoalsByCampaignId.get(campaign.id) ?? [],
      }))
      .filter((campaign) => campaign.goals.length > 0)
      .map((campaign) => [campaign.id, campaign])
  );

  const itemsByRoadmapId = new Map<string, RoadmapMixedItem[]>();
  const itemGoalIds = new Set<string>();

  for (const item of visibleRoadmapItems) {
    if (item.goal_id) itemGoalIds.add(item.goal_id);
    const items = itemsByRoadmapId.get(item.roadmap_id) ?? [];
    items.push({
      id: item.id,
      roadmap_id: item.roadmap_id,
      item_type: item.item_type,
      position: item.position,
      campaign: item.campaign_id
        ? campaignsById.get(item.campaign_id) ?? null
        : null,
        goal: item.goal_id ? roadmapGoalsById.get(item.goal_id) ?? null : null,
    });
    itemsByRoadmapId.set(item.roadmap_id, items);
  }

  const legacyGoalsByRoadmapId = new Map<string, RoadmapGoal[]>();
  for (const goalRow of (legacyGoalsResult.data ?? []) as CircleRoadmapGoalRow[]) {
    const goal = normalizeRoadmapGoalForCircle(
      goalRow,
      completedMap.get(goalRow.id) ?? false
    );
    if (isRoadmapDisplayGoalCompleted(goal)) continue;
    const roadmapId = goal.roadmap_id;
    if (!roadmapId || itemGoalIds.has(goal.id)) continue;
    const goals = legacyGoalsByRoadmapId.get(roadmapId) ?? [];
    goals.push(goal);
    legacyGoalsByRoadmapId.set(roadmapId, goals);
  }

  return roadmaps.map((roadmap) => {
    const items = [...(itemsByRoadmapId.get(roadmap.id) ?? [])];
    const legacyGoals = legacyGoalsByRoadmapId.get(roadmap.id) ?? [];
    const nestedCampaignGoalIds =
      campaignGoalIdsByRoadmapId.get(roadmap.id) ?? new Set<string>();
    legacyGoals
      .filter((goal) => !nestedCampaignGoalIds.has(goal.id))
      .forEach((goal, index) => {
        items.push({
          id: `legacy-goal-${goal.id}`,
          roadmap_id: roadmap.id,
          item_type: "GOAL",
          position: goal.priority_rank ?? items.length + index + 1,
          campaign: null,
          goal,
        });
      });

    const filteredItems = items
      .filter((item) => {
        if (item.item_type === "CAMPAIGN") return Boolean(item.campaign);
        if (item.item_type !== "GOAL" || !item.goal) return true;
        return (
          isRoadmapGoalLinkedToContext(item.goal, roadmap) &&
          !isRoadmapDisplayGoalCompleted(item.goal)
        );
      })
      .sort((a, b) => a.position - b.position);
    const goalItems = filteredItems
      .map((item) => item.goal)
      .filter((goal): goal is RoadmapGoal => Boolean(goal));

    return {
      id: roadmap.id,
      title: roadmap.title,
      emoji: roadmap.emoji,
      monument_id: roadmap.monument_id,
      circle_id: roadmap.circle_id,
      goals: goalItems,
      items: filteredItems,
    };
  });
}

function MonumentPriorityRoadmapSkeleton() {
  return (
    <section
      className="overflow-hidden rounded-[20px] border border-black/70 bg-[linear-gradient(135deg,rgba(255,255,255,0.075),rgba(113,113,122,0.10)_30%,rgba(24,24,27,0.34)_62%,rgba(255,255,255,0.035))] p-px shadow-[inset_0_1px_0_rgba(255,255,255,0.035),0_14px_36px_rgba(0,0,0,0.34)] sm:rounded-[22px]"
      aria-hidden="true"
    >
      <div className="rounded-[19px] border border-black/60 bg-zinc-950/80 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_0_22px_rgba(255,255,255,0.018),inset_0_-18px_30px_rgba(0,0,0,0.34)] sm:rounded-[21px] sm:p-4">
        <div className="space-y-3">
          {PRIORITY_ORDER.map((priority, bucketIndex) => {
            const rowCount = bucketIndex < 3 ? 2 : 1;

            return (
              <div key={priority} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <p className="text-[10px] font-semibold uppercase leading-none tracking-normal text-zinc-600">
                    {PRIORITY_LABELS[priority]}
                  </p>
                  <Skeleton className="h-2.5 w-3 rounded-sm bg-white/[0.055]" />
                </div>
                <div className="min-h-8 overflow-hidden rounded-[16px] border border-black/60 bg-black/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]">
                  {Array.from({ length: rowCount }).map((_, rowIndex) => (
                    <MonumentPriorityRoadmapSkeletonRow
                      key={`${priority}-${rowIndex}`}
                      isCampaign={rowIndex === 0}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function MonumentPriorityRoadmapSkeletonRow({
  isCampaign,
}: {
  isCampaign: boolean;
}) {
  return (
    <div className="border-b border-black/40 bg-white/[0.026] last:border-b-0">
      <div className="flex min-h-10 items-center gap-2 px-2 py-1.5 sm:px-2.5">
        <Skeleton className="size-7 shrink-0 rounded-lg bg-white/[0.055]" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <Skeleton className="h-3 w-3/4 max-w-[220px] rounded-sm bg-white/[0.06]" />
          {isCampaign ? (
            <Skeleton className="h-2 w-24 rounded-sm bg-white/[0.045]" />
          ) : null}
        </div>
        {isCampaign ? (
          <Skeleton className="h-3 w-10 shrink-0 rounded-sm bg-white/[0.045]" />
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            <Skeleton className="h-4 w-7 rounded-md bg-white/[0.045]" />
            <Skeleton className="hidden h-4 w-7 rounded-md bg-white/[0.045] sm:block" />
          </div>
        )}
      </div>
    </div>
  );
}

function getCircleRoadmapHabitFabOriginRect(element: HTMLElement) {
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

function getCircleRoadmapHabitIdentity(habit: RoadmapHabitItem) {
  return habit.skillIcon?.trim() || (habit.habitType === "CHORE" ? "◆" : "✦");
}

function getCircleRoadmapHabitRowClass(habitType?: string | null): string {
  const normalized = (habitType ?? "").trim().toUpperCase();
  if (normalized === "CHORE") {
    return cn(
      "!bg-[radial-gradient(circle_at_10%_-25%,rgba(159,18,57,0.30),transparent_58%),linear-gradient(135deg,rgba(31,9,12,0.98)_0%,rgba(76,18,27,0.94)_48%,rgba(111,26,39,0.70)_100%)]",
      "border-black/70 shadow-[0_10px_22px_-20px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.04)]"
    );
  }
  if (normalized === "SYNC" || normalized === "MEMO") {
    return "border-black/70 bg-[radial-gradient(circle_at_12%_-20%,rgba(226,232,240,0.25),transparent_58%),linear-gradient(135deg,rgba(82,82,91,0.96)_0%,rgba(113,113,122,0.90)_48%,rgba(161,161,170,0.74)_100%)] shadow-[0_10px_22px_-20px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.055)]";
  }
  if (normalized === "PRACTICE") {
    return cn(
      "!bg-[radial-gradient(circle_at_6%_-14%,rgba(79,70,229,0.22),transparent_60%),linear-gradient(142deg,rgba(8,9,20,0.98)_0%,rgba(24,27,51,0.95)_46%,rgba(50,55,92,0.68)_100%)]",
      "border-black/70 shadow-[0_10px_22px_-20px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.04)]"
    );
  }
  return cn(
    "bg-[radial-gradient(circle_at_18%_-24%,rgba(255,255,255,0.055),transparent_54%),linear-gradient(145deg,rgba(10,11,14,0.98)_0%,rgba(17,18,22,0.96)_58%,rgba(24,26,31,0.88)_100%)]",
    "border-black/70 shadow-[0_16px_34px_-28px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.035)]"
  );
}

function CircleHabitRoadmap({
  items,
  error,
  onHabitEdit,
}: {
  items: RoadmapHabitItem[];
  error: string | null;
  onHabitEdit: (habit: RoadmapHabitItem, element: HTMLElement) => void;
}) {
  const itemsByType = useMemo(() => {
    const grouped = new Map<HabitBucketId, RoadmapHabitItem[]>(
      HABIT_TYPE_ORDER.map((habitType) => [habitType, []])
    );

    for (const item of sortHabitRoadmapItems(items)) {
      grouped.get(item.habitType)?.push(item);
    }

    return grouped;
  }, [items]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5">
        <h2 className="text-[11px] font-semibold uppercase text-white/35">
          Circle Habit Roadmap
        </h2>
      </div>
      <section className="overflow-hidden rounded-[20px] border border-black/70 bg-[linear-gradient(135deg,rgba(255,255,255,0.075),rgba(113,113,122,0.10)_30%,rgba(24,24,27,0.34)_62%,rgba(255,255,255,0.035))] p-px shadow-[inset_0_1px_0_rgba(255,255,255,0.035),0_14px_36px_rgba(0,0,0,0.34)] sm:rounded-[22px]">
        <div className="rounded-[19px] border border-black/60 bg-zinc-950/80 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_0_22px_rgba(255,255,255,0.018),inset_0_-18px_30px_rgba(0,0,0,0.34)] sm:rounded-[21px] sm:p-4">
          {error ? <p className="mb-2 px-1 text-xs text-red-200/85">{error}</p> : null}
          {items.length === 0 ? (
            <p className="rounded-[16px] border border-black/60 bg-black/25 px-3 py-3 text-xs font-medium text-zinc-500">
              No Circle Habits yet.
            </p>
          ) : (
            <div className="space-y-3">
              {HABIT_TYPE_ORDER.map((habitType) => {
                const bucketItems = itemsByType.get(habitType) ?? [];

                return (
                  <div key={habitType} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <p className="text-[10px] font-semibold uppercase leading-none tracking-normal text-zinc-600">
                        {HABIT_TYPE_LABELS[habitType]}
                      </p>
                      <span className="text-[10px] font-semibold leading-none text-zinc-700">
                        {bucketItems.length}
                      </span>
                    </div>
                    <div className="min-h-8 overflow-hidden rounded-[16px] border border-black/60 bg-black/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]">
                      {bucketItems.length === 0 ? (
                        <div className="min-h-8 px-2 py-2 text-[11px] font-medium text-zinc-800">
                          Empty
                        </div>
                      ) : (
                        bucketItems.map((habit) => {
                          const isLightTypeRow =
                            habit.habitType === "SYNC" ||
                            habit.rawHabitType?.trim().toUpperCase() === "MEMO";

                          return (
                            <button
                              key={habit.id}
                              type="button"
                              onClick={(event) =>
                                onHabitEdit(habit, event.currentTarget)
                              }
                              className={cn(
                                "flex min-h-10 w-full items-center gap-2 border-b border-black/40 px-2 py-1.5 text-left transition last:border-b-0 hover:brightness-110 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/15 sm:px-2.5",
                                getCircleRoadmapHabitRowClass(
                                  habit.rawHabitType ?? habit.habitType
                                )
                              )}
                            >
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-black/60 bg-white/[0.04] text-[11px] font-semibold text-white/88 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                                {getCircleRoadmapHabitIdentity(habit)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-semibold leading-tight text-white/90">
                                  {habit.name}
                                </span>
                                <span className="mt-0.5 block truncate text-[10px] font-medium uppercase tracking-normal text-white/35">
                                  {habit.recurrenceMode ?? "Unscheduled"}
                                  {habit.currentStreakDays
                                    ? ` / ${habit.currentStreakDays} day streak`
                                    : ""}
                                </span>
                              </span>
                              {habit.globalOrder ? (
                                <span
                                  className={cn(
                                    "shrink-0 text-[11px] font-semibold leading-none",
                                    isLightTypeRow
                                      ? "text-zinc-100/72"
                                      : "text-zinc-500"
                                  )}
                                >
                                  #{habit.globalOrder}
                                </span>
                              ) : null}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export function MonumentGoalsList({
  monumentId,
  sourceType = "monument",
  sourceId,
  circleId,
  areaId,
  monumentEmoji,
  monumentView = "goals",
  goalSection = "active",
  onGoalSectionChange,
  featuredGoalId,
  onFeaturedGoalChange,
  onFeaturedGoalResolved,
  roadmapEmptyState,
}: {
  monumentId?: string;
  sourceType?: GoalsSourceType;
  sourceId?: string;
  circleId?: string;
  areaId?: string;
  monumentEmoji?: string | null;
  monumentView?: "goals" | "roadmap";
  goalSection?: GoalPanel;
  onGoalSectionChange?: (section: GoalPanel) => void;
  featuredGoalId?: string | null;
  onFeaturedGoalChange?: (goalId: string | null) => void;
  onFeaturedGoalResolved?: (
    goal: Goal | null,
    controls?: AreaFeaturedGoalControls
  ) => void;
  roadmapEmptyState?: ReactNode;
}) {
  const { user, ready: authReady } = useAuth();
  const resolvedSourceType: GoalsSourceType = sourceType;
  const resolvedSourceId =
    resolvedSourceType === "circle"
      ? circleId ?? sourceId ?? null
      : resolvedSourceType === "area"
        ? areaId ?? sourceId ?? null
      : sourceId ?? monumentId ?? null;
  const goalsSourceKey = `${resolvedSourceType}:${resolvedSourceId ?? "none"}`;
  const resolvedMonumentId =
    resolvedSourceType === "monument" ? resolvedSourceId : null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const goalsDisplayKey = `${resolvedSourceType}:${resolvedSourceId ?? "none"}:${refreshVersion}`;
  const [goalsDisplayReadyKey, setGoalsDisplayReadyKey] = useState<
    string | null
  >(null);
  const [roadmapsDisplayReadyKey, setRoadmapsDisplayReadyKey] = useState<
    string | null
  >(null);
  const ownerLabel = getGoalsOwnerLabel(resolvedSourceType);
  const creationContext = useFabCreation();
  const toast = useToastHelpers();
  const { setStatusIsland } = useToast();
  const [loading, setLoading] = useState(true);
  const goalsDisplayReady = goalsDisplayReadyKey === goalsDisplayKey;
  const roadmapsDisplayReady = roadmapsDisplayReadyKey === goalsDisplayKey;
  const goalsGridLoading = loading || !goalsDisplayReady;
  const roadmapGridLoading = loading || !roadmapsDisplayReady;
  const activeViewLoading =
    monumentView === "roadmap" ? roadmapGridLoading : goalsGridLoading;
  const [goals, setGoals] = useState<Goal[]>([]);
  const manualGoalCompletionPendingRef = useRef(new Set<string>());
  const [goalCampaignCards, setGoalCampaignCards] = useState<
    GoalCampaignCardData[]
  >([]);
  const [monumentRoadmapsWithItems, setMonumentRoadmapsWithItems] = useState<
    RoadmapWithItems[]
  >([]);
  const [
    monumentPriorityRoadmapItems,
    setMonumentPriorityRoadmapItems,
  ] = useState<GlobalPriorityRoadmapItem[]>([]);
  const visibleMonumentPriorityRoadmapItems = useMemo(
    () => {
      const enrichedItems =
        resolvedSourceType === "monument"
          ? enrichMonumentPriorityItemsWithGoalRelations(
              monumentPriorityRoadmapItems,
              goals
            )
          : monumentPriorityRoadmapItems;

      return resolvedSourceType === "monument"
        ? finalizeMonumentPriorityRoadmapItems(enrichedItems, resolvedSourceId)
        : resolvedSourceType === "circle"
          ? sortGlobalPriorityItems(enrichedItems)
          : resolvedSourceType === "area"
            ? sortGlobalPriorityItems(
                enrichedItems.map((item) =>
                  item.type === "campaign"
                    ? {
                        ...item,
                        emoji: item.emoji ?? monumentEmoji ?? null,
                        goals: (item.goals ?? []).map((goal) => ({
                          ...goal,
                          emoji: goal.emoji ?? monumentEmoji ?? null,
                        })),
                      }
                    : {
                        ...item,
                        emoji: item.emoji ?? monumentEmoji ?? null,
                      }
                )
              )
            : [];
    },
    [
      goals,
      monumentEmoji,
      monumentPriorityRoadmapItems,
      resolvedSourceId,
      resolvedSourceType,
    ]
  );
  const areaFeaturedGoals = useMemo(() => {
    if (resolvedSourceType !== "area") return [];

    const eligibleGoals = goals.filter((goal) => {
      const monumentId =
        goal.monumentId ??
        (goal as Goal & { monument_id?: string | null }).monument_id ??
        null;

      return (
        isGoalLinkedToSource("area", resolvedSourceId, goal) &&
        monumentId === null &&
        normalizeGoalStatus(goal.status, goal.active) !== "COMPLETED"
      );
    });
    if (eligibleGoals.length === 0) return [];

    const goalsById = new Map(eligibleGoals.map((goal) => [goal.id, goal]));
    const priorityOrderedGoals = visibleMonumentPriorityRoadmapItems
      .filter((item): item is GlobalPriorityRoadmapItem & { type: "goal" } =>
        item.type === "goal"
      )
      .map((item) => goalsById.get(item.id))
      .filter((goal): goal is Goal => Boolean(goal));
    const priorityGoalIds = new Set(priorityOrderedGoals.map((goal) => goal.id));

    return [
      ...priorityOrderedGoals,
      ...eligibleGoals.filter((goal) => !priorityGoalIds.has(goal.id)),
    ];
  }, [
    goals,
    resolvedSourceId,
    resolvedSourceType,
    visibleMonumentPriorityRoadmapItems,
  ]);
  const [monumentPriorityRoadmapError, setMonumentPriorityRoadmapError] =
    useState<string | null>(null);
  const [isSavingMonumentPriorityOrder, setIsSavingMonumentPriorityOrder] =
    useState(false);
  const monumentPriorityRoadmapSensors = usePriorityRoadmapSensors();
  const [circleHabitRoadmapItems, setCircleHabitRoadmapItems] = useState<
    RoadmapHabitItem[]
  >([]);
  const [circleHabitRoadmapError, setCircleHabitRoadmapError] = useState<
    string | null
  >(null);
  const [openGoalId, setOpenGoalId] = useState<string | null>(null);
  const [restoreGoalDrawerId, setRestoreGoalDrawerId] = useState<string | null>(
    null
  );
  const [restoreCampaignDrawerId, setRestoreCampaignDrawerId] = useState<
    string | null
  >(null);
  const [restoreCampaignGoalId, setRestoreCampaignGoalId] = useState<
    string | null
  >(null);
  const [newCampaignGoalReveal, setNewCampaignGoalReveal] = useState<{
    campaignId: string;
    goalId: string;
  } | null>(null);
  const [newProjectReveal, setNewProjectReveal] = useState<{
    goalId: string;
    projectId: string;
    campaignId?: string | null;
  } | null>(null);
  const [roadmapOpenGoal, setRoadmapOpenGoal] = useState<Goal | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [fabEditTarget, setFabEditTarget] = useState<FabEditTarget | null>(
    null
  );
  const [activeGoalPanel, setActiveGoalPanel] = useState<GoalPanel>("active");
  const [goalCardDensity, setGoalCardDensity] =
    useState<GoalCardDensity>(() =>
      resolvedSourceType === "area" ? "large" : "small"
    );
  const [goalLibraryView, setGoalLibraryView] =
    useState<GoalLibraryView>("list");
  const [goalPanelHeight, setGoalPanelHeight] = useState<number | null>(null);
  const [goalPanelDragOffset, setGoalPanelDragOffset] = useState(0);
  const [goalPanelViewportWidth, setGoalPanelViewportWidth] = useState(0);
  const [goalPanelTransitionEnabled, setGoalPanelTransitionEnabled] =
    useState(false);
  const [recentlyCompletedGoalIds, setRecentlyCompletedGoalIds] = useState<
    Set<string>
  >(() => new Set());
  const [goalsRoadmapViewportWidth, setGoalsRoadmapViewportWidth] = useState(0);
  const [goalsRoadmapViewHeight, setGoalsRoadmapViewHeight] = useState<
    number | null
  >(null);
  const deferredGoalCloseFrameRef = useRef<number | null>(null);
  const recentlyCompletedGoalTimersRef = useRef<Map<string, number>>(
    new Map()
  );
  const goalsRoadmapViewportRef = useRef<HTMLDivElement | null>(null);
  const goalsViewPanelRef = useRef<HTMLDivElement | null>(null);
  const roadmapViewPanelRef = useRef<HTMLDivElement | null>(null);
  const goalPanelViewportRef = useRef<HTMLDivElement | null>(null);
  const goalPanelPagerRef = useRef<HTMLDivElement | null>(null);
  const activeGoalPanelRef = useRef<HTMLDivElement | null>(null);
  const completedGoalPanelRef = useRef<HTMLDivElement | null>(null);
  const loadingGoalPanelRef = useRef<HTMLDivElement | null>(null);
  const readyGoalsToastSignatureRef = useRef<string | null>(null);
  const hydratedGoalIdsRef = useRef<Set<string>>(new Set());
  const loadedGoalsSourceKeyRef = useRef<string | null>(null);
  const sourceHierarchyMountedRef = useRef(false);
  const sourceHierarchyRefreshRequestRef = useRef(0);
  const goalRefreshRequestRef = useRef<Map<string, number>>(new Map());
  const goalPanelWheelLockedRef = useRef(false);
  const goalPanelWheelCooldownRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const goalPanelDragStartRef = useRef<{
    startX: number;
    startY: number;
    deltaX: number;
    deltaY: number;
    axis: GoalPanelSwipeAxis;
    width: number;
    pointerId: number;
  } | null>(null);
  const goalPanelTouchRef = useRef<{
    startX: number;
    startY: number;
    deltaX: number;
    deltaY: number;
    axis: GoalPanelSwipeAxis;
    width: number;
  } | null>(null);
  const activeGoalPanelIndex = activeGoalPanel === "completed" ? 1 : 0;
  const goalsRoadmapViewIndex = monumentView === "roadmap" ? 1 : 0;
  const goalsRoadmapTrackTransform =
    goalsRoadmapViewportWidth > 0
      ? -goalsRoadmapViewIndex * goalsRoadmapViewportWidth
      : 0;
  const goalPanelBaseTransform =
    goalPanelViewportWidth > 0
      ? -activeGoalPanelIndex * goalPanelViewportWidth
      : 0;
  const goalPanelTrackTransform = Math.max(
    -goalPanelViewportWidth,
    Math.min(0, goalPanelBaseTransform + goalPanelDragOffset)
  );
  const isAreaOrMonumentGoalLibrary =
    resolvedSourceType === "area" ||
    resolvedSourceType === "monument";

  const goalGridClass =
    isAreaOrMonumentGoalLibrary && goalLibraryView === "list"
      ? "flex w-full min-w-0 flex-col gap-0.5"
      : isAreaOrMonumentGoalLibrary
      ? goalCardDensity === "small"
        ? GOAL_SMALL_GRID_CLASS
        : "goal-grid area-goal-grid--large grid w-full min-w-0 grid-cols-4 gap-[0.4rem] px-0 py-0.5"
      : goalCardDensity === "small"
        ? GOAL_SMALL_GRID_CLASS
        : GOAL_GRID_CLASS;
  const isSmallGoalCardDensity = goalCardDensity === "small";
  const isGoalLibraryListView =
    isAreaOrMonumentGoalLibrary && goalLibraryView === "list";
  const goalPanelContentClass = isGoalLibraryListView
    ? "px-0 py-0"
    : GOAL_PANEL_CONTENT_CLASS;

  useEffect(() => {
    if (isAreaOrMonumentGoalLibrary) {
      setGoalCardDensity("large");
      setGoalLibraryView("list");
    }
  }, [
    goalsSourceKey,
    isAreaOrMonumentGoalLibrary,
  ]);

  const readyGoalIds = useMemo(
    () =>
      goals
        .filter(isMonumentGoalReadyToComplete)
        .map((goal) => goal.id)
        .sort(),
    [goals]
  );
  const readyGoalIdsSignature = readyGoalIds.join("|");

  useEffect(() => {
    if (goalsGridLoading) {
      return;
    }

    if (readyGoalIds.length === 0) {
      readyGoalsToastSignatureRef.current = null;
      return;
    }

    if (readyGoalsToastSignatureRef.current === readyGoalIdsSignature) {
      return;
    }

    readyGoalsToastSignatureRef.current = readyGoalIdsSignature;
    setStatusIsland({
      state: "success",
      title:
        readyGoalIds.length === 1
          ? "1 goal ready to complete"
          : `${readyGoalIds.length} goals ready to complete`,
    });
  }, [
    goalsGridLoading,
    readyGoalIds.length,
    readyGoalIdsSignature,
    setStatusIsland,
  ]);

  const getGoalPanelElement = useCallback((panel: GoalPanel) => {
    return panel === "completed"
      ? completedGoalPanelRef.current
      : activeGoalPanelRef.current;
  }, []);

  const getGoalPanelHeight = useCallback(
    (panel: GoalPanel) => {
      const panelElement = getGoalPanelElement(panel);
      return panelElement ? Math.ceil(panelElement.scrollHeight) : null;
    },
    [getGoalPanelElement]
  );

  const getLoadingGoalPanelHeight = useCallback(() => {
    const panelElement = loadingGoalPanelRef.current;
    return panelElement ? Math.ceil(panelElement.scrollHeight) : null;
  }, []);

  const getGoalsRoadmapPanelHeight = useCallback(
    (view: "goals" | "roadmap") => {
      const panelElement =
        view === "roadmap"
          ? roadmapViewPanelRef.current
          : goalsViewPanelRef.current;

      if (!panelElement) {
        return null;
      }

      if (view === "goals" && isGoalLibraryListView) {
        const pagerElement = goalPanelPagerRef.current;

        if (pagerElement) {
          const panelRect = panelElement.getBoundingClientRect();
          const pagerRect = pagerElement.getBoundingClientRect();

          return Math.ceil(pagerRect.bottom - panelRect.top);
        }
      }

      return Math.ceil(panelElement.getBoundingClientRect().height);
    },
    [isGoalLibraryListView]
  );

  const measureSelectedGoalsRoadmapPanel = useCallback(() => {
    const nextHeight = getGoalsRoadmapPanelHeight(monumentView);
    if (!nextHeight) return;

    setGoalsRoadmapViewHeight((currentHeight) =>
      currentHeight === nextHeight ? currentHeight : nextHeight
    );
  }, [getGoalsRoadmapPanelHeight, monumentView]);

  useLayoutEffect(() => {
    const nextHeight = getGoalPanelHeight(goalSection);
    if (nextHeight) {
      setGoalPanelHeight(nextHeight);
    }
    setGoalPanelDragOffset(0);
    setActiveGoalPanel(goalSection);
  }, [getGoalPanelHeight, goalSection]);

  useLayoutEffect(() => {
    const viewportElement = goalPanelViewportRef.current;
    if (!viewportElement) return;

    const measureViewportWidth = () => {
      setGoalPanelViewportWidth(viewportElement.clientWidth);
    };

    measureViewportWidth();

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
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureViewportWidth);
    };
  }, [loading, monumentView]);

  useLayoutEffect(() => {
    setGoalPanelDragOffset(0);

    if (goalsGridLoading) {
      setGoalPanelTransitionEnabled(false);
      return;
    }

    if (typeof window === "undefined") {
      setGoalPanelTransitionEnabled(true);
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      setGoalPanelTransitionEnabled(true);
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [goalsGridLoading, goalsSourceKey]);

  useLayoutEffect(() => {
    const viewportElement = goalsRoadmapViewportRef.current;
    if (!viewportElement) return;

    const measureViewportWidth = () => {
      setGoalsRoadmapViewportWidth(viewportElement.clientWidth);
    };

    measureViewportWidth();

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
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureViewportWidth);
    };
  }, []);

  const handleGoalPanelChange = useCallback(
    (panel: GoalPanel) => {
      if (panel === activeGoalPanel) {
        return;
      }
      void hapticSnap();
      const nextHeight = getGoalPanelHeight(panel);
      if (nextHeight) {
        setGoalPanelHeight(nextHeight);
      }
      setGoalPanelDragOffset(0);
      setActiveGoalPanel(panel);
      onGoalSectionChange?.(panel);
    },
    [activeGoalPanel, getGoalPanelHeight, onGoalSectionChange]
  );

  const handleGoalCardDensityToggle = useCallback(() => {
    void hapticSoftTick();
    if (!isAreaOrMonumentGoalLibrary) {
      setGoalCardDensity((currentDensity) =>
        currentDensity === "large" ? "small" : "large"
      );
      return;
    }

    if (goalLibraryView === "list") {
      setGoalLibraryView("cards");
      setGoalCardDensity("large");
      return;
    }

    if (goalCardDensity === "large") {
      setGoalCardDensity("small");
      return;
    }

    setGoalLibraryView("list");
  }, [goalCardDensity, goalLibraryView, isAreaOrMonumentGoalLibrary]);

  const renderGoalCardDensityToggle = useCallback(() => (
    <button
      type="button"
      aria-label={
        isAreaOrMonumentGoalLibrary
          ? goalLibraryView === "list"
            ? "Use large cards"
            : isSmallGoalCardDensity
              ? "Use list rows"
              : "Use small cards"
          : isSmallGoalCardDensity
            ? "Use large cards"
            : "Use small cards"
      }
      onClick={handleGoalCardDensityToggle}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/8 bg-white/[0.035] text-zinc-500 transition hover:border-white/15 hover:bg-white/[0.06] hover:text-zinc-300 focus-visible:border-white/20 focus-visible:bg-white/[0.06] focus-visible:outline-none ${
        isSmallGoalCardDensity || goalLibraryView === "list" ? "text-zinc-300" : ""
      }`}
    >
      {isAreaOrMonumentGoalLibrary && goalLibraryView === "list" ? (
        <List className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
      ) : isSmallGoalCardDensity ? (
        <Grid2x2 className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
      ) : (
        <Grid3x3 className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
      )}
    </button>
  ), [
    goalLibraryView,
    handleGoalCardDensityToggle,
    isAreaOrMonumentGoalLibrary,
    isSmallGoalCardDensity,
  ]);

  const measureActiveGoalPanel = useCallback(() => {
    const nextHeight = goalsGridLoading
      ? getLoadingGoalPanelHeight()
      : getGoalPanelHeight(activeGoalPanel);
    if (!nextHeight) return;

    setGoalPanelHeight((currentHeight) =>
      currentHeight === nextHeight ? currentHeight : nextHeight
    );
  }, [
    activeGoalPanel,
    getGoalPanelHeight,
    getLoadingGoalPanelHeight,
    goalsGridLoading,
  ]);

  useLayoutEffect(() => {
    if (monumentView !== "goals") {
      return;
    }

    measureActiveGoalPanel();
  }, [
    activeGoalPanel,
    goalCardDensity,
    goalLibraryView,
    goalCampaignCards,
    goals,
    goalsGridLoading,
    measureActiveGoalPanel,
    monumentRoadmapsWithItems,
    monumentPriorityRoadmapItems,
    circleHabitRoadmapItems,
    monumentView,
    openGoalId,
    roadmapOpenGoal,
    restoreCampaignDrawerId,
    restoreCampaignGoalId,
    restoreGoalDrawerId,
    newCampaignGoalReveal,
    newProjectReveal,
    recentlyCompletedGoalIds,
  ]);

  useEffect(() => {
    if (monumentView !== "goals") return;

    const activePanel = goalsGridLoading
      ? loadingGoalPanelRef.current
      : activeGoalPanel === "completed"
        ? completedGoalPanelRef.current
        : activeGoalPanelRef.current;

    if (!activePanel) return;

    measureActiveGoalPanel();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            measureActiveGoalPanel();
          });
    resizeObserver?.observe(activePanel);

    if (typeof window === "undefined") {
      return () => {
        resizeObserver?.disconnect();
      };
    }

    window.addEventListener("resize", measureActiveGoalPanel);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureActiveGoalPanel);
    };
  }, [activeGoalPanel, goalsGridLoading, measureActiveGoalPanel, monumentView]);

  useLayoutEffect(() => {
    measureSelectedGoalsRoadmapPanel();
  }, [
    activeGoalPanel,
    goalPanelHeight,
    goalCardDensity,
    goalLibraryView,
    goalCampaignCards,
    goals,
    goalsGridLoading,
    loading,
    measureSelectedGoalsRoadmapPanel,
    monumentRoadmapsWithItems,
    monumentPriorityRoadmapItems,
    circleHabitRoadmapItems,
    openGoalId,
    roadmapOpenGoal,
    goalsRoadmapViewportWidth,
    recentlyCompletedGoalIds,
  ]);

  useEffect(() => {
    const goalsPanel = goalsViewPanelRef.current;
    const roadmapPanel = roadmapViewPanelRef.current;

    measureSelectedGoalsRoadmapPanel();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            measureSelectedGoalsRoadmapPanel();
          });
    if (goalsPanel) resizeObserver?.observe(goalsPanel);
    if (roadmapPanel) resizeObserver?.observe(roadmapPanel);

    if (typeof window === "undefined") {
      return () => {
        resizeObserver?.disconnect();
      };
    }

    window.addEventListener("resize", measureSelectedGoalsRoadmapPanel);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureSelectedGoalsRoadmapPanel);
    };
  }, [
    activeGoalPanel,
    goalPanelHeight,
    goalCardDensity,
    goalLibraryView,
    goalsGridLoading,
    loading,
    measureSelectedGoalsRoadmapPanel,
    circleHabitRoadmapItems,
    monumentView,
  ]);

  const handleGoalPanelPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (
        event.pointerType !== "pen" &&
        event.pointerType !== "mouse"
      ) {
        return;
      }

      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }

      goalPanelDragStartRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        deltaX: 0,
        deltaY: 0,
        axis: null,
        width: event.currentTarget.clientWidth,
        pointerId: event.pointerId,
      };

      setGoalPanelDragOffset(0);
    },
    []
  );

  const handleGoalPanelPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const gesture = goalPanelDragStartRef.current;

      if (!gesture || gesture.pointerId !== event.pointerId) {
        return;
      }

      const deltaX = event.clientX - gesture.startX;
      const deltaY = event.clientY - gesture.startY;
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

      if (gesture.axis !== "horizontal") {
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }

      const width =
        gesture.width || event.currentTarget.clientWidth || 1;
      const baseTransform = -activeGoalPanelIndex * width;
      const nextTransform = Math.max(
        -width,
        Math.min(0, baseTransform + deltaX)
      );

      setGoalPanelDragOffset(nextTransform - baseTransform);
    },
    [activeGoalPanelIndex]
  );

  const handleGoalPanelPointerEnd = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const gesture = goalPanelDragStartRef.current;

      if (!gesture || gesture.pointerId !== event.pointerId) {
        return;
      }

      goalPanelDragStartRef.current = null;
      setGoalPanelDragOffset(0);

      if (gesture.axis !== "horizontal") {
        return;
      }

      const horizontalDistance = Math.abs(gesture.deltaX);
      const releaseThreshold = Math.min(
        45,
        Math.max(28, gesture.width * 0.2)
      );

      if (
        horizontalDistance < releaseThreshold ||
        horizontalDistance < Math.abs(gesture.deltaY) * 1.15
      ) {
        return;
      }

      if (
        activeGoalPanel === "active" &&
        gesture.deltaX < -releaseThreshold
      ) {
        handleGoalPanelChange("completed");
        return;
      }

      if (
        activeGoalPanel === "completed" &&
        gesture.deltaX > releaseThreshold
      ) {
        handleGoalPanelChange("active");
      }
    },
    [activeGoalPanel, handleGoalPanelChange]
  );

  const handleGoalPanelPointerCancel = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const gesture = goalPanelDragStartRef.current;

      if (!gesture || gesture.pointerId !== event.pointerId) {
        return;
      }

      goalPanelDragStartRef.current = null;
      setGoalPanelDragOffset(0);
    },
    []
  );

  const resetGoalPanelTouch = useCallback(() => {
    goalPanelTouchRef.current = null;
    setGoalPanelDragOffset(0);
  }, []);

  const handleGoalPanelTouchStart = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      if (event.touches.length !== 1) {
        resetGoalPanelTouch();
        return;
      }

      const touch = event.touches[0];
      goalPanelTouchRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        deltaX: 0,
        deltaY: 0,
        axis: null,
        width: event.currentTarget.clientWidth,
      };
      setGoalPanelDragOffset(0);
    },
    [resetGoalPanelTouch]
  );

  const handleGoalPanelTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      const gesture = goalPanelTouchRef.current;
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
      const baseTransform = -activeGoalPanelIndex * width;
      const nextTransform = Math.max(
        -width,
        Math.min(0, baseTransform + deltaX)
      );
      setGoalPanelDragOffset(nextTransform - baseTransform);
    },
    [activeGoalPanelIndex]
  );

  const handleGoalPanelTouchEnd = useCallback(() => {
    const gesture = goalPanelTouchRef.current;
    if (!gesture) return;

    goalPanelTouchRef.current = null;
    setGoalPanelDragOffset(0);

    if (gesture.axis !== "horizontal") return;

    const horizontalDistance = Math.abs(gesture.deltaX);
    const releaseThreshold = Math.min(45, Math.max(28, gesture.width * 0.2));
    if (
      horizontalDistance < releaseThreshold ||
      horizontalDistance < Math.abs(gesture.deltaY) * 1.15
    ) {
      return;
    }

    if (activeGoalPanel === "active" && gesture.deltaX < -releaseThreshold) {
      handleGoalPanelChange("completed");
      return;
    }

    if (activeGoalPanel === "completed" && gesture.deltaX > releaseThreshold) {
      handleGoalPanelChange("active");
    }
  }, [activeGoalPanel, handleGoalPanelChange]);

  const handleGoalPanelWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      const horizontalDistance = Math.abs(event.deltaX);
      if (
        horizontalDistance < 28 ||
        horizontalDistance <= Math.abs(event.deltaY)
      ) {
        return;
      }

      const nextPanel = event.deltaX < 0 ? "completed" : "active";
      if (nextPanel === activeGoalPanel || goalPanelWheelLockedRef.current) {
        return;
      }

      event.preventDefault();
      goalPanelWheelLockedRef.current = true;
      handleGoalPanelChange(nextPanel);

      if (goalPanelWheelCooldownRef.current) {
        clearTimeout(goalPanelWheelCooldownRef.current);
      }
      goalPanelWheelCooldownRef.current = setTimeout(() => {
        goalPanelWheelLockedRef.current = false;
        goalPanelWheelCooldownRef.current = null;
      }, 650);
    },
    [activeGoalPanel, handleGoalPanelChange]
  );

  useEffect(() => {
    return () => {
      if (goalPanelWheelCooldownRef.current) {
        clearTimeout(goalPanelWheelCooldownRef.current);
      }
    };
  }, []);

  const holdRecentlyCompletedGoal = useCallback((goalId: string) => {
    setRecentlyCompletedGoalIds((current) => {
      const next = new Set(current);
      next.add(goalId);
      return next;
    });

    const existingTimer = recentlyCompletedGoalTimersRef.current.get(goalId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }

    const timer = window.setTimeout(() => {
      recentlyCompletedGoalTimersRef.current.delete(goalId);
      setRecentlyCompletedGoalIds((current) => {
        if (!current.has(goalId)) return current;
        const next = new Set(current);
        next.delete(goalId);
        return next;
      });
    }, RECENTLY_COMPLETED_GOAL_HOLD_MS);

    recentlyCompletedGoalTimersRef.current.set(goalId, timer);
  }, []);

  useEffect(() => {
    const recentlyCompletedGoalTimers =
      recentlyCompletedGoalTimersRef.current;

    return () => {
      recentlyCompletedGoalTimers.forEach((timer) => {
        window.clearTimeout(timer);
      });
      recentlyCompletedGoalTimers.clear();
    };
  }, []);

  const closeGoalDetailAfterFabOpen = useCallback(() => {
    const closeGoalDetail = () => {
      deferredGoalCloseFrameRef.current = null;
      setOpenGoalId(null);
      setRoadmapOpenGoal(null);
    };

    if (typeof window === "undefined") {
      closeGoalDetail();
      return;
    }

    if (deferredGoalCloseFrameRef.current !== null) {
      window.cancelAnimationFrame(deferredGoalCloseFrameRef.current);
    }

    deferredGoalCloseFrameRef.current = window.requestAnimationFrame(() => {
      deferredGoalCloseFrameRef.current =
        window.requestAnimationFrame(closeGoalDetail);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (
        typeof window !== "undefined" &&
        deferredGoalCloseFrameRef.current !== null
      ) {
        window.cancelAnimationFrame(deferredGoalCloseFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setOpenGoalId(null);
    setRestoreGoalDrawerId(null);
    setRestoreCampaignDrawerId(null);
    setRestoreCampaignGoalId(null);
    setRoadmapOpenGoal(null);
    setGoalCampaignCards([]);
    setMonumentPriorityRoadmapItems([]);
    setMonumentPriorityRoadmapError(null);
    setCircleHabitRoadmapItems([]);
    setCircleHabitRoadmapError(null);
  }, [resolvedSourceType, resolvedSourceId]);

  const decorate = useCallback((goal: Goal) => {
    try {
      return {
        ...goal,
        weight: computeGoalWeight(goal),
      };
    } catch (error) {
      console.error("Failed to compute monument goal weight:", {
        goalId: goal.id,
        roadmapId: goal.roadmapId ?? null,
        priorityRank: goal.priorityRank ?? null,
        error,
      });
      return {
        ...goal,
        weight: typeof goal.weight === "number" ? goal.weight : 0,
      };
    }
  }, []);

  const mapGoalRowToDisplayGoal = useCallback(
    (
      goalRow: GoalRowWithRelations,
      skillIconLookup: Map<string, string | null>,
      fallback?: Partial<Goal>
    ): Goal => {
      const resolveSkillEmoji = (skillId?: string | null) => {
        if (!skillId) return null;
        return skillIconLookup.get(skillId ?? "") ?? null;
      };

      const goalSkills = new Set<string>(fallback?.skills ?? []);
      const projList: Project[] = (goalRow.projects ?? []).map((project) => {
        const normalizedTasks = (project.tasks ?? []).map((task) => {
          const normalized = {
            id: task.id,
            name: task.name ?? "Untitled task",
            stage: task.stage,
            completedAt: task.completed_at ?? null,
            skillId: task.skill_id ?? null,
            priorityCode: task.priority ?? null,
            energyCode: normalizeEnergyCode(task.energy),
            skillIcon: resolveSkillEmoji(task.skill_id ?? null),
            isNew: false,
          };
          if (normalized.skillId) {
            goalSkills.add(normalized.skillId);
          }
          return normalized;
        });
        const projectSkillIds: string[] = [];
        (project.project_skills ?? []).forEach((record) => {
          if (record?.skill_id) {
            goalSkills.add(record.skill_id);
            projectSkillIds.push(record.skill_id);
          }
        });
        const total = normalizedTasks.length;
        const done = normalizedTasks.filter((task) =>
          Boolean(task.completedAt)
        ).length;
        const isCompleted =
          typeof project.completed_at === "string" &&
          project.completed_at.length > 0;
        const effectiveStage = isCompleted ? "RELEASE" : (project.stage ?? "BUILD");
        let progress = total ? Math.round((done / total) * 100) : 0;
        if (isCompleted || isProjectStageComplete(effectiveStage)) {
          progress = 100;
        }
        const status = isCompleted
          ? "Done"
          : projectStageToStatus(effectiveStage);
        const schedulerTasks: TaskLite[] = normalizedTasks.map(toSchedulerTask);
        const relatedTaskWeightSum = schedulerTasks.reduce(
          (sum, task) => sum + taskWeight(task),
          0
        );
        const projectWeightValue = projectWeight(
          toSchedulerProject({
            id: project.id,
            priorityCode: project.priority ?? undefined,
            stage: effectiveStage,
            dueDate: project.due_date ?? undefined,
          }),
          relatedTaskWeightSum
        );
        const normalizedTaskSkillIds = normalizedTasks
          .map((task) => task.skillId)
          .filter((value): value is string => Boolean(value));
        const projectEmoji =
          projectSkillIds
            .map(resolveSkillEmoji)
            .find((emoji): emoji is string => Boolean(emoji)) ??
          normalizedTaskSkillIds
            .map(resolveSkillEmoji)
            .find((emoji): emoji is string => Boolean(emoji)) ??
          monumentEmoji ??
          null;

        const tasksWithDisplayIcons = normalizedTasks.map((task) => ({
          ...task,
          skillIcon: task.skillIcon ?? projectEmoji ?? monumentEmoji ?? null,
        }));

        const rawEnergy = extractLookupName(project.energy);
        const rawPriority = extractLookupName(project.priority);
        const energyCode = normalizeEnergyCode(rawEnergy);
        const priorityCode = normalizePriorityCode(rawPriority);

        return {
          id: project.id,
          name: project.name,
          status,
          progress,
          energy: mapEnergy(energyCode),
          energyCode,
          dueDate: project.due_date ?? undefined,
          emoji: projectEmoji,
          stage: effectiveStage,
          priorityCode,
          durationMinutes:
            typeof project.duration_min === "number" &&
            Number.isFinite(project.duration_min)
              ? project.duration_min
              : null,
          skillIds: projectSkillIds,
          weight: projectWeightValue,
          globalRank:
            typeof project.global_rank === "number" &&
            Number.isFinite(project.global_rank) &&
            project.global_rank > 0
              ? project.global_rank
              : null,
          isNew: false,
          tasks: tasksWithDisplayIcons,
        };
      });

      let derivedProgress =
        projList.length > 0
          ? Math.round(
              projList.reduce((sum, project) => sum + project.progress, 0) /
                projList.length
            )
          : 0;
      const normalizedStatus = normalizeGoalStatus(goalRow.status, goalRow.active);
      if (normalizedStatus === "COMPLETED") {
        derivedProgress = 100;
      }

      const goalPrioritySource =
        goalRow.priority_code ?? extractLookupName(goalRow.priority);
      const normalizedGoalPriorityCode = goalPrioritySource
        ? goalPrioritySource.toUpperCase()
        : null;
      const goalEnergySource =
        goalRow.energy_code ?? extractLookupName(goalRow.energy);
      const normalizedGoalEnergyCode = goalEnergySource
        ? goalEnergySource.toUpperCase()
        : null;

      return decorate({
        id: goalRow.id,
        title: goalRow.name,
        emoji: goalRow.emoji ?? fallback?.emoji ?? undefined,
        priority: mapPriority(goalPrioritySource),
        energy: mapEnergy(goalEnergySource),
        progress: derivedProgress,
        status: normalizedStatus,
        active: normalizedStatus === "ACTIVE",
        createdAt: goalRow.created_at ?? fallback?.createdAt ?? "",
        updatedAt: goalRow.created_at ?? fallback?.updatedAt ?? "",
        dueDate: goalRow.due_date ?? fallback?.dueDate,
        projects: projList,
        monumentId: goalRow.monument_id ?? fallback?.monumentId ?? null,
        circleId: goalRow.circle_id ?? fallback?.circleId ?? null,
        areaId: goalRow.area_id ?? fallback?.areaId ?? null,
        monumentEmoji: fallback?.monumentEmoji ?? monumentEmoji ?? null,
        roadmapId: goalRow.roadmap_id ?? fallback?.roadmapId ?? null,
        priorityCode: normalizedGoalPriorityCode,
        energyCode: normalizedGoalEnergyCode,
        weightBoost: goalRow.weight_boost ?? fallback?.weightBoost ?? 0,
        skills: Array.from(goalSkills),
        priorityRank:
          typeof goalRow.priority_rank === "number" &&
          Number.isFinite(goalRow.priority_rank)
            ? goalRow.priority_rank
            : fallback?.priorityRank,
        globalRank: parseGlobalRank(goalRow.global_rank) ?? fallback?.globalRank,
        why: goalRow.why || fallback?.why,
      });
    },
    [decorate, monumentEmoji]
  );

  const fetchGoalForDisplay = useCallback(
    async (goalId: string, fallback?: Partial<Goal>): Promise<Goal | null> => {
      const fallbackGoal = fallback
        ? decorate({
            id: fallback.id ?? goalId,
            title: fallback.title ?? "Untitled goal",
            emoji: fallback.emoji,
            priority: fallback.priority ?? "Low",
            energy: fallback.energy ?? "No",
            progress: fallback.progress ?? 0,
            status: fallback.status ?? "ACTIVE",
            active: fallback.active ?? true,
            createdAt: fallback.createdAt ?? "",
            updatedAt: fallback.updatedAt ?? "",
            dueDate: fallback.dueDate,
            projects: fallback.projects ?? [],
            monumentId: fallback.monumentId ?? resolvedMonumentId,
            circleId:
              fallback.circleId ??
              (resolvedSourceType === "circle" ? resolvedSourceId : null),
            areaId:
              fallback.areaId ??
              (resolvedSourceType === "area" ? resolvedSourceId : null),
            monumentEmoji: fallback.monumentEmoji ?? monumentEmoji ?? null,
            roadmapId: fallback.roadmapId ?? null,
            priorityCode: fallback.priorityCode ?? "NO",
            energyCode: fallback.energyCode ?? "NO",
            skills: fallback.skills ?? [],
            weightBoost: fallback.weightBoost ?? 0,
            why: fallback.why,
            priorityRank: fallback.priorityRank,
          })
        : null;

      try {
        if (!userId || !resolvedSourceId) {
          return fallbackGoal;
        }

        const goalRow = await fetchGoalWithRelationsById(
          goalId,
          userId,
          resolvedSourceType,
          resolvedSourceId
        );
        if (!goalRow) {
          return fallbackGoal;
        }

        let skillIconLookup = new Map<string, string | null>();
        if (userId) {
          const skills = await getSkillsForUser(userId).catch(() => []);
          skillIconLookup = new Map(
            skills.map((skill) => [skill.id, skill.icon ?? null])
          );
        }

        return mapGoalRowToDisplayGoal(goalRow, skillIconLookup, fallback);
      } catch (err) {
        console.warn("Failed to fetch goal for roadmap display:", err);
        return fallbackGoal;
      }
    },
    [
      decorate,
      mapGoalRowToDisplayGoal,
      monumentEmoji,
      resolvedMonumentId,
      resolvedSourceId,
      resolvedSourceType,
      userId,
    ]
  );

  const refreshTrueRoadmaps = useCallback(async () => {
    const supabase = getSupabaseBrowser();
    if (!supabase || !resolvedSourceId) {
      setMonumentRoadmapsWithItems([]);
      setMonumentPriorityRoadmapItems([]);
      setMonumentPriorityRoadmapError(null);
      setCircleHabitRoadmapItems([]);
      setCircleHabitRoadmapError(null);
      setGoalCampaignCards([]);
      return;
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setMonumentRoadmapsWithItems([]);
      setMonumentPriorityRoadmapItems([]);
      setMonumentPriorityRoadmapError(null);
      setCircleHabitRoadmapItems([]);
      setCircleHabitRoadmapError(null);
      setGoalCampaignCards([]);
      return;
    }

    setUserId(user.id);
    const [
      trueRoadmaps,
      campaignCards,
      priorityRoadmapItems,
      circleHabitItems,
    ] = await Promise.all([
      resolvedSourceType === "circle"
        ? fetchTrueRoadmapsForCircle(user.id, resolvedSourceId)
        : resolvedSourceType === "area"
          ? fetchTrueRoadmapsForArea(user.id, resolvedSourceId, {
              reconcile: true,
            })
          : fetchTrueRoadmapsForMonument(user.id, resolvedSourceId, {
              reconcile: true,
            }),
      resolvedSourceType === "circle"
        ? listGoalCampaignCards(user.id).catch((err) => {
            console.error("Error refreshing Circle campaign cards", err);
            return [] as GoalCampaignCardData[];
          })
        : Promise.resolve([] as GoalCampaignCardData[]),
      resolvedSourceType === "monument"
        ? fetchMonumentPriorityRoadmapItems(user.id).catch(
            (err) => {
              console.error("Error refreshing Monument priority roadmap", err);
              return [] as GlobalPriorityRoadmapItem[];
            }
          )
        : resolvedSourceType === "circle"
          ? fetchCirclePriorityRoadmapItems(user.id, resolvedSourceId).catch(
              (err) => {
                console.error("Error refreshing Circle priority roadmap", err);
                return [] as GlobalPriorityRoadmapItem[];
              }
            )
          : resolvedSourceType === "area"
            ? fetchAreaPriorityRoadmapItems(user.id, resolvedSourceId).catch(
                (err) => {
                  console.error("Error refreshing Area priority roadmap", err);
                  return [] as GlobalPriorityRoadmapItem[];
                }
              )
          : Promise.resolve([] as GlobalPriorityRoadmapItem[]),
      resolvedSourceType === "circle"
        ? fetchCircleHabitRoadmapItems(user.id, resolvedSourceId).catch(
            (err) => {
              console.error("Error refreshing Circle Habit roadmap", err);
              setCircleHabitRoadmapError("Unable to load Circle Habits.");
              return [] as RoadmapHabitItem[];
            }
          )
        : Promise.resolve([] as RoadmapHabitItem[]),
    ]);
    setMonumentRoadmapsWithItems(trueRoadmaps);
    setGoalCampaignCards(campaignCards);
    setMonumentPriorityRoadmapItems(priorityRoadmapItems);
    setMonumentPriorityRoadmapError(null);
    setCircleHabitRoadmapItems(circleHabitItems);
    if (resolvedSourceType !== "circle") {
      setCircleHabitRoadmapError(null);
    }
  }, [resolvedSourceId, resolvedSourceType]);

  const refreshSourceHierarchy = useCallback(async () => {
    const supabase = getSupabaseBrowser();
    if (!supabase || !resolvedSourceId) {
      return;
    }

    const requestId = sourceHierarchyRefreshRequestRef.current + 1;
    sourceHierarchyRefreshRequestRef.current = requestId;

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (
        !user ||
        !sourceHierarchyMountedRef.current ||
        sourceHierarchyRefreshRequestRef.current !== requestId
      ) {
        return;
      }

      setUserId(user.id);

      const [
        trueRoadmaps,
        campaignCards,
        priorityRoadmapItems,
        circleHabitItemsResult,
        skills,
        fullGoalRows,
      ] = await Promise.all([
        resolvedSourceType === "circle"
          ? fetchTrueRoadmapsForCircle(user.id, resolvedSourceId)
          : resolvedSourceType === "area"
            ? fetchTrueRoadmapsForArea(user.id, resolvedSourceId, {
                reconcile: true,
              })
            : fetchTrueRoadmapsForMonument(user.id, resolvedSourceId, {
                reconcile: true,
              }),
        resolvedSourceType === "circle"
          ? listGoalCampaignCards(user.id).catch((err) => {
              console.error("Error refreshing Circle campaign cards", err);
              return [] as GoalCampaignCardData[];
            })
          : Promise.resolve([] as GoalCampaignCardData[]),
        resolvedSourceType === "monument"
          ? fetchMonumentPriorityRoadmapItems(user.id).catch((err) => {
              console.error("Error refreshing Monument priority roadmap", err);
              return [] as GlobalPriorityRoadmapItem[];
            })
          : resolvedSourceType === "circle"
            ? fetchCirclePriorityRoadmapItems(user.id, resolvedSourceId).catch(
                (err) => {
                  console.error("Error refreshing Circle priority roadmap", err);
                  return [] as GlobalPriorityRoadmapItem[];
                }
              )
            : resolvedSourceType === "area"
              ? fetchAreaPriorityRoadmapItems(user.id, resolvedSourceId).catch(
                  (err) => {
                    console.error("Error refreshing Area priority roadmap", err);
                    return [] as GlobalPriorityRoadmapItem[];
                  }
                )
            : Promise.resolve([] as GlobalPriorityRoadmapItem[]),
        resolvedSourceType === "circle"
          ? fetchCircleHabitRoadmapItems(user.id, resolvedSourceId)
              .then((items) => ({ items, error: null as unknown }))
              .catch((err) => {
                console.error("Error refreshing Circle Habit roadmap", err);
                return {
                  items: [] as RoadmapHabitItem[],
                  error: err as unknown,
                };
              })
          : Promise.resolve({
              items: [] as RoadmapHabitItem[],
              error: null as unknown,
            }),
        getSkillsForUser(user.id).catch(() => []),
        fetchGoalsFullRelationsForSource(
          resolvedSourceType,
          resolvedSourceId,
          user.id
        ),
      ]);

      if (
        !sourceHierarchyMountedRef.current ||
        sourceHierarchyRefreshRequestRef.current !== requestId
      ) {
        return;
      }

      const skillIconLookup = new Map(
        skills.map((skill) => [skill.id, skill.icon ?? null])
      );
      const hydratedGoals = sortGoalsForDisplay(
        fullGoalRows.map((goalRow) =>
          mapGoalRowToDisplayGoal(goalRow, skillIconLookup)
        )
      );

      setGoals(hydratedGoals);
      hydratedGoalIdsRef.current = new Set(
        fullGoalRows.map((goalRow) => goalRow.id)
      );
      loadedGoalsSourceKeyRef.current = goalsSourceKey;
      setMonumentRoadmapsWithItems(trueRoadmaps);
      setGoalCampaignCards(campaignCards);
      setMonumentPriorityRoadmapItems(priorityRoadmapItems);
      setMonumentPriorityRoadmapError(null);
      setCircleHabitRoadmapItems(circleHabitItemsResult.items);
      setCircleHabitRoadmapError(
        circleHabitItemsResult.error ? "Unable to load Circle Habits." : null
      );
      setGoalsDisplayReadyKey(goalsDisplayKey);
      setRoadmapsDisplayReadyKey(goalsDisplayKey);
      setLoading(false);
    } catch (err) {
      console.error(`Error refreshing ${resolvedSourceType} source hierarchy`, err);
    }
  }, [
    goalsDisplayKey,
    goalsSourceKey,
    mapGoalRowToDisplayGoal,
    resolvedSourceId,
    resolvedSourceType,
  ]);

  const isGoalLinkedToCurrentSource = useCallback(
    (goal: {
      monumentId?: string | null;
      circleId?: string | null;
      areaId?: string | null;
    }) => isGoalLinkedToSource(resolvedSourceType, resolvedSourceId, goal),
    [resolvedSourceId, resolvedSourceType]
  );

  const isRoadmapGoalLinkedToCurrentSource = useCallback(
    (goal: {
      monument_id?: string | null;
      circle_id?: string | null;
      area_id?: string | null;
    }) => isGoalLinkedToSource(resolvedSourceType, resolvedSourceId, goal),
    [resolvedSourceId, resolvedSourceType]
  );

  const replaceGoalInRenderedHierarchy = useCallback((nextGoal: Goal) => {
    const upsertGoal = (current: Goal[]) =>
      sortGoalsForDisplay([
        ...current.filter((goal) => goal.id !== nextGoal.id),
        nextGoal,
      ]);

    setGoals(upsertGoal);
    setRoadmapOpenGoal((current) =>
      current?.id === nextGoal.id ? nextGoal : current
    );
    hydratedGoalIdsRef.current.add(nextGoal.id);
  }, []);

  const refreshRenderedGoal = useCallback(
    async (
      goalId: string,
      fallback?: Goal,
      includesCreatedEntity?: (goal: Goal) => boolean
    ) => {
      const requestId = (goalRefreshRequestRef.current.get(goalId) ?? 0) + 1;
      goalRefreshRequestRef.current.set(goalId, requestId);
      const refreshedGoal = await fetchGoalForDisplay(goalId, fallback);
      if (goalRefreshRequestRef.current.get(goalId) !== requestId) {
        return true;
      }
      if (
        !refreshedGoal ||
        !sourceHierarchyMountedRef.current ||
        (includesCreatedEntity && !includesCreatedEntity(refreshedGoal))
      ) {
        return false;
      }

      replaceGoalInRenderedHierarchy(refreshedGoal);
      return true;
    },
    [fetchGoalForDisplay, replaceGoalInRenderedHierarchy]
  );

  useEffect(() => {
    const goalRefreshRequests = goalRefreshRequestRef.current;
    sourceHierarchyMountedRef.current = true;
    return () => {
      sourceHierarchyMountedRef.current = false;
      sourceHierarchyRefreshRequestRef.current += 1;
      goalRefreshRequests.clear();
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleCreatorEntitySaved = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          entityType?: string;
          entityId?: string;
          action?: string;
          monumentId?: string | null;
          circleId?: string | null;
          areaId?: string | null;
          campaignId?: string | null;
          goalId?: string | null;
          projectId?: string | null;
          preserveDrawer?: {
            type?: string;
            id?: string;
            parentId?: string | null;
          } | null;
        }>
      ).detail;
      const entityType = detail?.entityType;
      if (
        entityType !== "GOAL" &&
        entityType !== "PROJECT" &&
        entityType !== "TASK" &&
        entityType !== "HABIT"
      ) {
        return;
      }

      if (entityType === "GOAL" && detail?.entityId) {
        const movedGoalId = detail.entityId;
        const eventGoal = {
          monumentId: detail.monumentId ?? null,
          circleId: detail.circleId ?? null,
          areaId: detail.areaId ?? null,
        };
        if (!isGoalLinkedToCurrentSource(eventGoal)) {
          setGoals((current) =>
            current.filter((goal) => goal.id !== movedGoalId)
          );
          setMonumentRoadmapsWithItems((current) =>
            current.map((roadmap) => ({
              ...roadmap,
              goals: roadmap.goals.filter((goal) => goal.id !== movedGoalId),
              items: roadmap.items
                .map((item) => {
                  if (item.goal?.id === movedGoalId) {
                    return { ...item, goal: null };
                  }
                  if (!item.campaign) {
                    return item;
                  }
                  const campaignGoals = item.campaign.goals.filter(
                    (goal) => goal.id !== movedGoalId
                  );
                  return {
                    ...item,
                    campaign:
                      campaignGoals.length > 0
                        ? { ...item.campaign, goals: campaignGoals }
                        : null,
                  };
                })
                .filter((item) => {
                  if (item.item_type === "CAMPAIGN") {
                    return Boolean(item.campaign);
                  }
                  if (item.item_type === "GOAL") {
                    return Boolean(item.goal);
                  }
                  return true;
                }),
            }))
          );
          setMonumentPriorityRoadmapItems((current) =>
            removeGoalFromPriorityRoadmapItems(current, movedGoalId)
          );
          setRoadmapOpenGoal((current) =>
            current?.id === movedGoalId ? null : current
          );
          setOpenGoalId((current) =>
            current === movedGoalId ? null : current
          );
        }
      }

      if (detail?.action === "created") {
        if (
          entityType === "GOAL" &&
          detail.preserveDrawer?.type === "campaign"
        ) {
          const campaignId = detail.campaignId ?? detail.preserveDrawer.id;
          if (campaignId && detail.entityId) {
            setRestoreGoalDrawerId(null);
            setRestoreCampaignDrawerId(campaignId);
            setRestoreCampaignGoalId(null);
            setNewCampaignGoalReveal({
              campaignId,
              goalId: detail.entityId,
            });
          }
        }

        if (entityType === "GOAL" && detail.entityId) {
          const eventGoal = {
            monumentId: detail.monumentId ?? null,
            circleId: detail.circleId ?? null,
            areaId: detail.areaId ?? null,
          };
          if (isGoalLinkedToCurrentSource(eventGoal)) {
            void refreshRenderedGoal(detail.entityId).then((handled) => {
              if (!handled) void refreshSourceHierarchy();
            });
          }
          return;
        }

        if (
          entityType === "PROJECT" &&
          detail.preserveDrawer?.type === "goal"
        ) {
          const goalId = detail.goalId ?? detail.preserveDrawer.id;
          if (goalId && detail.entityId) {
            const campaignId = detail.preserveDrawer.parentId ?? null;
            setNewProjectReveal({
              goalId,
              projectId: detail.entityId,
              campaignId,
            });

            if (campaignId) {
              setRestoreGoalDrawerId(null);
              setRoadmapOpenGoal((current) =>
                current?.id === goalId ? null : current
              );
              setRestoreCampaignDrawerId(campaignId);
              setRestoreCampaignGoalId(goalId);
            } else {
              setRestoreCampaignDrawerId(null);
              setRestoreCampaignGoalId(null);
              setOpenGoalId(goalId);
              setRestoreGoalDrawerId(goalId);

              const currentGoal = goals.find((goal) => goal.id === goalId);
              if (currentGoal) {
                setRoadmapOpenGoal(currentGoal);
              }
            }
          }
        }

        if (entityType === "PROJECT" && detail.goalId) {
          const renderedGoal = goals.find((goal) => goal.id === detail.goalId);
          const renderedRoadmapGoal =
            roadmapOpenGoal?.id === detail.goalId ? roadmapOpenGoal : undefined;
          const fallback = renderedGoal ?? renderedRoadmapGoal;
          if (fallback) {
            void refreshRenderedGoal(
              detail.goalId,
              fallback,
              (goal) =>
                goal.projects.some((project) => project.id === detail.entityId)
            ).then((handled) => {
              if (!handled) void refreshSourceHierarchy();
            });
          }
          return;
        }

        if (entityType === "TASK" && detail.projectId) {
          const parentGoal = goals.find((goal) =>
            goal.projects.some((project) => project.id === detail.projectId)
          );
          const parentRoadmapGoal =
            roadmapOpenGoal?.projects.some(
              (project) => project.id === detail.projectId
            )
              ? roadmapOpenGoal
              : undefined;
          const fallback = parentGoal ?? parentRoadmapGoal;
          if (fallback) {
            void refreshRenderedGoal(
              fallback.id,
              fallback,
              (goal) =>
                goal.projects.some((project) =>
                  project.tasks.some((task) => task.id === detail.entityId)
                )
            ).then((handled) => {
              if (!handled) void refreshSourceHierarchy();
            });
          }
          return;
        }
      }

      setRefreshVersion((current) => current + 1);
    };

    window.addEventListener(
      "creator:entity-saved",
      handleCreatorEntitySaved
    );
    return () => {
      window.removeEventListener(
        "creator:entity-saved",
        handleCreatorEntitySaved
      );
    };
  }, [
    goals,
    isGoalLinkedToCurrentSource,
    refreshRenderedGoal,
    refreshSourceHierarchy,
    roadmapOpenGoal,
  ]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const shouldPreserveDisplayState =
        loadedGoalsSourceKeyRef.current === goalsSourceKey;
      const supabase = getSupabaseBrowser();
      if (!supabase || !resolvedSourceId) {
        loadedGoalsSourceKeyRef.current = null;
        setMonumentRoadmapsWithItems([]);
        setMonumentPriorityRoadmapItems([]);
        setMonumentPriorityRoadmapError(null);
        setCircleHabitRoadmapItems([]);
        setCircleHabitRoadmapError(null);
        setGoalCampaignCards([]);
        setGoals([]);
        setGoalsDisplayReadyKey(goalsDisplayKey);
        setRoadmapsDisplayReadyKey(goalsDisplayKey);
        setLoading(false);
        return;
      }
      if (shouldPreserveDisplayState) {
        setLoading(false);
        setGoalsDisplayReadyKey(goalsDisplayKey);
        setRoadmapsDisplayReadyKey(goalsDisplayKey);
      } else {
        setLoading(true);
        setGoals([]);
        setGoalsDisplayReadyKey(null);
        setRoadmapsDisplayReadyKey(null);
        setMonumentRoadmapsWithItems([]);
        setMonumentPriorityRoadmapItems([]);
        setMonumentPriorityRoadmapError(null);
        setCircleHabitRoadmapItems([]);
        setCircleHabitRoadmapError(null);
        setGoalCampaignCards([]);
        hydratedGoalIdsRef.current.clear();
      }
      try {
        if (!authReady) {
          return;
        }
        if (cancelled) return;
        if (!user) {
          setGoalCampaignCards([]);
          setMonumentPriorityRoadmapItems([]);
          setMonumentPriorityRoadmapError(null);
          setCircleHabitRoadmapItems([]);
          setCircleHabitRoadmapError(null);
          loadedGoalsSourceKeyRef.current = goalsSourceKey;
          setGoalsDisplayReadyKey(goalsDisplayKey);
          setRoadmapsDisplayReadyKey(goalsDisplayKey);
          setLoading(false);
          return;
        }
        setUserId(user.id);

        const skillsPromise = getSkillsForUser(user.id).catch(() => []);
        const roadmapsPromise =
          (
            resolvedSourceType === "circle"
              ? fetchTrueRoadmapsForCircle(user.id, resolvedSourceId)
              : resolvedSourceType === "area"
                ? fetchTrueRoadmapsForArea(user.id, resolvedSourceId, {
                    reconcile: true,
                  })
              : fetchTrueRoadmapsForMonument(user.id, resolvedSourceId, {
                  reconcile: true,
                })
          ).catch((err) => {
            console.error(`Error loading ${resolvedSourceType} roadmaps`, err);
            return [] as RoadmapWithItems[];
          });
        const goalsPromise = fetchGoalsWithRelationsForSource(
          resolvedSourceType,
          resolvedSourceId,
          user.id
        );
        const campaignCardsPromise =
          resolvedSourceType === "circle"
            ? listGoalCampaignCards(user.id).catch((err) => {
                console.error("Error loading Circle campaign cards", err);
                return [] as GoalCampaignCardData[];
              })
            : Promise.resolve([] as GoalCampaignCardData[]);
        const priorityRoadmapItemsPromise =
          resolvedSourceType === "monument"
            ? fetchMonumentPriorityRoadmapItems(user.id).catch(
                (err) => {
                  console.error("Error loading Monument priority roadmap", err);
                  return [] as GlobalPriorityRoadmapItem[];
                }
              )
            : resolvedSourceType === "circle"
              ? fetchCirclePriorityRoadmapItems(user.id, resolvedSourceId).catch(
                  (err) => {
                    console.error("Error loading Circle priority roadmap", err);
                    return [] as GlobalPriorityRoadmapItem[];
                  }
                )
              : resolvedSourceType === "area"
                ? fetchAreaPriorityRoadmapItems(user.id, resolvedSourceId).catch(
                    (err) => {
                      console.error("Error loading Area priority roadmap", err);
                      return [] as GlobalPriorityRoadmapItem[];
                    }
                  )
              : Promise.resolve([] as GlobalPriorityRoadmapItem[]);
        const circleHabitRoadmapItemsPromise =
          resolvedSourceType === "circle"
            ? fetchCircleHabitRoadmapItems(user.id, resolvedSourceId)
                .then((items) => ({ items, error: null as unknown }))
                .catch((err) => {
                  console.error("Error loading Circle Habit roadmap", err);
                  return {
                    items: [] as RoadmapHabitItem[],
                    error: err as unknown,
                  };
                })
            : Promise.resolve({
                items: [] as RoadmapHabitItem[],
                error: null as unknown,
              });
        const fullGoalsPromise = fetchGoalsFullRelationsForSource(
          resolvedSourceType,
          resolvedSourceId,
          user.id
        );
        const fullGoalsResultPromise = fullGoalsPromise
          .then((fullRows) => ({ fullRows, error: null }))
          .catch((error) => ({
            fullRows: [] as GoalRowWithRelations[],
            error,
          }));

        // First paint: do not make the visible Goal list wait for
        // Roadmaps, priority data, Skills, or full relation hydration.
        const rows = await goalsPromise;
        if (cancelled) return;

        const mapped: Goal[] = sortGoalsForDisplay(
          rows.map((g) => mapGoalRowToDisplayGoal(g, new Map()))
        );

        setGoals(mapped);
        hydratedGoalIdsRef.current.clear();
        loadedGoalsSourceKeyRef.current = goalsSourceKey;
        setGoalsDisplayReadyKey(goalsDisplayKey);
        setLoading(false);

        // Give React/browser a chance to paint the usable Goal list
        // before processing the secondary hydration results.
        if (typeof window !== "undefined") {
          await new Promise<void>((resolve) => {
            window.requestAnimationFrame(() => resolve());
          });
        }

        if (cancelled) return;

        const [
          trueMonumentRoadmaps,
          skills,
          campaignCards,
          priorityRoadmapItems,
          circleHabitRoadmapItemsResult,
          fullGoalsResult,
        ] =
          await Promise.all([
            roadmapsPromise,
            skillsPromise,
            campaignCardsPromise,
            priorityRoadmapItemsPromise,
            circleHabitRoadmapItemsPromise,
            fullGoalsResultPromise,
          ]);
        if (cancelled) return;

        setMonumentRoadmapsWithItems(trueMonumentRoadmaps);
        setGoalCampaignCards(campaignCards);
        setMonumentPriorityRoadmapItems(priorityRoadmapItems);
        setMonumentPriorityRoadmapError(null);
        setCircleHabitRoadmapItems(circleHabitRoadmapItemsResult.items);
        setCircleHabitRoadmapError(
          circleHabitRoadmapItemsResult.error
            ? "Unable to load Circle Habits."
            : null
        );
        setRoadmapsDisplayReadyKey(goalsDisplayKey);

        if (fullGoalsResult.error) {
          console.error(
            `Error hydrating ${resolvedSourceType} goal relations`,
            fullGoalsResult.error
          );
          setGoals(mapped);
          hydratedGoalIdsRef.current.clear();
          loadedGoalsSourceKeyRef.current = goalsSourceKey;
          setGoalsDisplayReadyKey(goalsDisplayKey);
          setLoading(false);
          return;
        }

        const skillIconLookup = new Map(
          skills.map((skill) => [skill.id, skill.icon ?? null])
        );

        const fallbackGoalsById = new Map(mapped.map((goal) => [goal.id, goal]));
        const shouldUseMappedFallback =
          mapped.length > 0 && fullGoalsResult.fullRows.length === 0;
        if (shouldUseMappedFallback) {
          console.warn(
            `Hydrated ${resolvedSourceType} goal relations returned no rows; rendering first-pass goals as fallback`
          );
        }
        const hydratedGoals = shouldUseMappedFallback
          ? mapped
          : sortGoalsForDisplay(
              fullGoalsResult.fullRows.map((goalRow) =>
                mapGoalRowToDisplayGoal(
                  goalRow,
                  skillIconLookup,
                  fallbackGoalsById.get(goalRow.id)
                )
              )
            );

        setGoals(hydratedGoals);
        hydratedGoalIdsRef.current = shouldUseMappedFallback
          ? new Set()
          : new Set(fullGoalsResult.fullRows.map((goalRow) => goalRow.id));
        loadedGoalsSourceKeyRef.current = goalsSourceKey;
        setGoalsDisplayReadyKey(goalsDisplayKey);
        setLoading(false);
      } catch (err) {
        console.error(`Error loading ${resolvedSourceType} goals`, err);
        if (!cancelled) {
          if (!shouldPreserveDisplayState) {
            loadedGoalsSourceKeyRef.current = null;
            setGoals([]);
            setMonumentRoadmapsWithItems([]);
            setMonumentPriorityRoadmapItems([]);
            setMonumentPriorityRoadmapError(null);
            setCircleHabitRoadmapItems([]);
            setCircleHabitRoadmapError(null);
            setGoalCampaignCards([]);
          }
          setGoalsDisplayReadyKey(goalsDisplayKey);
          setRoadmapsDisplayReadyKey(goalsDisplayKey);
          setLoading(false);
        }
      }
    };
    load();

    return () => {
      cancelled = true;
    };
  }, [
    resolvedSourceId,
    resolvedSourceType,
    monumentEmoji,
    decorate,
    goalsSourceKey,
    goalsDisplayKey,
    mapGoalRowToDisplayGoal,
    refreshVersion,
    authReady,
    user,
  ]);

  const refreshGoalStatus = useCallback(
    async (goalId: string) => {
      if (!goalId) return;
      try {
        const statusRow = await getGoalStatusById(goalId);
        if (!statusRow?.status) return;
        setGoals((prev) =>
          prev.map((goal) =>
            goal.id === goalId
              ? {
                  ...goal,
                  status: normalizeGoalStatus(statusRow.status),
                  updatedAt: statusRow.updatedAt ?? goal.updatedAt,
                }
              : goal
          )
        );
      } catch (err) {
        console.error("Failed to refresh goal status:", err);
      }
    },
    []
  );

  const handleProjectUpdated = useCallback(
    (goalId: string, projectId: string, updates: Partial<Project>) => {
      const updateGoalProject = (goal: Goal) => {
        if (goal.id !== goalId) return goal;
        const existingProject = goal.projects.find(
          (project) => project.id === projectId
        );
        return {
          ...goal,
          projects: existingProject
            ? goal.projects.map((project) =>
                project.id === projectId ? { ...project, ...updates } : project
              )
            : [...goal.projects, buildProjectFromUpdates(projectId, updates)],
        };
      };

      setGoals((prev) => prev.map(updateGoalProject));
      setRoadmapOpenGoal((current) =>
        current?.id === goalId ? updateGoalProject(current) : current
      );
      void refreshGoalStatus(goalId);
    },
    [refreshGoalStatus]
  );

  const handleProjectDeleted = useCallback(
    (goalId: string, projectId: string) => {
      setGoals((prev) =>
        prev.map((goal) => {
          if (goal.id !== goalId) return goal;
          return {
            ...goal,
            projects: goal.projects.filter(
              (project) => project.id !== projectId
            ),
          };
        })
      );
      void refreshGoalStatus(goalId);
    },
    [refreshGoalStatus]
  );

  const handleNewCampaignGoalRevealComplete = useCallback(
    (campaignId: string, goalId: string) => {
      setNewCampaignGoalReveal((current) =>
        current?.campaignId === campaignId && current.goalId === goalId
          ? null
          : current
      );
    },
    []
  );

  const handleNewProjectRevealComplete = useCallback(
    (goalId: string, projectId: string) => {
      setNewProjectReveal((current) =>
        current?.goalId === goalId && current.projectId === projectId
          ? null
          : current
      );
    },
    []
  );

  const handleGoalOpenChange = useCallback(
    (goalId: string, isOpen: boolean) => {
      if (isOpen && !hydratedGoalIdsRef.current.has(goalId)) {
        const currentGoal = goals.find((goal) => goal.id === goalId);
        if (currentGoal && currentGoal.projects.length === 0) {
          hydratedGoalIdsRef.current.add(goalId);
          void fetchGoalForDisplay(goalId, currentGoal)
            .then((fullGoal) => {
              if (!fullGoal) {
                hydratedGoalIdsRef.current.delete(goalId);
                return;
              }
              setGoals((prev) =>
                prev.map((goal) => (goal.id === goalId ? fullGoal : goal))
              );
              setRoadmapOpenGoal((current) =>
                current?.id === goalId ? fullGoal : current
              );
            })
            .catch((err) => {
              hydratedGoalIdsRef.current.delete(goalId);
              console.warn("Failed to hydrate opened monument goal:", err);
            });
        }
      }

      setOpenGoalId((current) => {
        if (isOpen) {
          return goalId;
        }
        if (current === goalId) {
          if (restoreGoalDrawerId === goalId) {
            setRestoreGoalDrawerId(null);
          }
          return null;
        }
        return current;
      });
    },
    [fetchGoalForDisplay, goals, restoreGoalDrawerId]
  );

  const handleGoalToggleActive = useCallback(
    async (goal: Goal) => {
      const supabase = getSupabaseBrowser();
      if (!supabase) return;

      const currentStatus = normalizeGoalStatus(goal.status, goal.active);
      if (currentStatus === "COMPLETED") return;

      const nextStatus = currentStatus === "PAUSED" ? "ACTIVE" : "PAUSED";
      const nextActive = nextStatus === "ACTIVE";

      try {
        let resolvedUserId = userId;
        if (!resolvedUserId) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          resolvedUserId = user?.id ?? null;
        }

        let query = supabase
          .from("goals")
          .update({ status: nextStatus, active: nextActive })
          .eq("id", goal.id);

        if (resolvedUserId) {
          query = query.eq("user_id", resolvedUserId);
        }

        const { error } = await query;
        if (error) {
          throw error;
        }

        const applyToggledStatus = (currentGoal: Goal): Goal =>
          currentGoal.id === goal.id
            ? {
                ...currentGoal,
                status: nextStatus,
                active: nextActive,
              }
            : currentGoal;

        setGoals((prev) => prev.map(applyToggledStatus));
        setRoadmapOpenGoal((current) =>
          current?.id === goal.id ? applyToggledStatus(current) : current
        );
      } catch (err) {
        console.error("Failed to toggle monument goal status:", err);
        toast.error("Goal update failed", "Try again in a moment.");
      }
    },
    [toast, userId]
  );

  const getGoalEditOriginRect = useCallback((goalId: string) => {
    if (typeof document === "undefined") return null;
    const element = document.querySelector<HTMLElement>(
      `[data-monument-goal-card-id="${goalId}"]`
    );
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    };
  }, []);

  const handleGoalEdit = useCallback(
    (goal: Goal) => {
      setFabEditTarget({
        entityType: "GOAL",
        entityId: goal.id,
        title: goal.title,
        status: goal.status,
        active: goal.active,
        originRect: getGoalEditOriginRect(goal.id),
      });
      closeGoalDetailAfterFabOpen();
    },
    [closeGoalDetailAfterFabOpen, getGoalEditOriginRect]
  );

  const handleRoadmapGoalEdit = useCallback(
    (goal: Goal) => {
      setFabEditTarget({
        entityType: "GOAL",
        entityId: goal.id,
        title: goal.title,
        status: goal.status,
        active: goal.active,
        originRect: getGoalEditOriginRect(goal.id),
      });
      closeGoalDetailAfterFabOpen();
    },
    [closeGoalDetailAfterFabOpen, getGoalEditOriginRect]
  );

  const handleGoalLongPressEdit = useCallback(
    (goal: Goal, element: HTMLElement | null) => {
      const rect = element?.getBoundingClientRect();
      const styles = element ? window.getComputedStyle(element) : null;

      setFabEditTarget({
        entityType: "GOAL",
        entityId: goal.id,
        title: goal.title,
        status: goal.status,
        active: goal.active,
        originRect: rect
          ? {
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
              borderRadius: styles?.borderRadius,
              backgroundColor: styles?.backgroundColor,
              backgroundImage: styles?.backgroundImage,
              boxShadow: styles?.boxShadow,
            }
          : getGoalEditOriginRect(goal.id),
      });
      closeGoalDetailAfterFabOpen();
    },
    [closeGoalDetailAfterFabOpen, getGoalEditOriginRect]
  );

  const handleMonumentPriorityGoalLongPressEdit =
    useCallback<GlobalPriorityGoalLongPressEditHandler>(
      (goal, element) => {
        const rect = element.getBoundingClientRect();
        const styles = window.getComputedStyle(element);

        setFabEditTarget({
          entityType: "GOAL",
          entityId: goal.id,
          title: goal.name,
          status: goal.status ?? null,
          originRect: {
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            borderRadius: styles.borderRadius,
            backgroundColor: styles.backgroundColor,
            backgroundImage: styles.backgroundImage,
            boxShadow: styles.boxShadow,
          },
        });
        closeGoalDetailAfterFabOpen();
      },
      [closeGoalDetailAfterFabOpen]
    );

  const handleCircleHabitRoadmapEdit = useCallback(
    (habit: RoadmapHabitItem, element: HTMLElement) => {
      setFabEditTarget({
        entityType: "HABIT",
        entityId: habit.id,
        title: habit.name,
        originRect: getCircleRoadmapHabitFabOriginRect(element),
        habitSnapshot: {
          name: habit.name,
          habitType: habit.rawHabitType ?? habit.habitType,
          recurrence: habit.recurrenceMode,
          durationMinutes: habit.durationMinutes,
          energy: habit.energy,
          goalId: habit.goalId,
          skillId: habit.skillId,
          routineId: habit.routineId,
          circleId: habit.circleId ?? null,
          lastCompletedAt: habit.lastCompletedAt,
        },
      });
    },
    []
  );

  const handleCampaignAddGoal = useCallback(
    (campaignId: string) => {
      creationContext?.requestGoalCreation(null, campaignId, {
        preserveDrawer: { type: "campaign", id: campaignId },
      });
    },
    [creationContext]
  );
  const handleMonumentAddGoal = useCallback(() => {
    if (!resolvedMonumentId) return;
    creationContext?.requestGoalCreation(null, null, {
      monumentId: resolvedMonumentId,
    });
  }, [creationContext, resolvedMonumentId]);

  const handleAreaAddGoal = useCallback(() => {
    if (resolvedSourceType !== "area" || !resolvedSourceId) return;
    creationContext?.requestGoalCreation(null, null, {
      areaId: resolvedSourceId,
    });
  }, [creationContext, resolvedSourceId, resolvedSourceType]);

  const handleManualGoalComplete = useCallback(
    async (goal: Goal, sourceRect?: DOMRect | null) => {
      if (manualGoalCompletionPendingRef.current.has(goal.id)) return false;
      const supabase = getSupabaseBrowser();
      if (!supabase) return false;
      manualGoalCompletionPendingRef.current.add(goal.id);
      const completedAt = new Date().toISOString();

      const applyCompletedStatus = (currentGoal: Goal): Goal =>
        currentGoal.id === goal.id
          ? {
              ...currentGoal,
              status: "COMPLETED",
              active: false,
              progress: 100,
            }
          : currentGoal;

      setGoals((prev) => prev.map(applyCompletedStatus));
      setRoadmapOpenGoal((current) =>
        current?.id === goal.id ? applyCompletedStatus(current) : current
      );

      try {
        let query = supabase
          .from("goals")
          .update({ status: "COMPLETED", active: false })
          .eq("id", goal.id);

        if (userId) {
          query = query.eq("user_id", userId);
        }

        const { error } = await query;
        if (error) {
          throw error;
        }
        reportCampaignDrawerXpTiming("goal persistence complete", {
          goalId: goal.id,
          completedAt: performance.now(),
        });

        const didAwardXp = await awardGoalCompletionXp({
          goal,
          completedAt,
          monumentId: resolvedMonumentId,
          sourceRect,
        });
        if (!didAwardXp) {
          const { error: rollbackError } = await supabase
            .from("goals")
            .update({ status: "ACTIVE", active: true })
            .eq("id", goal.id);
          if (rollbackError) {
            console.error("Failed to rollback goal completion after XP failure", rollbackError);
          }
          setGoals((prev) => prev.map((currentGoal) => currentGoal.id === goal.id ? goal : currentGoal));
          setRoadmapOpenGoal((current) => current?.id === goal.id ? goal : current);
          toast.error("Goal completion failed", "XP was not awarded.");
          return false;
        }

        void hapticLevelUp();
        setRoadmapOpenGoal((current) =>
          current?.id === goal.id ? applyCompletedStatus(current) : current
        );
        setMonumentRoadmapsWithItems((current) =>
          markRoadmapGoalCompleted(current, goal.id)
        );
        setMonumentPriorityRoadmapItems((current) =>
          removeGoalFromPriorityRoadmapItems(current, goal.id)
        );
        holdRecentlyCompletedGoal(goal.id);
        setOpenGoalId((current) => (current === goal.id ? null : current));
        return true;
      } catch (err) {
        setGoals((prev) => prev.map((currentGoal) => currentGoal.id === goal.id ? goal : currentGoal));
        setRoadmapOpenGoal((current) => current?.id === goal.id ? goal : current);
        console.error("Failed to manually complete goal:", err);
        toast.error("Goal completion failed", "Try again in a moment.");
        return false;
      } finally {
        manualGoalCompletionPendingRef.current.delete(goal.id);
      }
    },
    [holdRecentlyCompletedGoal, resolvedMonumentId, toast, userId]
  );

  const handleManualGoalUndo = useCallback(
    async (goal: Goal) => {
      if (manualGoalCompletionPendingRef.current.has(goal.id)) return false;
      const supabase = getSupabaseBrowser();
      if (!supabase) return false;
      manualGoalCompletionPendingRef.current.add(goal.id);

      const previousGoal: Goal = {
        ...goal,
        status: "COMPLETED",
        active: false,
        progress: 100,
      };
      const reopenedGoal: Goal = decorate({
        ...goal,
        status: "ACTIVE",
        active: true,
        progress:
          goal.projects.length > 0
            ? Math.round(
                (goal.projects.filter((project) =>
                  Boolean(
                    (project as Project & {
                      completedAt?: string | null;
                      completed_at?: string | null;
                    }).completedAt ??
                      (project as Project & {
                        completedAt?: string | null;
                        completed_at?: string | null;
                      }).completed_at
                  ) || project.status === "Done" || project.stage === "RELEASE"
                ).length /
                  goal.projects.length) *
                  100
              )
            : 0,
      });

      setGoals((prev) =>
        prev.map((currentGoal) => (currentGoal.id === goal.id ? reopenedGoal : currentGoal))
      );
      setRoadmapOpenGoal((current) =>
        current?.id === goal.id ? reopenedGoal : current
      );

      try {
        let query = supabase
          .from("goals")
          .update({ status: "ACTIVE", active: true })
          .eq("id", goal.id);

        if (userId) {
          query = query.eq("user_id", userId);
        }

        const { error } = await query;
        if (error) {
          throw error;
        }

        const didReverseXp = await reverseCampaignDrawerXp(`goal:${goal.id}:goal`);
        if (!didReverseXp) {
          throw new Error("Goal XP reverse failed");
        }

        setMonumentRoadmapsWithItems((current) => current);
        return true;
      } catch (err) {
        console.error("Failed to undo campaign drawer goal completion:", err);
        setGoals((prev) =>
          prev.map((currentGoal) =>
            currentGoal.id === goal.id ? previousGoal : currentGoal
          )
        );
        setRoadmapOpenGoal((current) =>
          current?.id === goal.id ? previousGoal : current
        );
        try {
          const { error: restoreError } = await supabase
            .from("goals")
            .update({ status: "COMPLETED", active: false })
            .eq("id", goal.id);
          if (restoreError) {
            console.error("Failed to restore completed goal after undo failure", restoreError);
          }
        } catch (restoreError) {
          console.error("Failed to restore completed goal after undo failure", restoreError);
        }
        toast.error("Goal undo failed", "Try again in a moment.");
        return false;
      } finally {
        manualGoalCompletionPendingRef.current.delete(goal.id);
      }
    },
    [decorate, toast, userId]
  );

  const handleRoadmapGoalOpen = useCallback(
    (goalId: string) => {
      const existingGoal = goals.find((goal) => goal.id === goalId);
      if (existingGoal) {
        if (existingGoal.projects.length > 0) {
          setRoadmapOpenGoal(existingGoal);
          setOpenGoalId(existingGoal.id);
          return;
        }

        void fetchGoalForDisplay(goalId, existingGoal).then((fullGoal) => {
          if (!fullGoal) {
            console.warn(
              "Falling back to existing roadmap goal because display hydration failed:",
              goalId
            );
            setRoadmapOpenGoal(existingGoal);
            setOpenGoalId(existingGoal.id);
            return;
          }
          setRoadmapOpenGoal(fullGoal);
          setOpenGoalId(fullGoal.id);
        });
        return;
      }

      for (const roadmap of monumentRoadmapsWithItems) {
        const standaloneRoadmapGoal = roadmap.items.find(
          (item) => item.item_type === "GOAL" && item.goal?.id === goalId
        )?.goal;

        if (standaloneRoadmapGoal) {
          const fallbackGoal = decorate({
            id: standaloneRoadmapGoal.id,
            title: standaloneRoadmapGoal.name,
            emoji: standaloneRoadmapGoal.emoji ?? undefined,
            priority: "Low",
            energy: "No",
            progress: 0,
            status: "ACTIVE",
            active: true,
            createdAt: "",
            updatedAt: "",
            projects: [],
            monumentId: roadmap.monument_id ?? resolvedMonumentId,
            circleId: roadmap.circle_id ?? null,
            areaId: roadmap.area_id ?? (resolvedSourceType === "area" ? resolvedSourceId : null),
            monumentEmoji:
              standaloneRoadmapGoal.monumentEmoji ?? monumentEmoji ?? null,
            roadmapId: standaloneRoadmapGoal.roadmap_id ?? roadmap.id,
            priorityCode: "NO",
            energyCode: "NO",
            weightBoost: 0,
            skills: [],
          });

          void fetchGoalForDisplay(goalId, fallbackGoal).then((fullGoal) => {
            if (!fullGoal) {
              console.warn(
                "Falling back to lightweight roadmap goal because display hydration failed:",
                goalId
              );
              setRoadmapOpenGoal(fallbackGoal);
              setOpenGoalId(fallbackGoal.id);
              return;
            }
            setRoadmapOpenGoal(fullGoal);
            setOpenGoalId(fullGoal.id);
          });
          return;
        }

        const campaignGoal = roadmap.items
          .flatMap((item) => item.campaign?.goals ?? [])
          .find((goal) => goal.id === goalId);

        if (campaignGoal) {
          const fallbackGoal = decorate({
            id: campaignGoal.id,
            title: campaignGoal.name,
            emoji: campaignGoal.emoji ?? undefined,
            priority: "Low",
            energy: "No",
            progress: 0,
            status: "ACTIVE",
            active: true,
            createdAt: "",
            updatedAt: "",
            projects: [],
            monumentId: roadmap.monument_id ?? resolvedMonumentId,
            circleId: roadmap.circle_id ?? null,
            areaId: roadmap.area_id ?? (resolvedSourceType === "area" ? resolvedSourceId : null),
            monumentEmoji: campaignGoal.monumentEmoji ?? monumentEmoji ?? null,
            roadmapId: roadmap.id,
            priorityCode: "NO",
            energyCode: "NO",
            weightBoost: 0,
            skills: [],
          });

          void fetchGoalForDisplay(goalId, fallbackGoal).then((fullGoal) => {
            if (!fullGoal) {
              console.warn(
                "Falling back to lightweight campaign goal because display hydration failed:",
                goalId
              );
              setRoadmapOpenGoal(fallbackGoal);
              setOpenGoalId(fallbackGoal.id);
              return;
            }
            setRoadmapOpenGoal(fullGoal);
            setOpenGoalId(fullGoal.id);
          });
          return;
        }
      }

      console.warn(
        "Unable to open roadmap goal drawer because the goal was not found in local roadmap data:",
        goalId
      );
    },
    [
      decorate,
      fetchGoalForDisplay,
      goals,
      monumentEmoji,
      monumentRoadmapsWithItems,
      resolvedMonumentId,
      resolvedSourceId,
      resolvedSourceType,
    ]
  );

  const handleMonumentPriorityDragEnd = useCallback(
    async (
      event: DragEndEvent,
      previewItems?: GlobalPriorityRoadmapItem[] | null
    ) => {
      const { active, over } = event;
      if (!over) return;

      const activeData = active.data.current as
        | { item?: GlobalPriorityRoadmapItem }
        | undefined;
      const draggedItem = activeData?.item;
      if (!draggedItem) return;

      const previousItems = monumentPriorityRoadmapItems;
      const previewItemsChanged = previewItems
        ? !globalPriorityOrdersMatch(previousItems, previewItems)
        : false;
      const overData = over.data.current as
        | { bucket?: PriorityBucketId; item?: GlobalPriorityRoadmapItem }
        | undefined;
      const overBucket =
        overData?.bucket ??
        overData?.item?.priority ??
        parseGlobalPriorityBucketId(String(over.id));
      let nextItems = overBucket
        ? moveGlobalPriorityItem(
            previousItems,
            draggedItem,
            overBucket,
            overData?.item
          )
        : null;

      if (
        (!nextItems || globalPriorityOrdersMatch(previousItems, nextItems)) &&
        previewItemsChanged &&
        previewItems
      ) {
        nextItems = previewItems;
      }
      if (!nextItems || globalPriorityOrdersMatch(previousItems, nextItems)) return;

      const payload = buildGlobalPriorityOrderPayload(nextItems);

      setMonumentPriorityRoadmapError(null);
      setMonumentPriorityRoadmapItems(clearGlobalPriorityRanks(nextItems));

      const supabase =
        getSupabaseBrowser() as MonumentPrioritySupabaseClient | null;
      if (!supabase) {
        setMonumentPriorityRoadmapItems(previousItems);
        setMonumentPriorityRoadmapError("Unable to save priority order.");
        return;
      }

      setIsSavingMonumentPriorityOrder(true);
      try {
        const { error: saveError } = await supabase.rpc(
          "save_global_priority_order",
          { p_items: payload }
        );

        if (saveError) {
          throw saveError;
        }

        await refreshTrueRoadmaps();
      } catch (caught) {
        console.error("Failed to save Monument priority item order", caught);
        setMonumentPriorityRoadmapItems(previousItems);
        setMonumentPriorityRoadmapError("Could not save priority order.");
      } finally {
        setIsSavingMonumentPriorityOrder(false);
      }
    },
    [monumentPriorityRoadmapItems, refreshTrueRoadmaps]
  );

  const handleMonumentCampaignGoalDragEnd = useCallback(
    async (campaign: GlobalPriorityRoadmapItem, event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id || campaign.type !== "campaign") return;

      const activeData = active.data.current as
        | { campaignId?: string; goal?: RoadmapPriorityGoal }
        | undefined;
      const draggedGoal = activeData?.goal;
      if (!draggedGoal || activeData?.campaignId !== campaign.id) return;

      const overData = over.data.current as
        | {
            campaignId?: string;
            bucket?: PriorityBucketId;
            goal?: RoadmapPriorityGoal;
          }
        | undefined;
      if (overData?.campaignId && overData.campaignId !== campaign.id) return;

      const targetPriority =
        overData?.bucket ??
        overData?.goal?.priority ??
        parseCampaignGoalBucketId(String(over.id), campaign.id);
      if (!targetPriority) return;

      const previousItems = monumentPriorityRoadmapItems;
      const currentCampaign =
        previousItems.find(
          (item) => item.type === "campaign" && item.id === campaign.id
        ) ?? campaign;
      const previousGoals = currentCampaign.goals ?? [];
      const visibleGoals = campaign.goals ?? previousGoals;
      if (!visibleGoals.some((goal) => goal.id === draggedGoal.id)) return;

      const nextVisibleGoals = moveCampaignGoal(
        visibleGoals,
        draggedGoal,
        targetPriority,
        overData?.goal
      );
      const nextGoals = mergeVisibleCampaignGoalOrder(
        previousGoals,
        visibleGoals,
        nextVisibleGoals
      );

      if (campaignGoalOrdersMatch(previousGoals, nextGoals)) return;

      const updates = buildCampaignGoalPriorityUpdates(previousGoals, nextGoals);
      if (updates.length === 0) return;

      setMonumentPriorityRoadmapError(null);
      setMonumentPriorityRoadmapItems(
        clearGlobalPriorityRanks(
          applyCampaignGoalOrder(previousItems, currentCampaign.id, nextGoals)
        )
      );

      const supabase =
        getSupabaseBrowser() as MonumentPrioritySupabaseClient | null;
      if (!supabase) {
        setMonumentPriorityRoadmapItems(previousItems);
        setMonumentPriorityRoadmapError("Unable to save Campaign Goal order.");
        return;
      }

      setIsSavingMonumentPriorityOrder(true);
      try {
        await saveMonumentCampaignGoalPriorityOrder(supabase, updates);
        await refreshTrueRoadmaps();
      } catch (caught) {
        console.error("Failed to save Monument Campaign Goal order", caught);
        setMonumentPriorityRoadmapItems(previousItems);
        setMonumentPriorityRoadmapError("Could not save Campaign Goal order.");
      } finally {
        setIsSavingMonumentPriorityOrder(false);
      }
    },
    [monumentPriorityRoadmapItems, refreshTrueRoadmaps]
  );

  const handleProjectEditOpen = useCallback(
    (
      target: FabEditTarget,
      _projectId: string,
      _goalId: string,
      origin: ProjectCardMorphOrigin | null
    ) => {
      setFabEditTarget({
        ...target,
        originRect:
          target.originRect ??
          (origin
            ? {
                top: origin.y,
                left: origin.x,
                width: origin.width,
                height: origin.height,
              }
            : null),
      });
    },
    []
  );

  const handleTaskEditOpen = useCallback(
    (
      task: Task,
      _project: Project,
      origin: ProjectCardMorphOrigin | null
    ) => {
      setFabEditTarget({
        entityType: "TASK",
        entityId: task.id,
        title: task.name,
        stage: task.stage,
        completedAt: task.completedAt ?? null,
        originRect: origin
          ? {
              top: origin.y,
              left: origin.x,
              width: origin.width,
              height: origin.height,
              borderRadius: origin.borderRadius,
              backgroundColor: origin.backgroundColor,
              boxShadow: origin.boxShadow,
            }
          : null,
      });
    },
    []
  );

  const handleTaskToggleCompletion = useCallback(
    async (
      goalId: string,
      projectId: string,
      taskId: string,
      currentCompletedAt: string | null,
      sourceRect?: DOMRect | null
    ) => {
      const supabase = getSupabaseBrowser();
      if (!supabase) return;

      const nextCompletedAt = currentCompletedAt
        ? null
        : new Date().toISOString();
      const task = goals
        .find((goal) => goal.id === goalId)
        ?.projects.find((project) => project.id === projectId)
        ?.tasks.find((candidate) => candidate.id === taskId);
      const updateGoal = (completedAt: string | null) => (goal: Goal) => {
        const updatedGoal = updateGoalTaskCompletion(
          goal,
          goalId,
          projectId,
          taskId,
          completedAt
        );
        return updatedGoal === goal ? goal : decorate(updatedGoal);
      };
      const applyTaskCompletion = updateGoal(nextCompletedAt);
      const revertTaskCompletion = updateGoal(currentCompletedAt);

      setGoals((prev) => prev.map(applyTaskCompletion));
      setRoadmapOpenGoal((current) =>
        current?.id === goalId ? applyTaskCompletion(current) : current
      );

      try {
        const { error } = await supabase
          .from("tasks")
          .update({ completed_at: nextCompletedAt })
          .eq("id", taskId);

        if (error) {
          throw error;
        }
        if (sourceRect) {
          reportCampaignDrawerXpTiming("task persistence complete", {
            taskId,
            completedAt: performance.now(),
          });
        }

        if (sourceRect && task) {
          if (nextCompletedAt) {
            const didAwardXp = await awardCampaignDrawerTaskCompletionXp({
              task,
              completedAt: nextCompletedAt,
              sourceRect,
            });
            if (!didAwardXp) {
              const { error: rollbackError } = await supabase
                .from("tasks")
                .update({ completed_at: currentCompletedAt })
                .eq("id", taskId);
              if (rollbackError) {
                console.error("Failed to rollback campaign drawer task completion", rollbackError);
              }
              throw new Error("Campaign drawer task XP award failed");
            }
          } else {
            const didReverseXp = await reverseCampaignDrawerXp(
              `task:${taskId}:complete`
            );
            if (!didReverseXp) {
              const { error: rollbackError } = await supabase
                .from("tasks")
                .update({ completed_at: currentCompletedAt })
                .eq("id", taskId);
              if (rollbackError) {
                console.error("Failed to rollback campaign drawer task undo", rollbackError);
              }
              throw new Error("Campaign drawer task XP reverse failed");
            }
          }
        }

        void refreshGoalStatus(goalId);
        return true;
      } catch (err) {
        console.error("Failed to toggle monument task completion", err);
        setGoals((prev) => prev.map(revertTaskCompletion));
        setRoadmapOpenGoal((current) =>
          current?.id === goalId ? revertTaskCompletion(current) : current
        );
        return false;
      }
    },
    [decorate, goals, refreshGoalStatus]
  );

  useEffect(() => {
    if (!openGoalId) {
      setRoadmapOpenGoal(null);
      return;
    }
    if (openGoalId === restoreGoalDrawerId) {
      return;
    }
    if (
      !goals.some((goal) => goal.id === openGoalId) &&
      roadmapOpenGoal?.id !== openGoalId
    ) {
      setOpenGoalId(null);
      setRoadmapOpenGoal(null);
    }
  }, [goals, openGoalId, restoreGoalDrawerId, roadmapOpenGoal]);

  useEffect(() => {
    if (
      resolvedSourceType !== "area" ||
      !onFeaturedGoalChange ||
      goalsGridLoading ||
      !featuredGoalId
    ) {
      return;
    }

    if (areaFeaturedGoals.some((goal) => goal.id === featuredGoalId)) {
      return;
    }

    onFeaturedGoalChange(null);
  }, [
    areaFeaturedGoals,
    featuredGoalId,
    goalsGridLoading,
    onFeaturedGoalChange,
    resolvedSourceType,
  ]);

  const buildAreaFeaturedGoalControls = useCallback(
    (goal: Goal): AreaFeaturedGoalControls => ({
      onProjectLongPress: (project, origin) => {
        const projectWithCompletion = project as Project & {
          completed_at?: string | null;
        };

        handleProjectEditOpen(
          {
            entityType: "PROJECT",
            entityId: project.id,
            title: project.name,
            status: project.status,
            stage: project.stage ?? null,
            progress: project.progress,
            completedAt:
              project.completedAt ?? projectWithCompletion.completed_at ?? null,
            originRect: origin
              ? {
                  top: origin.y,
                  left: origin.x,
                  width: origin.width,
                  height: origin.height,
                }
              : null,
          },
          project.id,
          goal.id,
          origin
        );
      },
      onProjectUpdated: (projectId, updates) =>
        handleProjectUpdated(goal.id, projectId, updates),
      onAddProject: (originRect) => {
        creationContext?.requestProjectCreation(goal.id, originRect ?? null);
      },
      onTaskEditOpen: handleTaskEditOpen,
      onTaskToggleCompletion: handleTaskToggleCompletion,
    }),
    [
      creationContext,
      handleProjectEditOpen,
      handleProjectUpdated,
      handleTaskEditOpen,
      handleTaskToggleCompletion,
    ]
  );

  const handleAreaFeaturedGoalSelect = useCallback(
    (goal: Goal) => {
      if (resolvedSourceType !== "area") return;

      if (featuredGoalId === goal.id) {
        onFeaturedGoalChange?.(null);
        onFeaturedGoalResolved?.(null);
        return;
      }

      onFeaturedGoalChange?.(goal.id);
      onFeaturedGoalResolved?.(goal, buildAreaFeaturedGoalControls(goal));
    },
    [
      buildAreaFeaturedGoalControls,
      featuredGoalId,
      onFeaturedGoalChange,
      onFeaturedGoalResolved,
      resolvedSourceType,
    ]
  );

  useEffect(() => {
    if (
      resolvedSourceType !== "area" ||
      !onFeaturedGoalResolved ||
      goalsGridLoading
    ) {
      return;
    }

    const resolvedGoal = featuredGoalId
      ? areaFeaturedGoals.find((goal) => goal.id === featuredGoalId) ?? null
      : null;

    if (!resolvedGoal) {
      onFeaturedGoalResolved(null);
      return;
    }

    onFeaturedGoalResolved(
      resolvedGoal,
      buildAreaFeaturedGoalControls(resolvedGoal)
    );
  }, [
    areaFeaturedGoals,
    buildAreaFeaturedGoalControls,
    featuredGoalId,
    goalsGridLoading,
    onFeaturedGoalResolved,
    resolvedSourceType,
  ]);

  useEffect(() => {
    if (
      goalsGridLoading ||
      (!restoreGoalDrawerId &&
        !restoreCampaignDrawerId &&
        !restoreCampaignGoalId)
    ) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setRestoreGoalDrawerId(null);
      setRestoreCampaignDrawerId(null);
      setRestoreCampaignGoalId(null);
    }, 0);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [
    goalsGridLoading,
    restoreGoalDrawerId,
    restoreCampaignDrawerId,
    restoreCampaignGoalId,
  ]);

  const content = useMemo(() => {
    const renderGoalsRoadmapViewport = (
      goalsContent: ReactNode,
      roadmapContent: ReactNode
    ) => (
      <div
        ref={goalsRoadmapViewportRef}
        className="relative w-full overflow-hidden transition-[height] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={
          goalsRoadmapViewHeight
            ? { height: goalsRoadmapViewHeight }
            : undefined
        }
      >
        <div className="absolute inset-0">
          <div
            className="flex w-[200%] transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform:
                goalsRoadmapViewportWidth > 0
                  ? `translate3d(${goalsRoadmapTrackTransform}px, 0, 0)`
                  : `translate3d(${-goalsRoadmapViewIndex * 50}%, 0, 0)`,
            }}
          >
            <div className="w-1/2 shrink-0 overflow-hidden">
              <div
                ref={goalsViewPanelRef}
                className={cn(
                  isGoalLibraryListView
                    ? "px-0 py-0"
                    : "px-1 py-1 sm:px-1.5 sm:py-1.5"
                )}
              >
                {goalsContent}
              </div>
            </div>
            <div className="w-1/2 shrink-0 overflow-hidden">
              <div
                ref={roadmapViewPanelRef}
                className="px-1 pt-1 pb-0 sm:px-1.5 sm:pt-1.5 sm:pb-0"
              >
                {roadmapContent}
              </div>
            </div>
          </div>
        </div>
      </div>
    );

    if (activeViewLoading) {
      const loadingGoalsContent = (
        <section
          className={cn(
            GOAL_REVEAL_CLASS,
            isGoalLibraryListView
              ? "space-y-2 pb-[calc(7.75rem+env(safe-area-inset-bottom,0px))] sm:pb-0"
              : "space-y-3"
          )}
        >
          <div className={cn(
            "flex items-center gap-3",
            isGoalLibraryListView ? "h-8 justify-between" : "justify-between"
          )}>
            
            <div className="flex items-center gap-2">
              {(
              resolvedSourceType === "area" ||
              resolvedSourceType === "monument"
            ) ? (
                renderGoalCardDensityToggle()
              ) : (
                <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-white/38">
                  {activeGoalPanel === "completed" ? "COMPLETED" : "ACTIVE"}
                </p>
              )}
              {(
              resolvedSourceType === "area" ||
              resolvedSourceType === "monument"
            ) ? (
                <button
                  type="button"
                  aria-label="Add goal"
                  onClick={
                    resolvedSourceType === "area"
                      ? handleAreaAddGoal
                      : handleMonumentAddGoal
                  }
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center text-white/55 transition hover:text-white focus-visible:outline-none active:scale-95"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
                </button>
              ) : (
                renderGoalCardDensityToggle()
              )}
            </div>
          </div>
          <div
            className={cn(
              "relative w-full overflow-hidden touch-pan-y",
              goalPanelTransitionEnabled
                ? "transition-[height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                : "transition-none"
            )}
            style={goalPanelHeight ? { height: goalPanelHeight } : undefined}
            onPointerDown={handleGoalPanelPointerDown}
            onPointerMove={handleGoalPanelPointerMove}
            onPointerUp={handleGoalPanelPointerEnd}
            onWheel={handleGoalPanelWheel}
            onPointerCancel={handleGoalPanelPointerCancel}
          >
            <div
              ref={loadingGoalPanelRef}
              className={goalPanelContentClass}
            >
              <div
                className={`${goalGridClass} ${GOAL_GRID_MIN_HEIGHT_CLASS}`}
              >
                {Array.from({ length: isGoalLibraryListView ? 5 : 8 }).map((_, i) =>
                  isGoalLibraryListView ? (
                    <div
                      key={i}
                      className="flex min-h-[48px] w-full items-center gap-1.5 rounded-[8px] border border-white/[0.055] bg-[#090A0D]/95 px-2 py-0.5 sm:min-h-[50px]"
                    >
                      <Skeleton className="h-[30px] w-[30px] shrink-0 rounded-full bg-white/[0.07]" />

                      <Skeleton className="h-[18px] w-[18px] shrink-0 rounded-[5px] bg-white/[0.05]" />

                      <div className="min-w-0 flex-1 space-y-1">
                        <Skeleton className="h-[13px] w-[58%] max-w-[15rem] rounded bg-white/[0.07]" />
                        <Skeleton className="h-[9px] w-16 rounded bg-white/[0.045]" />
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <Skeleton className="h-3 w-8 rounded bg-white/[0.06]" />
                        <Skeleton className="h-3.5 w-3.5 rounded bg-white/[0.045]" />
                      </div>
                    </div>
                  ) : (
                    <Skeleton
                      key={i}
                      className={`bg-white/[0.06] ${
                        isSmallGoalCardDensity
                          ? "h-full min-h-[70px] rounded-xl"
                          : "h-full min-h-[100px] rounded-2xl"
                      }`}
                    />
                  )
                )}
              </div>
            </div>
          </div>
        </section>
      );
      const loadingRoadmapContent =
        resolvedSourceType === "monument" ? (
          <div
            className={`${GOAL_REVEAL_CLASS} ${GOAL_GRID_MIN_HEIGHT_CLASS} space-y-3.5 sm:space-y-4`}
          >
            <MonumentPriorityRoadmapSkeleton />
          </div>
        ) : (
          <div className={`${GOAL_GRID_CLASS} ${GOAL_GRID_MIN_HEIGHT_CLASS}`}>
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton
                key={i}
                className="h-full min-h-[100px] rounded-2xl bg-white/[0.06]"
              />
            ))}
          </div>
        );

      return renderGoalsRoadmapViewport(
        loadingGoalsContent,
        loadingRoadmapContent
      );
    }

    const filterGoalBySection = (goal: Goal, section: GoalPanel) => {
      const isRecentlyCompleted = recentlyCompletedGoalIds.has(goal.id);
      if (isRecentlyCompleted) {
        return section === "active";
      }

      return section === "completed"
        ? isGoalCompletedForSection(goal)
        : !isGoalCompletedForSection(goal);
    };
    const filterRoadmapGoalBySection = (
      goal: {
        id?: string | null;
        status?: string | null;
        allProjectsCompleted?: boolean;
      },
      section: GoalPanel
    ) => {
      const isRecentlyCompleted = goal.id
        ? recentlyCompletedGoalIds.has(goal.id)
        : false;
      if (isRecentlyCompleted) {
        return section === "active";
      }

      const isCompleted = normalizeGoalStatus(goal.status) === "COMPLETED";
      return section === "completed" ? isCompleted : !isCompleted;
    };
    const isCampaignGroupVisibleInSection = (
      linkedGoals: RoadmapCampaignGoal[],
      section: GoalPanel
    ) => {
      if (linkedGoals.length === 0) {
        return false;
      }

      // Campaigns do not currently have their own completion state.
      // Keep the campaign on the active side even when every child Goal is complete.
      return section === "active";
    };
    const sortCampaignGoalsByPosition = (
      linkedGoals: RoadmapCampaignGoal[]
    ) =>
      linkedGoals
        .map((goal, index) => ({ goal, index }))
        .sort((a, b) => {
          const positionDiff = a.goal.position - b.goal.position;
          return positionDiff === 0 ? a.index - b.index : positionDiff;
        })
        .map(({ goal }) => goal);
    const roadmapGoalOrderById = new Map<string, number>();
    let roadmapGoalSequence = 0;

    monumentRoadmapsWithItems.forEach((roadmap) => {
      [...roadmap.items]
        .sort((a, b) => a.position - b.position)
        .forEach((item) => {
          if (item.item_type === "GOAL" && item.goal) {
            if (
              isRoadmapGoalLinkedToCurrentSource(item.goal) &&
              !roadmapGoalOrderById.has(item.goal.id)
            ) {
              roadmapGoalOrderById.set(item.goal.id, roadmapGoalSequence++);
            }
            return;
          }

          if (item.item_type !== "CAMPAIGN" || !item.campaign) {
            return;
          }

          [...item.campaign.goals]
            .filter(isRoadmapGoalLinkedToCurrentSource)
            .sort((a, b) => a.position - b.position)
            .forEach((goal) => {
              if (!roadmapGoalOrderById.has(goal.id)) {
                roadmapGoalOrderById.set(goal.id, roadmapGoalSequence++);
              }
            });
        });
    });

    const goalsForCurrentSource = goals
      .filter(isGoalLinkedToCurrentSource)
      .map((goal, index) => ({ goal, index }))
      .sort((a, b) => {
        const aRoadmapOrder = roadmapGoalOrderById.get(a.goal.id);
        const bRoadmapOrder = roadmapGoalOrderById.get(b.goal.id);

        if (aRoadmapOrder !== undefined && bRoadmapOrder !== undefined) {
          return aRoadmapOrder - bRoadmapOrder;
        }
        if (aRoadmapOrder !== undefined) return -1;
        if (bRoadmapOrder !== undefined) return 1;

        const aLegacyRank =
          a.goal.priorityRank ?? Number.POSITIVE_INFINITY;
        const bLegacyRank =
          b.goal.priorityRank ?? Number.POSITIVE_INFINITY;

        if (aLegacyRank !== bLegacyRank) {
          return aLegacyRank - bLegacyRank;
        }

        const aCreatedAt = Date.parse(a.goal.createdAt);
        const bCreatedAt = Date.parse(b.goal.createdAt);

        if (
          Number.isFinite(aCreatedAt) &&
          Number.isFinite(bCreatedAt) &&
          aCreatedAt !== bCreatedAt
        ) {
          return aCreatedAt - bCreatedAt;
        }

        const titleOrder = a.goal.title.localeCompare(b.goal.title);
        if (titleOrder !== 0) return titleOrder;

        return a.index - b.index;
      })
      .map(({ goal }) => goal);
    const campaignGoalIds = new Set<string>(
      monumentRoadmapsWithItems.flatMap((roadmap) =>
        roadmap.items.flatMap((item) =>
          item.campaign?.goals
            .filter(isRoadmapGoalLinkedToCurrentSource)
            .map((goal) => goal.id) ?? []
        )
      )
    );
    const goalsById = new Map(
      goalsForCurrentSource.map((goal) => [goal.id, goal])
    );
    const trueRoadmapIds = new Set(
      monumentRoadmapsWithItems.map((roadmap) => roadmap.id)
    );
    const trueRoadmapTitlesById = new Map(
      monumentRoadmapsWithItems.map((roadmap) => [
        roadmap.id,
        roadmap.title.trim().toLowerCase(),
      ])
    );
    const trueRoadmapCampaignItemIds = new Set(
      monumentRoadmapsWithItems.flatMap((roadmap) =>
        roadmap.items
          .map((item) => item.campaign?.id)
          .filter((campaignId): campaignId is string => Boolean(campaignId))
      )
    );
    const isGeneratedCircleRoadmapCard = (
      campaignCard: GoalCampaignCardData
    ) => {
      if (resolvedSourceType !== "circle") return false;
      if (campaignCard.id.startsWith("circle-campaign-")) return true;
      if (trueRoadmapIds.has(campaignCard.id)) return true;

      const linkedRoadmapTitle = campaignCard.roadmap_id
        ? trueRoadmapTitlesById.get(campaignCard.roadmap_id)
        : null;
      const campaignTitle = campaignCard.name.trim().toLowerCase();
      return Boolean(
        linkedRoadmapTitle &&
          campaignTitle === linkedRoadmapTitle &&
          !trueRoadmapCampaignItemIds.has(campaignCard.id)
      );
    };
    const eligibleCircleCampaignCards =
      resolvedSourceType === "circle"
        ? goalCampaignCards.filter(
            (campaignCard) => !isGeneratedCircleRoadmapCard(campaignCard)
          )
        : [];
    const buildCampaignFromCard = (
      campaignCard: GoalCampaignCardData
    ): RoadmapCampaign => ({
      id: campaignCard.id,
      name: campaignCard.name,
      description: campaignCard.description ?? null,
      emoji: campaignCard.emoji ?? null,
      scheduling_state: campaignCard.scheduling_state,
      position: campaignCard.position ?? null,
      roadmap_id: campaignCard.roadmap_id ?? null,
      primary_monument_id: campaignCard.primary_monument_id ?? null,
      primary_circle_id: campaignCard.primary_circle_id ?? null,
      goals: campaignCard.goals
        .map((campaignGoal): RoadmapCampaignGoal | null => {
          const goal = goalsById.get(campaignGoal.id);
          if (!goal) {
            return null;
          }

          return {
            id: goal.id,
            name: goal.title,
            emoji: goal.emoji ?? null,
            monument_id: goal.monumentId ?? null,
            circle_id: goal.circleId ?? null,
            monumentEmoji: goal.monumentEmoji ?? null,
            position: campaignGoal.position,
            status: goal.status ?? null,
            allProjectsCompleted: isGoalCompletedForSection(goal),
            global_rank: goal.globalRank ?? null,
            priority_rank: goal.priorityRank ?? null,
          };
        })
        .filter((goal): goal is RoadmapCampaignGoal => Boolean(goal)),
    });
    const buildCampaignDisplayGoal = (
      campaignGoal: RoadmapCampaignGoal,
      campaign: RoadmapCampaign
    ): Goal => {
      const fullGoal = goalsById.get(campaignGoal.id);
      if (fullGoal) {
        return {
          ...fullGoal,
          priorityRank: campaignGoal.position,
        };
      }

      return decorate({
        id: campaignGoal.id,
        title: campaignGoal.name,
        emoji: campaignGoal.emoji ?? undefined,
        priority: "Low",
        energy: "No",
        progress: campaignGoal.allProjectsCompleted ? 100 : 0,
        status: normalizeGoalStatus(campaignGoal.status),
        active: normalizeGoalStatus(campaignGoal.status) === "ACTIVE",
        createdAt: "",
        updatedAt: "",
        projects: [],
        monumentId: campaign.primary_monument_id ?? resolvedMonumentId,
        circleId:
          campaign.primary_circle_id ??
          (resolvedSourceType === "circle" ? resolvedSourceId : null),
        areaId:
          campaign.primary_area_id ??
          (resolvedSourceType === "area" ? resolvedSourceId : null),
        monumentEmoji: campaignGoal.monumentEmoji ?? monumentEmoji ?? null,
        roadmapId: campaign.roadmap_id ?? null,
        priorityCode: "NO",
        energyCode: "NO",
        weightBoost: 0,
        skills: [],
        globalRank: campaignGoal.global_rank ?? null,
        priorityRank: campaignGoal.position,
      });
    };
    const getCircleCampaignGroupsForGoalGrid = (section: GoalPanel): {
      roadmap: Roadmap;
      goals: Goal[];
      goalCount: number;
      sortPosition: number;
    }[] =>
      eligibleCircleCampaignCards
        .map((campaignCard, campaignIndex) => {
          const campaign = buildCampaignFromCard(campaignCard);
          const linkedGoals = sortCampaignGoalsByPosition(
            campaign.goals.filter(isRoadmapGoalLinkedToCurrentSource)
          );
          if (!isCampaignGroupVisibleInSection(linkedGoals, section)) {
            return null;
          }

          const displayGoals = linkedGoals.map((goal) =>
            buildCampaignDisplayGoal(goal, campaign)
          );
          const campaignRoadmap: Roadmap = {
            id: campaign.id,
            title: campaign.name,
            emoji: campaign.emoji ?? null,
            monument_id: campaign.primary_monument_id ?? null,
            circle_id: campaign.primary_circle_id ?? null,
            goals: linkedGoals.map((goal) => ({
              id: goal.id,
              name: goal.name,
              emoji: goal.emoji ?? null,
              monument_id: goal.monument_id ?? null,
              circle_id: goal.circle_id ?? null,
              monumentEmoji: goal.monumentEmoji ?? null,
              roadmap_id: campaign.roadmap_id ?? null,
              status: goal.status ?? null,
              allProjectsCompleted: goal.allProjectsCompleted,
              global_rank: goal.global_rank ?? null,
              priority_rank: goal.position ?? null,
            })),
          };

          return {
            sortPosition: campaign.position ?? campaignIndex + 100000,
            roadmap: campaignRoadmap,
            goals: displayGoals,
            goalCount: displayGoals.length,
          };
        })
        .filter(
          (
            item
          ): item is {
            roadmap: Roadmap;
            goals: Goal[];
            goalCount: number;
            sortPosition: number;
          } => Boolean(item)
        )
        .sort((a, b) => a.sortPosition - b.sortPosition);
    const getCampaignGroupsForGoalGrid = (section: GoalPanel): {
      roadmap: Roadmap;
      goals: Goal[];
      goalCount: number;
      sortPosition: number;
    }[] =>
      monumentRoadmapsWithItems
        .flatMap((roadmap, roadmapIndex) =>
          roadmap.items
            .filter((item) => item.item_type === "CAMPAIGN" && item.campaign)
            .map((item) => {
              const campaign = item.campaign;
              if (!campaign) {
                return null;
              }

              const linkedGoals = sortCampaignGoalsByPosition(
                campaign.goals.filter(isRoadmapGoalLinkedToCurrentSource)
              );
              if (!isCampaignGroupVisibleInSection(linkedGoals, section)) {
                return null;
              }

              const displayGoals = linkedGoals.map((goal) =>
                buildCampaignDisplayGoal(goal, campaign)
              );
              const campaignRoadmap: Roadmap = {
                id: campaign.id,
                title: campaign.name,
                emoji: campaign.emoji ?? null,
                monument_id:
                  campaign.primary_monument_id ?? roadmap.monument_id ?? null,
                circle_id:
                  campaign.primary_circle_id ?? roadmap.circle_id ?? null,
                goals: linkedGoals.map((goal) => ({
                  id: goal.id,
                  name: goal.name,
                  emoji: goal.emoji ?? null,
                  monument_id: goal.monument_id ?? null,
                  circle_id: goal.circle_id ?? null,
                  monumentEmoji: goal.monumentEmoji ?? null,
                  roadmap_id: campaign.roadmap_id ?? roadmap.id,
                  status: goal.status ?? null,
                  allProjectsCompleted: goal.allProjectsCompleted,
                  global_rank: goal.global_rank ?? null,
                  priority_rank: goal.position ?? null,
                })),
              };

              return {
                sortPosition: roadmapIndex * 10000 + item.position,
                roadmap: campaignRoadmap,
                goals: displayGoals,
                goalCount: displayGoals.length,
              };
            })
            .filter(
              (
                item
              ): item is {
                roadmap: Roadmap;
                goals: Goal[];
                goalCount: number;
                sortPosition: number;
              } => Boolean(item)
            )
        )
        .sort((a, b) => a.sortPosition - b.sortPosition);
    const circleCampaignGoalIds = new Set<string>(
      eligibleCircleCampaignCards.flatMap((campaignCard) =>
        campaignCard.goals
          .map((goal) => goal.id)
          .filter((goalId) => goalsById.has(goalId))
      )
    );
    const standaloneGoals =
      resolvedSourceType === "circle"
        ? goalsForCurrentSource.filter(
            (goal) => !circleCampaignGoalIds.has(goal.id)
          )
        : goalsForCurrentSource.filter((goal) => !campaignGoalIds.has(goal.id));

    const hasTrueRoadmaps = monumentRoadmapsWithItems.length > 0;
    const roadmapEmptyContent = roadmapEmptyState ?? (
      <Card className="rounded-2xl border border-white/5 bg-[#111520] p-4 text-center text-sm text-[#A7B0BD] shadow-[0_6px_24px_rgba(0,0,0,0.35)]">
        No true roadmap linked to this {ownerLabel} yet.
      </Card>
    );
    const openRoadmapGoalCard =
      roadmapOpenGoal && openGoalId === roadmapOpenGoal.id ? (
        <div
          className="goal-card-wrapper"
          data-monument-goal-card-id={roadmapOpenGoal.id}
        >
          <GoalCard
            goal={roadmapOpenGoal}
            showWeight={false}
            showCreatedAt={false}
            showEmojiPrefix={false}
            variant="compact"
            monumentContext
            completeWhenProjectsDone
            completionTheme="border"
            suppressReadyToast
            hideGoalEditAction
            onEdit={() => handleGoalEdit(roadmapOpenGoal)}
            onToggleActive={() => handleGoalToggleActive(roadmapOpenGoal)}
            onGoalLongPressEdit={handleGoalLongPressEdit}
            onProjectUpdated={(projectId, updates) =>
              handleProjectUpdated(roadmapOpenGoal.id, projectId, updates)
            }
            onProjectDeleted={(projectId) =>
              handleProjectDeleted(roadmapOpenGoal.id, projectId)
            }
            onProjectEditOpen={(target, project, origin) =>
              handleProjectEditOpen(
                target,
                project.id,
                roadmapOpenGoal.id,
                origin
              )
            }
            onTaskEditOpen={handleTaskEditOpen}
            onTaskToggleCompletion={handleTaskToggleCompletion}
            onManualComplete={handleManualGoalComplete}
            onManualUndo={handleManualGoalUndo}
            open={openGoalId === roadmapOpenGoal.id}
            newProjectRevealId={
              newProjectReveal?.goalId === roadmapOpenGoal.id &&
              !newProjectReveal.campaignId
                ? newProjectReveal.projectId
                : null
            }
            onNewProjectRevealComplete={(projectId) =>
              handleNewProjectRevealComplete(roadmapOpenGoal.id, projectId)
            }
            suppressDrawerOpenAnimation={
              restoreGoalDrawerId === roadmapOpenGoal.id
            }
            onOpenChange={(isOpen) => {
              handleGoalOpenChange(roadmapOpenGoal.id, isOpen);
              if (!isOpen) setRoadmapOpenGoal(null);
            }}
          />
        </div>
      ) : null;
    const roadmapContent =
      resolvedSourceType === "monument" ||
      resolvedSourceType === "circle" ||
      resolvedSourceType === "area" ? (
        visibleMonumentPriorityRoadmapItems.length === 0 ? (
          resolvedSourceType === "circle" && circleHabitRoadmapItems.length > 0 ? (
            <div
              className={`${GOAL_REVEAL_CLASS} ${GOAL_GRID_MIN_HEIGHT_CLASS} space-y-3.5 sm:space-y-4`}
            >
              <CircleHabitRoadmap
                items={circleHabitRoadmapItems}
                error={circleHabitRoadmapError}
                onHabitEdit={handleCircleHabitRoadmapEdit}
              />
            </div>
          ) : (
            roadmapEmptyContent
          )
        ) : (
          <div
            className={`${GOAL_REVEAL_CLASS} ${GOAL_GRID_MIN_HEIGHT_CLASS} space-y-3.5 sm:space-y-4`}
          >
            <GlobalPriorityRoadmap
              title={
                resolvedSourceType === "circle"
                  ? "Circle Goal Roadmap"
                  : resolvedSourceType === "area"
                    ? "Area Roadmap"
                    : "Monument Roadmap"
              }
              items={visibleMonumentPriorityRoadmapItems}
              error={monumentPriorityRoadmapError}
              isSaving={isSavingMonumentPriorityOrder}
              sensors={monumentPriorityRoadmapSensors}
              isFiltered={true}
              appearance={
                resolvedSourceType === "area" ? "priorityEditor" : "default"
              }
              hideNestedChildCountLabels={resolvedSourceType === "monument"}
              onGoalOpen={handleRoadmapGoalOpen}
              onGoalLongPressEdit={handleMonumentPriorityGoalLongPressEdit}
              onDragEnd={handleMonumentPriorityDragEnd}
              onCampaignGoalDragEnd={handleMonumentCampaignGoalDragEnd}
            />
            {resolvedSourceType === "circle" ? (
              <CircleHabitRoadmap
                items={circleHabitRoadmapItems}
                error={circleHabitRoadmapError}
                onHabitEdit={handleCircleHabitRoadmapEdit}
              />
            ) : null}
            {openRoadmapGoalCard}
          </div>
        )
      ) : !hasTrueRoadmaps ? (
        roadmapEmptyContent
      ) : (
        <div
          className={`${GOAL_REVEAL_CLASS} ${GOAL_GRID_MIN_HEIGHT_CLASS} space-y-3.5 sm:space-y-4`}
        >
          {monumentRoadmapsWithItems.map((roadmap) => (
            <div key={roadmap.id} className="goal-card-wrapper">
              <MixedRoadmapCard
                roadmap={roadmap}
                variant="compact"
                defaultOpen
                onGoalOpen={handleRoadmapGoalOpen}
                onReorderSaved={refreshTrueRoadmaps}
                enableCampaignCollapse
              />
            </div>
          ))}
          {openRoadmapGoalCard}
        </div>
      );

    const renderGoalsPanel = (section: GoalPanel) => {
      const campaignGroupsForGoalGrid =
        resolvedSourceType === "circle"
          ? getCircleCampaignGroupsForGoalGrid(section)
          : getCampaignGroupsForGoalGrid(section);
      const filteredStandaloneGoals = standaloneGoals.filter((goal) =>
        filterGoalBySection(goal, section)
      );
      const openRoadmapGoalForSection =
        roadmapOpenGoal &&
        openGoalId === roadmapOpenGoal.id &&
        filterGoalBySection(roadmapOpenGoal, section)
          ? roadmapOpenGoal
          : null;
      const goalAddCard = null;

      if (
        campaignGroupsForGoalGrid.length === 0 &&
        filteredStandaloneGoals.length === 0 &&
        !openRoadmapGoalForSection
      ) {
        if (goalAddCard) {
          return <div className={goalGridClass}>{goalAddCard}</div>;
        }

        return (
          <div
            className={`${goalGridClass} ${GOAL_GRID_MIN_HEIGHT_CLASS}`}
            aria-hidden="true"
          />
        );
      }

      return (
        <div className={goalGridClass}>
          {campaignGroupsForGoalGrid.map(
            ({ roadmap, goals: roadmapGoalsList, goalCount }) => (
              <div
                key={roadmap.id}
                className={`goal-card-wrapper relative z-0 mb-0 min-w-0 w-full overflow-visible ${isGoalLibraryListView ? "opacity-100" : "opacity-80"}`}
              >
                <RoadmapCard
                  roadmap={roadmap}
                  goalCount={goalCount}
                  goals={roadmapGoalsList}
                  variant={isGoalLibraryListView ? "library-list" : "compact"}
                  onGoalEdit={handleRoadmapGoalEdit}
                  onProjectEditOpen={handleProjectEditOpen}
                  onProjectUpdated={handleProjectUpdated}
                  onTaskToggleCompletion={handleTaskToggleCompletion}
                  onGoalManualComplete={handleManualGoalComplete}
                  onGoalManualUndo={handleManualGoalUndo}
                  // Opens the Campaign Drawer ADD GOAL flow through the shared FAB creation request.
                  onAddGoal={handleCampaignAddGoal}
                  onCampaignDetailsSaved={() =>
                    setRefreshVersion((current) => current + 1)
                  }
                  restoreOpen={restoreCampaignDrawerId === roadmap.id}
                  restoreOpenGoalId={
                    restoreCampaignDrawerId === roadmap.id
                      ? restoreCampaignGoalId
                      : null
                  }
                  newGoalRevealId={
                    newCampaignGoalReveal?.campaignId === roadmap.id
                      ? newCampaignGoalReveal.goalId
                      : null
                  }
                  newProjectReveal={
                    newProjectReveal?.campaignId === roadmap.id
                      ? newProjectReveal
                      : null
                  }
                  onNewGoalRevealComplete={(goalId) =>
                    handleNewCampaignGoalRevealComplete(roadmap.id, goalId)
                  }
                  onNewProjectRevealComplete={handleNewProjectRevealComplete}
                  monumentContext
                  suppressReadyToast
                />
              </div>
            )
          )}

          {openRoadmapGoalForSection ? (
            <div
              className={`goal-card-wrapper relative z-0 mb-0 min-w-0 w-full overflow-visible ${isGoalLibraryListView ? "opacity-100" : "opacity-80"}`}
              data-monument-goal-card-id={openRoadmapGoalForSection.id}
            >
              <GoalCard
                goal={openRoadmapGoalForSection}
                showWeight={false}
                showCreatedAt={false}
                showEmojiPrefix={false}
                variant={isGoalLibraryListView ? "library-list" : "compact"}
                monumentContext
                completeWhenProjectsDone
                completionTheme="border"
                suppressReadyToast
                onEdit={() => handleGoalEdit(openRoadmapGoalForSection)}
                onToggleActive={() =>
                  handleGoalToggleActive(openRoadmapGoalForSection)
                }
                onGoalLongPressEdit={handleGoalLongPressEdit}
                onProjectUpdated={(projectId, updates) =>
                  handleProjectUpdated(
                    openRoadmapGoalForSection.id,
                    projectId,
                    updates
                  )
                }
                onProjectDeleted={(projectId) =>
                  handleProjectDeleted(openRoadmapGoalForSection.id, projectId)
                }
                onProjectEditOpen={(target, project, origin) =>
                  handleProjectEditOpen(
                    target,
                    project.id,
                    openRoadmapGoalForSection.id,
                    origin
                  )
                }
                onTaskEditOpen={handleTaskEditOpen}
                onTaskToggleCompletion={handleTaskToggleCompletion}
                onManualComplete={handleManualGoalComplete}
                onManualUndo={handleManualGoalUndo}
                open
                newProjectRevealId={
                  newProjectReveal?.goalId === openRoadmapGoalForSection.id &&
                  !newProjectReveal.campaignId
                    ? newProjectReveal.projectId
                    : null
                }
                onNewProjectRevealComplete={(projectId) =>
                  handleNewProjectRevealComplete(
                    openRoadmapGoalForSection.id,
                    projectId
                  )
                }
                suppressDrawerOpenAnimation={
                  restoreGoalDrawerId === openRoadmapGoalForSection.id
                }
                onOpenChange={(isOpen) => {
                  handleGoalOpenChange(openRoadmapGoalForSection.id, isOpen);
                  if (!isOpen) setRoadmapOpenGoal(null);
                }}
              />
            </div>
          ) : null}

          {filteredStandaloneGoals.map((goal) => (
            <div
              key={goal.id}
              data-monument-goal-card-id={goal.id}
              className={`goal-card-wrapper relative z-0 mb-0 min-w-0 w-full overflow-visible ${isGoalLibraryListView ? "opacity-100" : "opacity-80"}`}
            >
              <GoalCard
                goal={goal}
                areaLibraryTile={
                  isAreaOrMonumentGoalLibrary && isSmallGoalCardDensity
                }
                areaLibraryLarge={
                  isAreaOrMonumentGoalLibrary && !isSmallGoalCardDensity
                }
                showWeight={false}
                showCreatedAt={false}
                showEmojiPrefix={false}
                variant={isGoalLibraryListView ? "library-list" : "compact"}
                selected={
                  resolvedSourceType === "area" && featuredGoalId === goal.id
                }
                monumentContext
                completeWhenProjectsDone
                completionTheme="border"
                suppressReadyToast
                onEdit={() => handleGoalEdit(goal)}
                onToggleActive={() => handleGoalToggleActive(goal)}
                onGoalLongPressEdit={handleGoalLongPressEdit}
                onProjectUpdated={(projectId, updates) =>
                  handleProjectUpdated(goal.id, projectId, updates)
                }
                onProjectDeleted={(projectId) =>
                  handleProjectDeleted(goal.id, projectId)
                }
                onProjectEditOpen={(target, project, origin) =>
                  handleProjectEditOpen(target, project.id, goal.id, origin)
                }
                onTaskEditOpen={handleTaskEditOpen}
                onTaskToggleCompletion={handleTaskToggleCompletion}
                onManualComplete={handleManualGoalComplete}
                onManualUndo={handleManualGoalUndo}
                open={openGoalId === goal.id}
                newProjectRevealId={
                  newProjectReveal?.goalId === goal.id &&
                  !newProjectReveal.campaignId
                    ? newProjectReveal.projectId
                    : null
                }
                onNewProjectRevealComplete={(projectId) =>
                  handleNewProjectRevealComplete(goal.id, projectId)
                }
                suppressDrawerOpenAnimation={restoreGoalDrawerId === goal.id}
                onOpenChange={(isOpen) =>
                  handleGoalOpenChange(goal.id, isOpen)
                }
              />
            </div>
          ))}
          {goalAddCard}
        </div>
      );
    };

    const goalsContent = (
      <section
        className={cn(
          GOAL_REVEAL_CLASS,
          isGoalLibraryListView
            ? "space-y-2 pb-[calc(7.75rem+env(safe-area-inset-bottom,0px))] sm:pb-0"
            : "space-y-3"
        )}
      >
        <div className={cn(
          "flex items-center justify-between gap-3",
          isGoalLibraryListView && "h-8"
        )}>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/48">
            GOALS
          </p>
          <div className={cn("space-y-1", isGoalLibraryListView && "sr-only")}>
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-white/35">
              Goal Library
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {(
              resolvedSourceType === "area" ||
              resolvedSourceType === "monument"
            ) ? (
              renderGoalCardDensityToggle()
            ) : (
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-white/38">
                {activeGoalPanel === "completed" ? "COMPLETED" : "ACTIVE"}
              </p>
            )}
            {(
              resolvedSourceType === "area" ||
              resolvedSourceType === "monument"
            ) ? (
                <button
                  type="button"
                  aria-label="Add goal"
                  onClick={
                    resolvedSourceType === "area"
                      ? handleAreaAddGoal
                      : handleMonumentAddGoal
                  }
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center text-white/55 transition hover:text-white focus-visible:outline-none active:scale-95"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
                </button>
              ) : (
                renderGoalCardDensityToggle()
              )}
          </div>
        </div>
        <div
          className={cn(
              "relative w-full overflow-hidden touch-pan-y",
              goalPanelTransitionEnabled
                ? "transition-[height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                : "transition-none"
            )}
          style={goalPanelHeight ? { height: goalPanelHeight } : undefined}
          onPointerDown={handleGoalPanelPointerDown}
          onPointerMove={handleGoalPanelPointerMove}
          onPointerUp={handleGoalPanelPointerEnd}
          onTouchStart={handleGoalPanelTouchStart}
          onTouchMove={handleGoalPanelTouchMove}
          onTouchEnd={handleGoalPanelTouchEnd}
          onTouchCancel={resetGoalPanelTouch}
          onWheel={handleGoalPanelWheel}
          onPointerCancel={handleGoalPanelPointerCancel}
        >
          <div
            ref={goalPanelViewportRef}
            className="absolute inset-0"
          >
            <div
              className="flex h-full w-[200%] transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                transform: `translate3d(${goalPanelTrackTransform}px, 0, 0)`,
                transitionDuration:
                  !goalPanelTransitionEnabled || goalPanelDragOffset
                    ? "0ms"
                    : undefined,
              }}
            >
              <div className="h-full w-1/2 shrink-0 overflow-hidden">
                <div
                  ref={activeGoalPanelRef}
                  className={goalPanelContentClass}
                >
                  {renderGoalsPanel("active")}
                </div>
              </div>
              <div className="h-full w-1/2 shrink-0 overflow-hidden">
                <div
                  ref={completedGoalPanelRef}
                  className={goalPanelContentClass}
                >
                  {renderGoalsPanel("completed")}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div
          ref={goalPanelPagerRef}
          className="flex items-center justify-center gap-1.5"
        >
          {(["active", "completed"] as const).map((panel) => {
            const isActive = activeGoalPanel === panel;
            return (
              <button
                key={panel}
                type="button"
                aria-label={
                  panel === "active"
                    ? "Show active goals"
                    : "Show completed goals"
                }
                aria-current={isActive ? "true" : undefined}
                onClick={() => handleGoalPanelChange(panel)}
                className={`h-1.5 rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isActive
                    ? "w-5 bg-white shadow-[0_0_10px_rgba(255,255,255,0.28)]"
                    : "w-1.5 bg-white/24 hover:bg-white/40"
                }`}
              />
            );
          })}
        </div>
      </section>
    );

    return renderGoalsRoadmapViewport(goalsContent, roadmapContent);
  }, [
    activeViewLoading,
    goals,
    goalCampaignCards,
    circleHabitRoadmapItems,
    circleHabitRoadmapError,
    goalsRoadmapViewHeight,
    goalsRoadmapViewportWidth,
    goalsRoadmapTrackTransform,
    goalsRoadmapViewIndex,
    featuredGoalId,
    roadmapEmptyState,
    monumentRoadmapsWithItems,
    visibleMonumentPriorityRoadmapItems,
    monumentPriorityRoadmapError,
    isSavingMonumentPriorityOrder,
    monumentPriorityRoadmapSensors,
    roadmapOpenGoal,
    restoreGoalDrawerId,
    restoreCampaignDrawerId,
    restoreCampaignGoalId,
    newCampaignGoalReveal?.campaignId,
    newCampaignGoalReveal?.goalId,
    newProjectReveal,
    recentlyCompletedGoalIds,
    activeGoalPanel,
    goalGridClass,
    goalPanelContentClass,
    goalPanelHeight,
    isAreaOrMonumentGoalLibrary,
    isGoalLibraryListView,
    isSmallGoalCardDensity,
    openGoalId,
    renderGoalCardDensityToggle,
    handleGoalEdit,
    handleGoalLongPressEdit,
    handleManualGoalComplete,
    handleManualGoalUndo,
    handleGoalOpenChange,
    handleGoalToggleActive,
    handleCampaignAddGoal,
    handleAreaAddGoal,
    handleMonumentAddGoal,
    handleNewCampaignGoalRevealComplete,
    handleNewProjectRevealComplete,
    handleRoadmapGoalEdit,
    handleRoadmapGoalOpen,
    handleMonumentPriorityGoalLongPressEdit,
    handleMonumentPriorityDragEnd,
    handleMonumentCampaignGoalDragEnd,
    handleCircleHabitRoadmapEdit,
    handleProjectEditOpen,
    handleTaskEditOpen,
    handleTaskToggleCompletion,
    handleProjectUpdated,
    handleProjectDeleted,
    refreshTrueRoadmaps,
    handleGoalPanelChange,
    handleGoalPanelPointerDown,
    handleGoalPanelPointerMove,
    handleGoalPanelPointerEnd,
    handleGoalPanelPointerCancel,
    handleGoalPanelTouchStart,
    handleGoalPanelTouchMove,
    handleGoalPanelTouchEnd,
    resetGoalPanelTouch,
    handleGoalPanelWheel,
    goalPanelDragOffset,
    goalPanelTrackTransform,
    goalPanelTransitionEnabled,
    ownerLabel,
    decorate,
    monumentEmoji,
    resolvedMonumentId,
    resolvedSourceId,
    resolvedSourceType,
    isGoalLinkedToCurrentSource,
    isRoadmapGoalLinkedToCurrentSource,
  ]);

  return (
    <div className="monument-goals-list">
      {content}
      <LazyFab
        editTarget={fabEditTarget}
        onEditTargetChange={(target) => setFabEditTarget(target)}
        onEditClose={() => setFabEditTarget(null)}
        onEditSaved={() => setRefreshVersion((current) => current + 1)}
        hideLauncher
        portalToBody
      />
      <style jsx global>{`
        @keyframes monumentGoalReveal {
          from {
            opacity: 0;
            transform: translateY(2px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .monument-goals-list .monument-goal-reveal {
          animation: monumentGoalReveal 150ms ease-out both;
        }
        /* Prevent lift/overlap across browsers */
        .monument-goals-list .group {
          transform: none !important;
          will-change: auto !important;
          z-index: 0 !important;
        }
        .monument-goals-list .group:hover {
          transform: none !important;
        }
        @media (max-width: 520px) {
          .monument-goals-list .area-goal-grid--large {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            grid-auto-flow: row;
            grid-auto-columns: auto;
            gap: 0.4rem;
            padding-left: 0;
            padding-right: 0;
            overflow-x: visible;
          }

          .monument-goals-list
            .area-goal-grid--large
            [data-variant="compact"] {
            padding: 0.65rem 0.45rem;
            border-radius: 1rem;
            min-height: 108px;
            aspect-ratio: auto;
          }

          .monument-goals-list
            .area-goal-grid--large
            [data-variant="compact"]
            button {
            gap: 0.45rem;
          }

          .monument-goals-list
            .area-goal-grid--large
            [data-variant="compact"]
            button
            > div:first-of-type {
            height: 1.85rem;
            width: 1.85rem;
            border-radius: 0.85rem;
            font-size: 0.7rem;
          }

          .monument-goals-list
            .area-goal-grid--large
            [data-variant="compact"]
            h3 {
            font-size: 0.5rem;
            line-height: 1.15;
            min-height: 0;
            max-height: 3.45em;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          .monument-goals-list .goal-grid--small {
            grid-template-columns: repeat(5, minmax(0, 1fr));
            grid-auto-columns: auto;
            grid-auto-flow: row;
            grid-template-rows: none;
            gap: 0.25rem;
            padding-left: 0;
            padding-right: 0;
            overflow-x: auto;
            scrollbar-width: none;
          }

          .monument-goals-list .goal-grid--small::-webkit-scrollbar {
            display: none;
          }

          .monument-goals-list
            .goal-grid--small
            [data-variant="compact"] {
            padding: 0.375rem;
            border-radius: 0.8125rem;
            min-height: 92px;
            aspect-ratio: auto;
          }

          .monument-goals-list
            .goal-grid--small
            [data-variant="compact"]
            button {
            gap: 0.25rem;
          }

          .monument-goals-list
            .goal-grid--small
            [data-variant="compact"]
            button
            > div:first-of-type {
            height: 1.75rem;
            width: 1.75rem;
            border-radius: 0.625rem;
            font-size: 0.875rem;
          }

          .monument-goals-list
            .goal-grid--small
            [data-variant="compact"]
            h3 {
            font-size: 0.421875rem;
            line-height: 0.95;
            min-height: 0;
            max-height: 2.85em;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
            text-overflow: ellipsis;
          }
        }

        /* Avoid Safari/iOS clipping issues on small screens */
        @media (min-width: 640px) {
          .monument-goals-list .goal-card-wrapper {
            overflow: visible;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .monument-goals-list .monument-goal-reveal {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}
export default MonumentGoalsList;
