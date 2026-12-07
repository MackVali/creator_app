"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowRight } from "lucide-react";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { GoalsHeader } from "./components/GoalsHeader";
import {
  GoalsUtilityBar,
  EnergyFilter,
  PriorityFilter,
  SortOption,
} from "./components/GoalsUtilityBar";
import { GoalCard } from "./components/GoalCard";
import MixedRoadmapCard from "./components/MixedRoadmapCard";
import { CampaignCard } from "./components/CampaignCard";
import { RoadmapDrawer } from "./components/RoadmapDrawer";
import { LoadingSkeleton } from "./components/LoadingSkeleton";
import { EmptyState } from "./components/EmptyState";
import { GoalDrawer, type GoalUpdateContext } from "./components/GoalDrawer";
import type { Goal, Project } from "./types";
import { getSupabaseBrowser } from "@/lib/supabase";
import {
  persistGoalUpdate,
  LimitReachedError,
  isGoalCodeColumnMissingError,
} from "@/lib/goals/persistGoalUpdate";
import { ensureGoalGlobalPriorityOrder } from "@/lib/goals/globalPriorityOrder";
import { ensureGoalRoadmapPriorityRank } from "@/lib/goals/roadmapPriority";
import { normalizeGoalStatus } from "@/lib/goals/status";
import { getGoalStatusById } from "@/lib/queries/goals";
import type { Goal as GoalRow } from "@/lib/queries/goals";
import { getMonumentsForUser } from "@/lib/queries/monuments";
import { getSkillsForUser } from "@/lib/queries/skills";
import {
  hapticErrorPattern,
  hapticLevelUp,
} from "@/lib/haptics/creatorHaptics";
import {
  addGoalToCampaign,
  listGoalCampaignCards,
  listRoadmapsWithItems,
  type GoalCampaignCardData,
  type Roadmap,
  type RoadmapWithItems,
} from "@/lib/queries/roadmaps";
import {
  projectWeight,
  taskWeight,
  type TaskLite,
  type ProjectLite,
} from "@/lib/scheduler/weight";
import { computeGoalWeight } from "@/lib/goals/weight";
import { PaywallModal } from "@/components/billing/PaywallModal";

function mapPriority(
  priority: { name?: string | null } | string | null | undefined
): Goal["priority"] {
  const normalized = extractLookupValue(priority)?.toUpperCase();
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
  const normalized = extractLookupValue(energy)?.toUpperCase();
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

function isGoalProjectCompleted(project: Project): boolean {
  const projectWithCompletion = project as Project & {
    completedAt?: string | null;
    completed_at?: string | null;
  };

  return (
    Boolean(projectWithCompletion.completedAt) ||
    Boolean(projectWithCompletion.completed_at) ||
    project.status === "Done" ||
    project.stage === "RELEASE" ||
    Number(project.progress ?? 0) >= 100
  );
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

function projectStatusToStage(status: Project["status"]): string {
  switch (status) {
    case "Todo":
      return "RESEARCH";
    case "Done":
      return "RELEASE";
    default:
      return "BUILD";
  }
}

function priorityToDbValue(priority: Goal["priority"]): string {
  switch (priority) {
    case "Ultra":
    case "Ultra-Critical":
      return "ULTRA-CRITICAL";
    case "Critical":
      return "CRITICAL";
    case "High":
      return "HIGH";
    case "Medium":
      return "MEDIUM";
    case "Low":
      return "LOW";
    default:
      return "NO";
  }
}

function energyToDbValue(energy: Goal["energy"]): string {
  switch (energy) {
    case "Extreme":
      return "EXTREME";
    case "Ultra":
      return "ULTRA";
    case "High":
      return "HIGH";
    case "Medium":
      return "MEDIUM";
    case "Low":
      return "LOW";
    default:
      return "NO";
  }
}

const GOAL_PAYWALL_FEATURES = [
  "Unlimited goals, projects, tasks, and habits.",
  "Source, Analytics, and ILAV included.",
];
const GOAL_BATCH_SIZE = 6;
const GOALS_PAGE_REFRESH_ENTITY_TYPES = new Set([
  "GOAL",
  "PROJECT",
  "TASK",
  "HABIT",
]);

type CreatorEntitySavedEventDetail = {
  entityType?: string;
};

const SCHEDULER_PRIORITY_MAP: Record<string, string> = {
  NO: "NO",
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  CRITICAL: "Critical",
  "ULTRA-CRITICAL": "Ultra",
};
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

function normalizeProjectPriority(value?: string | null): string {
  if (typeof value !== "string") return "NO";
  const normalized = value.toUpperCase();
  return NORMALIZED_PRIORITY_VALUES.has(normalized) ? normalized : "NO";
}

function normalizeProjectEnergyCode(value?: string | null): string {
  if (typeof value !== "string") return "NO";
  const normalized = value.toUpperCase();
  return NORMALIZED_ENERGY_VALUES.has(normalized) ? normalized : "NO";
}

function extractLookupValue(
  field: { name?: string | null } | string | null | undefined
): string | null {
  if (!field) return null;
  if (typeof field === "string") return field;
  if (typeof field === "object" && "name" in field) {
    const candidate = field.name;
    return typeof candidate === "string" ? candidate : null;
  }
  return null;
}

const TASK_STAGE_MAP: Record<string, string> = {
  PREPARE: "Prepare",
  PRODUCE: "Produce",
  PERFECT: "Perfect",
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

const GOAL_WEIGHT_UPDATE_BATCH_SIZE = 8;

async function persistGoalWeights(
  supabase: SupabaseClient,
  updates: { id: string; weight: number }[]
) {
  for (let i = 0; i < updates.length; i += GOAL_WEIGHT_UPDATE_BATCH_SIZE) {
    const batch = updates.slice(i, i + GOAL_WEIGHT_UPDATE_BATCH_SIZE);
    await Promise.all(
      batch.map(({ id, weight }) =>
        supabase.from("goals").update({ weight }).eq("id", id)
      )
    );
  }
}

type GoalRowWithRelations = GoalRow & {
  priority_rank?: number | null;
  projects?: {
    id: string;
    name: string;
    goal_id: string;
    priority: string | null;
    energy: string | null;
    stage: string | null;
    duration_min?: number | null;
    created_at: string;
    due_date?: string | null;
    global_rank?: number | null;
    tasks?: {
      id: string;
      project_id: string | null;
      stage: string;
      name: string;
      skill_id: string | null;
      priority: string | null;
    }[];
    project_skills?: {
      skill_id: string | null;
    }[];
  }[];
};

async function fetchGoalsWithRelations(
  supabase: SupabaseClient,
  userId: string
): Promise<GoalRowWithRelations[]> {
  const baseSelect =
    "id, name, priority, energy, priority_code, energy_code, why, created_at, active, status, monument_id, circle_id, area_id, roadmap_id, weight, global_rank, weight_boost, due_date, emoji, priority_rank";
  const selectWithEnumColumns = `
    ${baseSelect},
    projects (
      id, name, goal_id, stage, duration_min, created_at, due_date, global_rank,
      priority,
      energy,
      tasks (
        id, project_id, stage, name, skill_id, priority
      ),
      project_skills (
        skill_id
      )
    )
  `;
  const selectWithLookupRelations = `
    ${baseSelect},
    projects (
      id, name, goal_id, stage, duration_min, created_at, due_date, global_rank,
      priority,
      energy,
      tasks (
        id, project_id, stage, name, skill_id, priority
      ),
      project_skills (
        skill_id
      )
    )
  `;
  const runQuery = (select: string) =>
    supabase
      .from("goals")
      .select(select)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

  const variants = [
    { description: "enum column project fetch", select: selectWithEnumColumns },
    {
      description: "lookup relation project fetch",
      select: selectWithLookupRelations,
    },
  ];
  for (const variant of variants) {
    const { data, error } = await runQuery(variant.select);
    if (!error) {
      return data ?? [];
    }
    console.warn(`Goal fetch variant failed (${variant.description}):`, error);
  }

  console.warn("Falling back to basic goal fetch (relations unavailable)");

  const fallback = await runQuery(baseSelect);
  if (fallback.error) {
    console.error("Fallback goal fetch also failed:", fallback.error);
    throw fallback.error;
  }
  return fallback.data ?? [];
}

async function fetchProjectScheduleEndLookup(
  supabase: SupabaseClient,
  userId: string
): Promise<Map<string, string>> {
  const lookup = new Map<string, string>();
  const { data, error } = await supabase
    .from("schedule_instances")
    .select("source_id, end_utc")
    .eq("user_id", userId)
    .eq("source_type", "PROJECT")
    .in("status", ["scheduled", "completed", "missed"])
    .order("end_utc", { ascending: false });

  if (error) {
    throw error;
  }

  (data ?? []).forEach((record) => {
    const projectId = record?.source_id;
    const endUtc = record?.end_utc;
    if (!projectId || !endUtc) return;
    if (!lookup.has(projectId)) {
      lookup.set(projectId, endUtc);
    }
  });

  return lookup;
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

async function syncProjectsAndTasks(
  supabase: SupabaseClient,
  userId: string,
  goalId: string,
  context: GoalUpdateContext
) {
  const { projects, removedProjectIds, removedTaskIds } = context;

  const uniqueRemovedProjectIds = Array.from(new Set(removedProjectIds));
  if (uniqueRemovedProjectIds.length > 0) {
    const { error } = await supabase
      .from("projects")
      .delete()
      .in("id", uniqueRemovedProjectIds);
    if (error) {
      console.error("Error deleting projects:", error);
    }
  }

  const uniqueRemovedTaskIds = Array.from(new Set(removedTaskIds));
  if (uniqueRemovedTaskIds.length > 0) {
    const { error } = await supabase
      .from("tasks")
      .delete()
      .in("id", uniqueRemovedTaskIds);
    if (error) {
      console.error("Error deleting tasks:", error);
    }
  }

  const newProjects = projects
    .filter((project) => project.isNew)
    .filter((project) => project.name.trim().length > 0);
  if (newProjects.length > 0) {
    const { error } = await supabase.from("projects").insert(
      newProjects.map((project) => ({
        id: project.id,
        name: project.name.trim(),
        goal_id: goalId,
        user_id: userId,
        stage: project.stage ?? projectStatusToStage(project.status),
        energy: project.energyCode ?? energyToDbValue(project.energy),
        priority: project.priorityCode ?? "NO",
        due_date: project.dueDate ?? null,
      }))
    );
    if (error) {
      console.error("Error inserting projects:", error);
    }
  }

  const existingProjects = projects.filter((project) => !project.isNew);
  if (existingProjects.length > 0) {
    await Promise.all(
      existingProjects.map(async (project) => {
        const trimmedName = project.name.trim();
        if (trimmedName.length === 0) return;
        const { error } = await supabase
          .from("projects")
          .update({
            name: trimmedName,
            stage: project.stage ?? projectStatusToStage(project.status),
            energy: project.energyCode ?? energyToDbValue(project.energy),
            priority: project.priorityCode ?? "NO",
            due_date: project.dueDate ?? null,
          })
          .eq("id", project.id);
        if (error) {
          console.error("Error updating project:", error);
        }
      })
    );
  }

  const taskInserts: {
    id: string;
    name: string;
    stage: string;
    project_id: string;
    user_id: string;
  }[] = [];
  const taskUpdates: {
    id: string;
    name: string;
    stage: string;
    project_id: string;
  }[] = [];

  projects.forEach((project) => {
    project.tasks.forEach((task) => {
      const trimmedName = task.name.trim();
      if (trimmedName.length === 0) return;
      if (task.isNew) {
        taskInserts.push({
          id: task.id,
          name: trimmedName,
          stage: task.stage,
          project_id: project.id,
          user_id: userId,
        });
      } else {
        taskUpdates.push({
          id: task.id,
          name: trimmedName,
          stage: task.stage,
          project_id: project.id,
        });
      }
    });
  });

  if (taskInserts.length > 0) {
    const { error } = await supabase.from("tasks").insert(taskInserts);
    if (error) {
      console.error("Error inserting tasks:", error);
    }
  }

  if (taskUpdates.length > 0) {
    await Promise.all(
      taskUpdates.map(async (task) => {
        const { error } = await supabase
          .from("tasks")
          .update({
            name: task.name,
            stage: task.stage,
            project_id: task.project_id,
          })
          .eq("id", task.id);
        if (error) {
          console.error("Error updating task:", error);
        }
      })
    );
  }
}

export default function GoalsPage() {
  const manualGoalCompletionPendingRef = useRef(new Set<string>());
  const router = useRouter();
  const searchParams = useSearchParams();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [campaignCards, setCampaignCards] = useState<
    GoalCampaignCardData[]
  >([]);
  const [roadmapsWithItems, setRoadmapsWithItems] = useState<RoadmapWithItems[]>([]);
  const [campaignGoalsMap, setCampaignGoalsMap] = useState<Map<string, Goal[]>>(
    new Map()
  );
  const [search, setSearch] = useState("");
  const [energy, setEnergy] = useState<EnergyFilter>("All");
  const [priority, setPriority] = useState<PriorityFilter>("All");
  const [sort, setSort] = useState<SortOption>("A→Z");
  const [monuments, setMonuments] = useState<
    { id: string; title: string; emoji: string | null }[]
  >([]);
  const [skills, setSkills] = useState<
    { id: string; name: string; icon: string | null }[]
  >([]);
  const [monument, setMonument] = useState<string>("All");
  const [skill, setSkill] = useState<string>("All");
  const [drawer, setDrawer] = useState(false);
  const [drawerInitialRoadmapId, setDrawerInitialRoadmapId] = useState<
    string | null
  >(null);
  const [drawerInitialCampaignId, setDrawerInitialCampaignId] = useState<
    string | null
  >(null);
  const [drawerInitialAreaId, setDrawerInitialAreaId] = useState<string | null>(
    null
  );
  const [drawerInitialCircleId, setDrawerInitialCircleId] = useState<string | null>(
    null
  );
  const [drawerInitialMonumentId, setDrawerInitialMonumentId] = useState<
    string | null
  >(null);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [roadmapDrawer, setRoadmapDrawer] = useState(false);
  const [selectedRoadmap, setSelectedRoadmap] = useState<Roadmap | null>(null);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [saveDisabled, setSaveDisabled] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [visibleGoalCount, setVisibleGoalCount] = useState(GOAL_BATCH_SIZE);

  const getMonumentEmoji = useCallback(
    (monumentId?: string | null) => {
      if (!monumentId) return null;
      const match = monuments.find((m) => m.id === monumentId);
      return match?.emoji ?? null;
    },
    [monuments]
  );

  const decorateGoal = useCallback(
    (goal: Goal, lookup?: Map<string, string | null>) => {
      const emojiFromLookup =
        lookup?.get(goal.monumentId ?? "") ??
        getMonumentEmoji(goal.monumentId ?? null);
      const withEmoji = {
        ...goal,
        monumentEmoji: emojiFromLookup ?? null,
      };
      return {
        ...withEmoji,
        weight: computeGoalWeight(withEmoji),
      };
    },
    [getMonumentEmoji]
  );

  const buildProjectFromUpdates = useCallback(
    (projectId: string, updates: Partial<Project>): Project => ({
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
    }),
    []
  );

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
                  status: normalizeGoalStatus(statusRow.status, goal.active),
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
      setGoals((prev) =>
        prev.map((goal) => {
          if (goal.id !== goalId) return goal;
          const existingProject = goal.projects.find(
            (project) => project.id === projectId
          );
          return {
            ...goal,
            projects: existingProject
              ? goal.projects.map((project) =>
                  project.id === projectId
                    ? { ...project, ...updates }
                    : project
                )
              : [
                  ...goal.projects,
              buildProjectFromUpdates(projectId, updates),
            ],
          };
        })
      );
      void refreshGoalStatus(goalId);
    },
    [buildProjectFromUpdates, refreshGoalStatus]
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

  useEffect(() => {
    const editId = searchParams.get("edit");
    if (editId && goals.length > 0) {
      const goal = goals.find((g) => g.id === editId);
      if (goal) {
        setEditing(goal);
        setDrawer(true);
      }
    }
  }, [searchParams, goals]);

  const refreshGoalsAndRoadmaps = useCallback(async () => {
    setLoading(true);
    const supabase = getSupabaseBrowser();
    if (!supabase) {
      setLoading(false);
      return;
    }

      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          setUserId(null);
          setLoading(false);
          return;
        }

        setUserId(user.id);

        const goalsPromise = fetchGoalsWithRelations(supabase, user.id).catch(
          (err) => {
            console.error("Error fetching goals:", err);
            return [];
          }
        );

        const monumentsPromise = getMonumentsForUser(user.id).catch((err) => {
          console.error("Error fetching monuments:", err);
          return [];
        });

        const skillsPromise = getSkillsForUser(user.id).catch((err) => {
          console.error("Error fetching skills:", err);
          return [];
        });

        const campaignCardsPromise = listGoalCampaignCards(user.id).catch(
          (err) => {
            console.error("Error fetching goal campaign cards:", err);
            return [];
          }
        );

        const roadmapsWithItemsPromise = listRoadmapsWithItems(user.id).catch(
          (err) => {
            console.error("Error fetching roadmaps:", err);
            return [];
          }
        );

        const projectSchedulesPromise = fetchProjectScheduleEndLookup(
          supabase,
          user.id
        ).catch((err) => {
          console.error("Error fetching scheduled projects:", err);
          return new Map<string, string>();
        });

        const [
          goalsData,
          monumentsData,
          skillsData,
          campaignCardsData,
          roadmapsWithItemsData,
          projectScheduleLookup,
        ] = await Promise.all([
          goalsPromise,
          monumentsPromise,
          skillsPromise,
          campaignCardsPromise,
          roadmapsWithItemsPromise,
          projectSchedulesPromise,
        ]);

        setCampaignCards(campaignCardsData);
        setRoadmapsWithItems(roadmapsWithItemsData);

        const monumentEmojiLookup = new Map(
          monumentsData.map((m) => [m.id, m.emoji ?? null])
        );
        const skillEmojiLookup = new Map(
          skillsData.map((s) => [s.id, s.icon ?? null])
        );
        const resolveSkillEmoji = (skillId?: string | null) => {
          if (!skillId) return null;
          return skillEmojiLookup.get(skillId) ?? null;
        };

        const originalWeightMap = new Map(
          goalsData.map((g) => [g.id, g.weight ?? null])
        );

        const realGoals: Goal[] = goalsData.map((g) => {
          const goalSkills = new Set<string>();
          const projList: Project[] = (g.projects ?? []).map((p) => {
            const normalizedTasks = (p.tasks ?? []).map((task) => {
              const normalized = {
                id: task.id,
                name: task.name,
                stage: task.stage,
                skillId: task.skill_id ?? null,
                priorityCode: task.priority ?? null,
                isNew: false,
              };
              if (normalized.skillId) {
                goalSkills.add(normalized.skillId);
              }
              return normalized;
            });
            const projectSkillIds: string[] = [];
            (p.project_skills ?? []).forEach((record) => {
              if (record?.skill_id) {
                goalSkills.add(record.skill_id);
                projectSkillIds.push(record.skill_id);
              }
            });
            const total = normalizedTasks.length;
            const done = normalizedTasks.filter(
              (t) => t.stage === "PERFECT"
            ).length;
            const progress = total ? Math.round((done / total) * 100) : 0;
            const status = projectStageToStatus(p.stage ?? "BUILD");
            const schedulerTasks = normalizedTasks.map(toSchedulerTask);
            const relatedTaskWeightSum = schedulerTasks.reduce(
              (sum, t) => sum + taskWeight(t),
              0
            );
            const projectWeightValue = projectWeight(
              toSchedulerProject({
                id: p.id,
                priorityCode: p.priority ?? undefined,
                stage: p.stage ?? undefined,
                dueDate: p.due_date ?? null,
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
              null;
            const rawEnergy = extractLookupValue(p.energy);
            const rawPriority = extractLookupValue(p.priority);
            const energyCode = normalizeProjectEnergyCode(rawEnergy);
            const priorityCode = normalizeProjectPriority(rawPriority);
            return {
              id: p.id,
              name: p.name,
              status,
              progress,
              energy: mapEnergy(energyCode),
              energyCode,
              dueDate: p.due_date ?? null,
              durationMinutes:
                typeof p.duration_min === "number" &&
                Number.isFinite(p.duration_min)
                  ? p.duration_min
                  : null,
              skillIds: projectSkillIds,
              emoji: projectEmoji,
              stage: p.stage ?? "BUILD",
              priorityCode,
              weight: projectWeightValue,
              globalRank:
                typeof p.global_rank === "number" &&
                Number.isFinite(p.global_rank) &&
                p.global_rank > 0
                  ? p.global_rank
                  : null,
              isNew: false,
              tasks: normalizedTasks,
            };
          });
          const progress =
            projList.length > 0
              ? Math.round(
                  projList.reduce((sum, p) => sum + p.progress, 0) /
                    projList.length
                )
              : 0;
          const status = normalizeGoalStatus(g.status, g.active);
          const estimatedCompletionAt = projList.reduce<string | null>(
            (latest, project) => {
              const scheduledEnd =
                projectScheduleLookup.get(project.id) ?? null;
              if (!scheduledEnd) return latest;
              const scheduledTime = Date.parse(scheduledEnd);
              if (Number.isNaN(scheduledTime)) return latest;
              if (!latest) return scheduledEnd;
              const latestTime = Date.parse(latest);
              if (Number.isNaN(latestTime) || scheduledTime > latestTime) {
                return scheduledEnd;
              }
              return latest;
            },
            null
          );
          const goalPriorityCode =
            g.priority_code ?? extractLookupValue(g.priority);
          const normalizedGoalPriorityCode = goalPriorityCode
            ? goalPriorityCode.toUpperCase()
            : null;
          const goalEnergyCode = g.energy_code ?? extractLookupValue(g.energy);
          const normalizedGoalEnergyCode = goalEnergyCode
            ? goalEnergyCode.toUpperCase()
            : null;
          const baseGoal: Goal = {
            id: g.id,
            title: g.name,
            priority: mapPriority(goalPriorityCode ?? null),
            energy: mapEnergy(goalEnergyCode ?? null),
            progress,
            status,
            active: status === "ACTIVE",
            createdAt: g.created_at,
            updatedAt: g.created_at,
            dueDate: g.due_date ?? undefined,
            projects: projList,
            monumentId: g.monument_id ?? null,
            circleId: g.circle_id ?? null,
            areaId: g.area_id ?? null,
            roadmapId: g.roadmap_id ?? null,
            priorityRank:
              typeof g.priority_rank === "number" &&
              Number.isFinite(g.priority_rank) &&
              g.priority_rank > 0
                ? g.priority_rank
                : undefined,
            priorityCode: normalizedGoalPriorityCode,
            energyCode: normalizedGoalEnergyCode,
            weightBoost: g.weight_boost ?? 0,
            skills: Array.from(goalSkills),
            why: g.why || undefined,
            estimatedCompletionAt,
          };
          return decorateGoal(baseGoal, monumentEmojiLookup);
        });

        const goalsById = new Map(realGoals.map((goal) => [goal.id, goal]));
        const campaignGoalIds = new Set(
          campaignCardsData.flatMap((campaign) =>
            campaign.goals.map((goal) => goal.id)
          )
        );
        const goalsWithoutCampaign = realGoals.filter(
          (goal) => !campaignGoalIds.has(goal.id)
        );

        const goalsNeedingUpdate = realGoals.filter((goal) => {
          const existing = originalWeightMap.get(goal.id) ?? null;
          return (existing ?? 0) !== (goal.weight ?? 0);
        });

        if (goalsNeedingUpdate.length > 0) {
          const weightUpdates = goalsNeedingUpdate.map((goal) => ({
            id: goal.id,
            weight: goal.weight ?? 0,
          }));
          try {
            await persistGoalWeights(supabase, weightUpdates);
          } catch (err) {
            console.error("Error updating goal weights:", err);
          }
        }

        const nextCampaignGoalsMap = new Map<string, Goal[]>();
        for (const campaign of campaignCardsData) {
          const orderedGoals = campaign.goals
            .map((campaignGoal) => {
              const goal = goalsById.get(campaignGoal.id);
              return goal
                ? { ...goal, priorityRank: campaignGoal.position }
                : null;
            })
            .filter((goal): goal is Goal => Boolean(goal));
          nextCampaignGoalsMap.set(campaign.id, orderedGoals);
        }
        setCampaignGoalsMap(nextCampaignGoalsMap);

        setGoals(goalsWithoutCampaign);
        setMonuments(monumentsData);
        setSkills(skillsData);
      } catch (err) {
        console.error("Error loading goals", err);
      } finally {
        setLoading(false);
      }
  }, [decorateGoal]);

  useEffect(() => {
    void refreshGoalsAndRoadmaps();
  }, [refreshGoalsAndRoadmaps]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleCreatorEntitySaved = (event: Event) => {
      const detail = (event as CustomEvent<CreatorEntitySavedEventDetail>).detail;
      const entityType = detail?.entityType;
      if (!entityType || !GOALS_PAGE_REFRESH_ENTITY_TYPES.has(entityType)) return;

      void refreshGoalsAndRoadmaps();
    };

    window.addEventListener("creator:entity-saved", handleCreatorEntitySaved);
    return () => {
      window.removeEventListener(
        "creator:entity-saved",
        handleCreatorEntitySaved,
      );
    };
  }, [refreshGoalsAndRoadmaps]);

  const filteredGoals = useMemo(() => {
    let data = goals.filter((g) => {
      const term = search.toLowerCase();
      if (!term) return true;
      const goalMatch = g.title.toLowerCase().includes(term);
      const projectMatch = g.projects.some((p) =>
        p.name.toLowerCase().includes(term)
      );
      return goalMatch || projectMatch;
    });
    if (energy !== "All") {
      data = data.filter((g) => g.energy === energy);
    }
    if (priority !== "All") {
      data = data.filter((g) => {
        const code = g.priorityCode?.toUpperCase() ?? "NO";
        return code === priority;
      });
    }
    if (monument !== "All") {
      data = data.filter((g) => g.monumentId === monument);
    }
    if (skill !== "All") {
      data = data.filter((g) => g.skills?.includes(skill));
    }
    const sorted = [...data];
    const hasFiniteGlobalRank = (goal: Goal) =>
      typeof goal.globalRank === "number" && Number.isFinite(goal.globalRank);
    const primarySort = (a: Goal, b: Goal) => {
      const aHas = hasFiniteGlobalRank(a);
      const bHas = hasFiniteGlobalRank(b);
      if (aHas && bHas) {
        return (a.globalRank as number) - (b.globalRank as number);
      }
      if (aHas !== bHas) {
        return aHas ? -1 : 1;
      }
      return 0;
    };
    sorted.sort((a, b) => {
      const weightDelta = primarySort(a, b);
      if (weightDelta !== 0) return weightDelta;
      switch (sort) {
        case "A→Z":
          return a.title.localeCompare(b.title);
        case "Due Soon": {
          const ad = a.dueDate ? Date.parse(a.dueDate) : Infinity;
          const bd = b.dueDate ? Date.parse(b.dueDate) : Infinity;
          return ad - bd;
        }
        case "Progress":
          return b.progress - a.progress;
        case "Recently Updated":
          return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        case "Weight":
        default:
          return 0;
      }
    });
    return sorted;
  }, [goals, search, energy, priority, monument, skill, sort]);

  const goalStats = useMemo(() => {
    if (goals.length === 0) {
      return { total: 0, active: 0, completed: 0, momentum: 0, xp: 0 };
    }
    const total = goals.length;
    const active = goals.filter((g) => normalizeGoalStatus(g.status, g.active) === "ACTIVE").length;
    const completed = goals.filter((g) => normalizeGoalStatus(g.status, g.active) === "COMPLETED").length;
    const momentum = Math.round(
      goals.reduce((sum, g) => sum + g.progress, 0) / total
    );
    const xp = goals.reduce(
      (sum, goal) => sum + goal.progress + goal.projects.length * 20,
      0
    );
    return { total, active, completed, momentum, xp };
  }, [goals]);

  useEffect(() => {
    setVisibleGoalCount(GOAL_BATCH_SIZE);
  }, [search, energy, priority, monument, skill, sort]);

  const visibleGoals = useMemo(
    () => filteredGoals.slice(0, visibleGoalCount),
    [filteredGoals, visibleGoalCount]
  );

  const handleBoost = async (goal: Goal) => {
    const supabase = getSupabaseBrowser();
    if (!supabase) return;
    const newBoost = (goal.weightBoost ?? 0) + 250;
    const updatedGoal = decorateGoal(
      {
        ...goal,
        weightBoost: newBoost,
      },
      undefined
    );
    setGoals((gs) => gs.map((g) => (g.id === goal.id ? updatedGoal : g)));
    await supabase
      .from("goals")
      .update({ weight_boost: newBoost, weight: updatedGoal.weight })
      .eq("id", goal.id);
  };

  const handleGoalGridCardOpen = useCallback(
    (goal: Goal) => {
      const monumentId = goal.monumentId?.trim();
      if (!monumentId) {
        console.warn("Goal Grid item has no monument id.", {
          goalId: goal.id,
        });
        return;
      }

      router.push(`/monuments/${monumentId}`);
    },
    [router]
  );

  const handleGoalLimitReached = useCallback(() => {
    setSaveDisabled(true);
    setPaywallOpen(true);
  }, []);

  const handlePaywallOpenChange = useCallback((next: boolean) => {
    setPaywallOpen(next);
    if (!next) {
      setSaveDisabled(false);
    }
  }, []);

  const handlePaywallCta = useCallback(() => {
    void router.push("/settings/billing");
  }, [router]);

  const addGoal = async (_goal: Goal, _context: GoalUpdateContext) => {
    const supabase = getSupabaseBrowser();
    if (!supabase) {
      // Optimistic local add if Supabase client is unavailable
      setGoals((g) => [decorateGoal(_goal), ...g]);
      return;
    }

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        // Not authenticated; keep optimistic state
        setGoals((g) => [decorateGoal(_goal), ...g]);
        return;
      }

      // Use monument emoji if goal doesn't have one
      let goalEmoji = _goal.emoji;
      if (!goalEmoji && _goal.monumentId) {
        goalEmoji = getMonumentEmoji(_goal.monumentId);
      }

      // Insert the goal first
      const priorityDb = priorityToDbValue(_goal.priority);
      const energyDb = energyToDbValue(_goal.energy);
      const statusDb = normalizeGoalStatus(_goal.status, _goal.active);

      const performInsert = (includeCodeColumns: boolean) => {
        const payload = {
          user_id: user.id,
          name: _goal.title.trim(),
          active: _goal.active,
          status: statusDb,
          why: _goal.why ?? null,
          monument_id: _goal.monumentId || null,
          circle_id: _goal.circleId || null,
          area_id: _goal.circleId ? null : _goal.areaId || null,
          roadmap_id: _goal.roadmapId || null,
          due_date: _goal.dueDate ?? null,
          emoji: goalEmoji || undefined,
          ...(includeCodeColumns
            ? {
                priority_code: priorityDb,
                energy_code: energyDb,
              }
            : {
                priority: priorityDb,
                energy: energyDb,
              }),
        };
        console.log("[ADD GOAL FINAL INSERT PAYLOAD]", {
          fullPayload: payload,
          priority: "priority" in payload ? payload.priority : undefined,
          priority_code:
            "priority_code" in payload ? payload.priority_code : undefined,
          priority_type:
            "priority" in payload ? typeof payload.priority : "undefined",
          priority_code_type:
            "priority_code" in payload
              ? typeof payload.priority_code
              : "undefined",
        });
        return supabase
          .from("goals")
          .insert(payload)
          .select(
            "id, created_at, weight, weight_boost, monument_id, circle_id, area_id, roadmap_id, due_date, priority_rank"
          )
          .single();
      };

      let insertResult = await performInsert(true);
      if (
        insertResult.error &&
        isGoalCodeColumnMissingError(insertResult.error)
      ) {
        console.warn(
          "Goal code columns missing during insert, retrying without them."
        );
        insertResult = await performInsert(false);
      }

      const { data: inserted, error: insertErr } = insertResult;

      if (insertErr || !inserted) {
        console.error("Error inserting goal:", insertErr);
        // Fallback to local state to avoid user losing input
        setGoals((g) => [decorateGoal(_goal), ...g]);
        return;
      }

      const newGoalId = inserted.id;
      const savedBase: Goal = {
        ..._goal,
        id: newGoalId,
        createdAt: inserted.created_at ?? _goal.createdAt,
        monumentId: inserted.monument_id ?? _goal.monumentId ?? null,
        circleId: inserted.circle_id ?? _goal.circleId ?? null,
        areaId: inserted.area_id ?? _goal.areaId ?? null,
        roadmapId: inserted.roadmap_id ?? _goal.roadmapId ?? null,
        dueDate: inserted.due_date ?? _goal.dueDate,
        weight: inserted.weight ?? _goal.weight,
        weightBoost: inserted.weight_boost ?? _goal.weightBoost,
        priorityRank:
          typeof inserted.priority_rank === "number" &&
          Number.isFinite(inserted.priority_rank) &&
          inserted.priority_rank > 0
            ? inserted.priority_rank
            : _goal.priorityRank,
      };

      if (savedBase.roadmapId) {
        await ensureGoalRoadmapPriorityRank({
          supabase,
          goalId: newGoalId,
          roadmapId: savedBase.roadmapId,
        });

        const { data: rankedGoal } = await supabase
          .from("goals")
          .select("priority_rank")
          .eq("id", newGoalId)
          .maybeSingle();

        if (
          typeof rankedGoal?.priority_rank === "number" &&
          Number.isFinite(rankedGoal.priority_rank) &&
          rankedGoal.priority_rank > 0
        ) {
          savedBase.priorityRank = rankedGoal.priority_rank;
        }
      }

      const campaignId =
        typeof _context?.campaignId === "string" &&
        _context.campaignId.trim().length > 0
          ? _context.campaignId
          : null;
      let linkedToCampaign = false;
      if (campaignId) {
        try {
          const { data: campaignGoalRows, error: campaignGoalError } =
            await supabase
              .from("campaign_goals")
              .select("position")
              .eq("user_id", user.id)
              .eq("campaign_id", campaignId)
              .order("position", { ascending: false })
              .limit(1);

          if (campaignGoalError) {
            throw campaignGoalError;
          }

          const lastPosition = Number(campaignGoalRows?.[0]?.position ?? 0);
          const nextPosition =
            Number.isFinite(lastPosition) && lastPosition > 0
              ? lastPosition + 1
              : 1;

          await addGoalToCampaign(user.id, {
            campaignId,
            goalId: newGoalId,
            position: nextPosition,
          });
          linkedToCampaign = true;
        } catch (error) {
          console.error("Error linking goal to campaign:", error);
        }
      }

      const saved: Goal = decorateGoal(savedBase);

      const recalcGoalRanks = async (extraGoals: Goal[] = []) => {
        const goalsById = new Map<string, Goal>();
        goals.forEach((goal) => goalsById.set(goal.id, goal));
        extraGoals.forEach((goal) => goalsById.set(goal.id, goal));

        const goalsToRecompute = Array.from(goalsById.values());
        if (goalsToRecompute.length === 0) {
          return;
        }

        const recomputedGoals = goalsToRecompute.map((goal) => ({
          ...goal,
          weight: computeGoalWeight(goal),
        }));

        const weightUpdates = recomputedGoals.map((goal) => ({
          id: goal.id,
          weight: goal.weight ?? 0,
        }));

        try {
          await persistGoalWeights(supabase, weightUpdates);
          await ensureGoalGlobalPriorityOrder({
            supabase,
            goalId: newGoalId,
          });
          const { error: goalRankError } = await supabase.rpc(
            "recalculate_goal_global_rank"
          );
          if (goalRankError) {
            console.error(
              "Failed to recalculate goal global rank",
              goalRankError
            );
          }
          const { error: projectRankError } = await supabase.rpc(
            "recalculate_project_global_rank"
          );
          if (projectRankError) {
            console.error(
              "Failed to recalculate project global rank",
              projectRankError
            );
          }
          const weightMap = new Map(
            recomputedGoals.map((goal) => [goal.id, goal.weight ?? 0])
          );
          setGoals((prev) =>
            prev.map((goal) =>
              weightMap.has(goal.id)
                ? { ...goal, weight: weightMap.get(goal.id) }
                : goal
            )
          );
        } catch (error) {
          console.error(
            "Error recalculating goal weights and ranks after create:",
            error
          );
        }
      };

      // If there are any projects/tasks in context, sync them now
      if (_context) {
        await syncProjectsAndTasks(supabase, user.id, newGoalId, _context);
      }

      await recalcGoalRanks([saved]);

      // Reflect the saved goal in local state with the server id
      if (linkedToCampaign) {
        await refreshGoalsAndRoadmaps();
      } else {
        setGoals((g) => [saved, ...g]);
      }
    } catch (err) {
      if (err instanceof LimitReachedError) {
        console.warn("Goal limit reached during create:", err.limitCode);
        setGoals((g) => [decorateGoal(_goal), ...g]);
        return { limitCode: err.limitCode };
      }

      console.error("Unexpected error creating goal:", err);
      // Keep optimistic add to avoid losing user input
      setGoals((g) => [decorateGoal(_goal), ...g]);
    }
  };

  const updateGoal = (goal: Goal) =>
    setGoals((gs) =>
      gs.map((g) => (g.id === goal.id ? decorateGoal(goal) : g))
    );

  const handleEdit = (goal: Goal) => {
    setEditing(goal);
    setDrawer(true);
    router.push(`/goals?edit=${goal.id}`);
  };

  const handleToggleActive = async (goal: Goal) => {
    const supabase = getSupabaseBrowser();
    if (!supabase) return;
    const currentStatus = normalizeGoalStatus(goal.status, goal.active);
    if (currentStatus === "COMPLETED") return;
    const status: Goal["status"] =
      currentStatus === "ACTIVE" ? "PAUSED" : "ACTIVE";
    const nextActive = status === "ACTIVE";
    const { error: updateError } = await supabase
      .from("goals")
      .update({ active: nextActive, status })
      .eq("id", goal.id);
    if (updateError) {
      console.error("Failed to update goal active status", updateError);
      return;
    }
    if (nextActive) {
      await ensureGoalGlobalPriorityOrder({
        supabase,
        goalId: goal.id,
      });
    }
    const { error: goalRankError } = await supabase.rpc(
      "recalculate_goal_global_rank"
    );
    if (goalRankError) {
      console.error("Failed to recalculate goal global rank", goalRankError);
    }
    const { error: projectRankError } = await supabase.rpc(
      "recalculate_project_global_rank"
    );
    if (projectRankError) {
      console.error(
        "Failed to recalculate project global rank",
        projectRankError
      );
    }
    updateGoal({ ...goal, active: nextActive, status });
  };

  const recordGoalCompletionEvent = async (
    goalId: string,
    completedAt: string
  ) => {
    try {
      const response = await fetch("/api/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: "GOAL",
          sourceId: goalId,
          completedAt,
          wasScheduled: false,
        }),
      });
      if (!response.ok) {
        console.error("Failed to record goal completion", await response.text());
      }
    } catch (error) {
      console.error("Failed to record goal completion", error);
    }
  };

  const handleManualGoalComplete = async (goal: Goal) => {
    if (manualGoalCompletionPendingRef.current.has(goal.id)) return false;
    manualGoalCompletionPendingRef.current.add(goal.id);
    if (goal.projects.some((project) => !isGoalProjectCompleted(project))) {
      void hapticErrorPattern();
      manualGoalCompletionPendingRef.current.delete(goal.id);
      return;
    }

    const supabase = getSupabaseBrowser();
    if (!supabase) {
      manualGoalCompletionPendingRef.current.delete(goal.id);
      return false;
    }
    const completedAt = new Date().toISOString();
    const completedGoal = {
      ...goal,
      active: false,
      status: "COMPLETED",
      progress: 100,
    } as Goal;
    updateGoal(completedGoal);

    try {
      let query = supabase
        .from("goals")
        .update({ status: "COMPLETED", active: false })
        .eq("id", goal.id);

      if (userId) {
        query = query.eq("user_id", userId);
      }

      const { error } = await query;
      if (error) throw error;

      await recordGoalCompletionEvent(goal.id, completedAt);
      void hapticLevelUp();
      return true;
    } catch (error) {
      updateGoal(goal);
      console.error("Failed to complete goal", error);
      return false;
    } finally {
      manualGoalCompletionPendingRef.current.delete(goal.id);
    }
  };

  const handleManualGoalUndo = async (goal: Goal) => {
    if (manualGoalCompletionPendingRef.current.has(goal.id)) return false;
    manualGoalCompletionPendingRef.current.add(goal.id);
    const supabase = getSupabaseBrowser();
    if (!supabase) {
      manualGoalCompletionPendingRef.current.delete(goal.id);
      return false;
    }
    const reopenedGoal = {
      ...goal,
      active: true,
      status: "ACTIVE",
      progress: goal.projects.length
        ? Math.round(
            (goal.projects.filter(isGoalProjectCompleted).length /
              goal.projects.length) *
              100
          )
        : 0,
    } as Goal;
    updateGoal(reopenedGoal);
    try {
      let query = supabase
        .from("goals")
        .update({ status: "ACTIVE", active: true })
        .eq("id", goal.id);
      if (userId) query = query.eq("user_id", userId);
      const { error } = await query;
      if (error) throw error;
      const response = await fetch("/api/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "undo", sourceType: "GOAL", sourceId: goal.id }),
      });
      if (!response.ok) throw new Error("Goal completion undo was rejected");
      return true;
    } catch (error) {
      updateGoal(goal);
      try {
        await supabase
          .from("goals")
          .update({ status: "COMPLETED", active: false } as never)
          .eq("id", goal.id);
      } catch (rollbackError) {
        console.error("Failed to restore goal after undo failure", rollbackError);
      }
      console.error("Failed to undo goal completion", error);
      return false;
    } finally {
      manualGoalCompletionPendingRef.current.delete(goal.id);
    }
  };

  const handleDelete = async (goal: Goal) => {
    if (!userId) return;

    const shouldProceed =
      typeof window === "undefined" ||
      window.confirm(
        "Deleting this goal will also delete any related projects and tasks. Are you sure?"
      );

    if (!shouldProceed) {
      return;
    }

    const supabase = getSupabaseBrowser();
    if (!supabase) return;

    try {
      const { data: projectRows, error: projectFetchError } = await supabase
        .from("projects")
        .select("id")
        .eq("user_id", userId)
        .eq("goal_id", goal.id);

      if (projectFetchError) {
        throw projectFetchError;
      }

      const projectIds = projectRows?.map((project) => project.id) ?? [];

      if (projectIds.length > 0) {
        const { error: deleteTasksError } = await supabase
          .from("tasks")
          .delete()
          .eq("user_id", userId)
          .in("project_id", projectIds);

        if (deleteTasksError) {
          throw deleteTasksError;
        }

        const { error: deleteProjectSkillsError } = await supabase
          .from("project_skills")
          .delete()
          .in("project_id", projectIds);

        if (deleteProjectSkillsError) {
          throw deleteProjectSkillsError;
        }

        const { error: deleteProjectsError } = await supabase
          .from("projects")
          .delete()
          .in("id", projectIds);

        if (deleteProjectsError) {
          throw deleteProjectsError;
        }
      }

      const { error: deleteGoalError } = await supabase
        .from("goals")
        .delete()
        .eq("id", goal.id);

      if (deleteGoalError) {
        throw deleteGoalError;
      }

      setGoals((gs) => gs.filter((g) => g.id !== goal.id));

      if (editing?.id === goal.id) {
        setEditing(null);
        setDrawer(false);
        router.replace("/goals");
      }
    } catch (err) {
      console.error("Error deleting goal:", err);
    }
  };

  return (
    <ProtectedRoute>
      <div className="app-goals-bg relative min-h-screen overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-gradient-to-b from-[#12040b] via-[#080304] to-[#010000]" />
          <div className="absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-rose-600/35 blur-[200px]" />
          <div className="absolute bottom-0 right-0 h-[460px] w-[460px] translate-x-1/4 rounded-full bg-red-500/25 blur-[220px]" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(255,80,80,0.12),_transparent_55%)] opacity-60" />
        </div>
        <div className="relative mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pb-24 pt-10 sm:px-6 lg:px-8">
          <GoalsHeader
            stats={goalStats}
            onCreate={() => {
              setEditing(null);
              setDrawerInitialRoadmapId(null);
              setDrawerInitialCampaignId(null);
              setDrawerInitialAreaId(null);
              setDrawerInitialCircleId(null);
              setDrawerInitialMonumentId(null);
              setDrawer(true);
            }}
          />
          <GoalsUtilityBar
            search={search}
            onSearch={setSearch}
            energy={energy}
            onEnergy={setEnergy}
            priority={priority}
            onPriority={setPriority}
            sort={sort}
            onSort={setSort}
            monuments={monuments}
            monument={monument}
            onMonument={setMonument}
            skills={skills}
            skill={skill}
            onSkill={setSkill}
          />
          {loading ? (
            <div className="app-panel rounded-[32px] p-8 backdrop-blur">
              <LoadingSkeleton />
            </div>
          ) : filteredGoals.length === 0 && campaignCards.length === 0 ? (
            <div className="app-panel rounded-[32px] border-dashed p-10 text-center backdrop-blur">
              <EmptyState
                onCreate={() => {
                  setEditing(null);
                  setDrawerInitialRoadmapId(null);
                  setDrawerInitialCampaignId(null);
                  setDrawerInitialAreaId(null);
                  setDrawerInitialCircleId(null);
                  setDrawerInitialMonumentId(null);
                  setDrawer(true);
                }}
              />
            </div>
          ) : (
            <div className="relative">
              {(visibleGoals.length > 0 || campaignCards.length > 0) && (
                <div className="pointer-events-none absolute -top-8 right-4 flex items-center gap-2 text-[11px] uppercase tracking-[0.3em] text-[var(--muted)] sm:hidden">
                  Swipe to browse
                  <ArrowRight className="h-3 w-3" />
                </div>
              )}
              <div className="grid auto-cols-[minmax(280px,1fr)] grid-flow-col gap-6 overflow-x-auto pb-6 snap-x snap-mandatory sm:auto-cols-auto sm:grid-cols-2 sm:grid-flow-row sm:overflow-visible sm:pb-0 sm:snap-none xl:grid-cols-3">
                {campaignCards.map((campaign) => {
                  const campaignGoals = campaignGoalsMap.get(campaign.id) ?? [];
                  const campaignRoadmapAdapter: Roadmap = {
                    id: campaign.id,
                    title: campaign.name,
                    emoji: campaign.emoji,
                    monument_id: campaign.primary_monument_id,
                    circle_id: campaign.primary_circle_id,
                    area_id: campaign.primary_area_id,
                    goals: [],
                  };
                  return (
                    <div
                      key={campaign.id}
                      className="relative h-full snap-center sm:[scroll-snap-align:unset] mb-[22px] overflow-visible"
                    >
                      <CampaignCard
                        roadmap={campaignRoadmapAdapter}
                        goalCount={campaignGoals.length}
                        goals={campaignGoals}
                        onRoadmapOrderSaved={refreshGoalsAndRoadmaps}
                        onGoalManualComplete={handleManualGoalComplete}
                        onGoalEdit={handleEdit}
                        onGoalToggleActive={handleToggleActive}
                        onGoalDelete={handleDelete}
                        onCampaignDetailsSaved={refreshGoalsAndRoadmaps}
                        onAddGoal={() => {
                          setEditing(null);
                          setDrawerInitialRoadmapId(campaign.roadmap_id);
                          setDrawerInitialCampaignId(campaign.id);
                          setDrawerInitialAreaId(campaign.primary_area_id);
                          setDrawerInitialCircleId(campaign.primary_circle_id);
                          setDrawerInitialMonumentId(campaign.primary_monument_id);
                          setDrawer(true);
                        }}
                      />
                    </div>
                  );
                })}
                {visibleGoals.map((goal) => (
                  <div
                    key={goal.id}
                    className="relative h-full snap-center sm:[scroll-snap-align:unset] mb-[22px] overflow-visible"
                  >
                    <GoalCard
                      goal={goal}
                      onEdit={() => handleEdit(goal)}
                      onToggleActive={() => handleToggleActive(goal)}
                      onDelete={() => handleDelete(goal)}
                      onBoost={() => handleBoost(goal)}
                      onCardClick={() => handleGoalGridCardOpen(goal)}
                      onManualComplete={handleManualGoalComplete}
                      onManualUndo={handleManualGoalUndo}
                      onProjectUpdated={(projectId, updates) =>
                        handleProjectUpdated(goal.id, projectId, updates)
                      }
                      onProjectDeleted={(projectId) =>
                        handleProjectDeleted(goal.id, projectId)
                      }
                    />
                  </div>
                ))}
              </div>
              {filteredGoals.length > visibleGoalCount && (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleGoalCount((prev) =>
                        Math.min(filteredGoals.length, prev + GOAL_BATCH_SIZE)
                      )
                    }
                    className="app-button rounded-full px-6 py-2 text-xs font-semibold uppercase tracking-[0.3em] transition"
                  >
                    See more goals
                  </button>
                </div>
              )}
              {roadmapsWithItems.length > 0 ? (
                <div className="mt-8 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-lg font-semibold text-[var(--text)]">
                      Campaign Roadmap Preview
                    </h2>
                    <p className="text-sm text-[var(--muted)]">
                      Temporary mixed roadmap reader. Legacy roadmap cards are still active above.
                    </p>
                  </div>
                  <div className="grid gap-4 xl:grid-cols-2">
                    {roadmapsWithItems.map((roadmap) => (
                      <MixedRoadmapCard
                        key={roadmap.id}
                        roadmap={roadmap}
                        variant="default"
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
        <GoalDrawer
          open={drawer}
          onClose={() => {
            setDrawer(false);
            setEditing(null);
            setDrawerInitialRoadmapId(null);
            setDrawerInitialCampaignId(null);
            setDrawerInitialAreaId(null);
            setDrawerInitialCircleId(null);
            setDrawerInitialMonumentId(null);
            router.replace("/goals");
          }}
          onAdd={addGoal}
          initialGoal={editing}
          initialAreaId={drawerInitialAreaId}
          initialCircleId={drawerInitialCircleId}
          initialMonumentId={drawerInitialMonumentId}
          initialRoadmapId={drawerInitialRoadmapId}
          initialCampaignId={drawerInitialCampaignId}
          monuments={monuments}
          onUpdate={async (goal, context) => {
            const supabase = getSupabaseBrowser();
            if (supabase) {
              try {
                await persistGoalUpdate({
                  supabase,
                  goal,
                  context,
                  userId,
                  onUserResolved: setUserId,
                });
                if (normalizeGoalStatus(goal.status, goal.active) === "COMPLETED") {
                  await recordGoalCompletionEvent(
                    goal.id,
                    new Date().toISOString()
                  );
                }
                updateGoal(goal);
              } catch (err) {
                if (err instanceof LimitReachedError) {
                  return { limitCode: err.limitCode };
                }

                console.error("Unexpected error updating goal:", err);
              }
            }
          }}
          onGoalLimitReached={handleGoalLimitReached}
          onDelete={handleDelete}
          saveDisabled={saveDisabled}
        />
        <RoadmapDrawer
          open={roadmapDrawer}
          onClose={() => {
            setRoadmapDrawer(false);
            setSelectedRoadmap(null);
          }}
          roadmap={selectedRoadmap}
          goals={[]}
          onAddGoal={() => {
            if (!selectedRoadmap) return;
            setRoadmapDrawer(false);
            setEditing(null);
            setDrawerInitialRoadmapId(selectedRoadmap.id);
            setDrawerInitialCampaignId(null);
            setDrawerInitialAreaId(selectedRoadmap.area_id ?? null);
            setDrawerInitialCircleId(selectedRoadmap.circle_id ?? null);
            setDrawerInitialMonumentId(selectedRoadmap.monument_id ?? null);
            setDrawer(true);
          }}
          onGoalEdit={(goal) => {
            setEditing(goal);
            setDrawer(true);
            setRoadmapDrawer(false);
            router.push(`/goals?edit=${goal.id}`);
          }}
          onGoalToggleActive={handleToggleActive}
          onGoalDelete={handleDelete}
          onProjectUpdated={handleProjectUpdated}
          onProjectDeleted={handleProjectDeleted}
        />
        <PaywallModal
          open={paywallOpen}
          onOpenChange={handlePaywallOpenChange}
          title="You’ve reached 5 active goals"
          description="Free includes up to 5 active goals. CREATOR Pro removes the goal limit."
          featureList={GOAL_PAYWALL_FEATURES}
          ctaLabel="Upgrade to CREATOR Pro"
          onCta={handlePaywallCta}
          secondaryLabel="Maybe later"
        />
      </div>
    </ProtectedRoute>
  );
}
