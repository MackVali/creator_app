import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import {
  DEFAULT_HABIT_DURATION_MIN,
  normalizeHabitType,
  type HabitScheduleItem,
} from "@/lib/scheduler/habits";
import { PROJECT_PRIORITY_WEIGHT } from "@/lib/scheduler/config";
import { DEFAULT_PROJECT_DURATION_MIN } from "@/lib/scheduler/projects";
import { resolveCanonicalScheduleAreaId } from "@/lib/schedule/canonicalArea";
import {
  resolveHabitNextDueAt,
  resolveProjectNextDueAt,
} from "@/lib/schedule/fabDue";
import { normalizeTimeZone } from "@/lib/scheduler/timezone";

const PAGE_SIZE = 25;
const SORT_OPTIONS = [
  "recent",
  "alphabetical",
  "priority",
  "global_rank",
  "scheduled",
  "due",
] as const;
type SearchSortMode = (typeof SORT_OPTIONS)[number];

type SearchResult = {
  id: string;
  name: string;
  type: "PROJECT" | "TASK" | "HABIT";
  nextScheduledAt: string | null;
  scheduleInstanceId: string | null;
  durationMinutes: number | null;
  nextDueAt: string | null;
  completedAt: string | null;
  isCompleted: boolean;
  global_rank?: number | null;
  globalOrder?: number | null;
  habitType?: string | null;
  goalId?: string | null;
  goalName?: string | null;
  energy?: string | null;
  priority?: string | null;
  priority_label?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  currentStreakDays?: number | null;
  skillId?: string | null;
  skill_id?: string | null;
  skillIds?: string[];
  areaId?: string | null;
  monumentId?: string | null;
  monument_id?: string | null;
  goalMonumentId?: string | null;
};

type ProjectSearchRecord = {
  id: string;
  name?: string | null;
  duration_min?: number | null;
  completed_at?: string | null;
  global_rank?: number | null;
  goal_id?: string | null;
  energy?: string | null;
  priority?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  due_date?: string | null;
};

type HabitSearchRecord = {
  id: string;
  name?: string | null;
  memo_capture_config?: HabitScheduleItem["memoCaptureConfig"];
  duration_minutes?: number | null;
  habit_type?: string | null;
  window_id?: string | null;
  energy?: string | null;
  recurrence?: string | null;
  recurrence_days?: number[] | null;
  recurrence_mode?: string | null;
  anchor_type?: string | null;
  anchor_value?: string | null;
  anchor_start_date?: string | null;
  skill_id?: string | null;
  goal_id?: string | null;
  completion_target?: number | null;
  last_completed_at?: string | null;
  current_streak_days?: number | null;
  global_order?: number | null;
  longest_streak_days?: number | null;
  location_context_id?: string | null;
  daylight_preference?: string | null;
  window_edge_preference?: string | null;
  next_due_override?: string | null;
  fixed_start_local?: string | null;
  fixed_end_local?: string | null;
  fixed_timezone?: string | null;
  window?: {
    id?: string | null;
    label?: string | null;
    energy?: string | null;
    start_local?: string | null;
    end_local?: string | null;
    days?: number[] | null;
    location_context_id?: string | null;
  } | null;
  updated_at?: string | null;
  created_at?: string | null;
};

type TaskSearchRecord = {
  id: string;
  name?: string | null;
  duration_min?: number | null;
  completed_at?: string | null;
  goal_id?: string | null;
  project_id?: string | null;
  skill_id?: string | null;
  energy?: string | null;
  priority?: string | null;
  stage?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
};

type ProjectSkillRow = {
  project_id: string | null;
  skill_id: string | null;
};

type SkillMonumentRecord = {
  id: string;
  monument_id?: string | null;
};

type AreaSkillRow = {
  area_id: string | null;
  skill_id: string | null;
};

type ScheduleInstanceRow = {
  id: string;
  source_id: string;
  source_type: "PROJECT" | "TASK" | "HABIT";
  start_utc: string | null;
  duration_min: number | null;
};

type CursorPayload = {
  lastType: "PROJECT" | "TASK" | "HABIT";
  lastId: string;
  sortMode: SearchSortMode;
};

function normalizeQuery(value: string | null): string {
  if (!value) return "";
  return value.trim();
}

function normalizeSortMode(value: string | null): SearchSortMode {
  if (typeof value !== "string") return "recent";
  const normalized = value.toLowerCase();
  return (SORT_OPTIONS.includes(normalized as SearchSortMode)
    ? (normalized as SearchSortMode)
    : "recent");
}

function parseCursor(
  searchParams: URLSearchParams,
  sortMode: SearchSortMode
): CursorPayload | null {
  const raw = searchParams.get("cursorStartUtc");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        (parsed.lastType === "PROJECT" ||
          parsed.lastType === "TASK" ||
          parsed.lastType === "HABIT") &&
        typeof parsed.lastId === "string" &&
        parsed.lastId.length > 0 &&
        parsed.sortMode === sortMode
      ) {
        return {
          lastType: parsed.lastType,
          lastId: parsed.lastId,
          sortMode,
        };
      }
    } catch {
      // Fall through to fallback parsing
    }
  }
  const fallbackType = searchParams.get("cursorSourceType");
  const fallbackId = searchParams.get("cursorSourceId");
  if (
    (fallbackType === "PROJECT" ||
      fallbackType === "TASK" ||
      fallbackType === "HABIT") &&
    typeof fallbackId === "string" &&
    fallbackId.length > 0
  ) {
    return {
      lastType: fallbackType,
      lastId: fallbackId,
      sortMode,
    };
  }
  return null;
}

function buildCursorPayload(payload: CursorPayload): string {
  return JSON.stringify(payload);
}

function getRecencyTimestamp(record: SearchResult): number {
  const candidates = [
    record.updatedAt,
    record.updated_at,
    record.completedAt,
    record.nextScheduledAt,
  ];
  for (const candidate of candidates) {
    if (candidate) {
      const parsed = Date.parse(candidate);
      if (!Number.isNaN(parsed)) {
        return parsed;
      }
    }
  }
  return Number.NEGATIVE_INFINITY;
}

function normalizeGlobalRank(value?: number | null): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return Number.POSITIVE_INFINITY;
}

async function resolveProfileTimeZone(
  client: { from: (table: string) => unknown },
  userId: string
): Promise<string | null> {
  try {
    const query = client.from("profiles") as {
      select?: (columns: string) => unknown;
    };
    const selected = query.select?.("timezone") as
      | {
          eq?: (column: string, value: string) => unknown;
        }
      | undefined;
    const filtered = selected?.eq?.("user_id", userId) as
      | {
          maybeSingle?: () => Promise<{
            data: { timezone?: unknown } | null;
            error: unknown;
          }>;
        }
      | undefined;
    const response = await filtered?.maybeSingle?.();
    if (!response || response.error) return null;
    const timezone = response.data?.timezone;
    return typeof timezone === "string" && timezone.trim()
      ? timezone.trim()
      : null;
  } catch {
    return null;
  }
}

function normalizePositiveDuration(
  value: number | null | undefined,
  fallback: number
): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function getPriorityWeight(record: SearchResult): number {
  if (record.type === "HABIT") {
    return -1;
  }
  const label = record.priority ?? record.priority_label ?? "";
  if (!label) {
    return 0;
  }
  const trimmed = label.trim();
  const direct = PROJECT_PRIORITY_WEIGHT[trimmed as keyof typeof PROJECT_PRIORITY_WEIGHT];
  if (direct !== undefined) {
    return direct;
  }
  const upperMatch = Object.entries(PROJECT_PRIORITY_WEIGHT).find(
    ([key]) => key.toUpperCase() === trimmed.toUpperCase()
  );
  if (upperMatch) {
    return upperMatch[1];
  }
  return 0;
}

function compareByNameTypeId(a: SearchResult, b: SearchResult): number {
  const nameCompare = a.name.localeCompare(b.name);
  if (nameCompare !== 0) return nameCompare;
  if (a.type !== b.type) {
    return a.type.localeCompare(b.type);
  }
  return a.id.localeCompare(b.id);
}

function sortResults(results: SearchResult[], sortMode: SearchSortMode): SearchResult[] {
  return [...results].sort((a, b) => {
    switch (sortMode) {
      case "alphabetical": {
        return compareByNameTypeId(a, b);
      }
      case "global_rank": {
        const rankDiff = normalizeGlobalRank(a.global_rank) - normalizeGlobalRank(b.global_rank);
        if (rankDiff !== 0) return rankDiff;
        return compareByNameTypeId(a, b);
      }
      case "priority": {
        const weightDiff = getPriorityWeight(b) - getPriorityWeight(a);
        if (weightDiff !== 0) return weightDiff;
        if (a.type !== b.type) {
          return a.type.localeCompare(b.type);
        }
        return compareByNameTypeId(a, b);
      }
      case "scheduled": {
        const aHas = typeof a.nextScheduledAt === "string" && a.nextScheduledAt.length > 0;
        const bHas = typeof b.nextScheduledAt === "string" && b.nextScheduledAt.length > 0;
        if (aHas !== bHas) {
          return aHas ? -1 : 1;
        }
        const aScheduled = a.nextScheduledAt;
        const bScheduled = b.nextScheduledAt;
        if (aScheduled && bScheduled && aScheduled !== bScheduled) {
          return aScheduled < bScheduled ? -1 : 1;
        }
        return compareByNameTypeId(a, b);
      }
      case "due": {
        const aIsHabit = a.type === "HABIT";
        const bIsHabit = b.type === "HABIT";

        if (aIsHabit !== bIsHabit) {
          return aIsHabit ? -1 : 1;
        }

        if (aIsHabit && bIsHabit) {
          const normalizeHabitOrder = (value?: number | null) =>
            typeof value === "number" && Number.isFinite(value) && value > 0
              ? value
              : Number.POSITIVE_INFINITY;

          const orderDiff =
            normalizeHabitOrder(a.globalOrder) -
            normalizeHabitOrder(b.globalOrder);

          if (orderDiff !== 0) {
            return orderDiff;
          }
        }

        const aDue = a.nextDueAt;
        const bDue = b.nextDueAt;
        if (aDue && bDue && aDue !== bDue) {
          return aDue < bDue ? -1 : 1;
        }

        return compareByNameTypeId(a, b);
      }
      case "recent":
      default: {
        const diff = getRecencyTimestamp(b) - getRecencyTimestamp(a);
        if (diff !== 0) return diff;
        return compareByNameTypeId(a, b);
      }
    }
  });
}

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable" },
      { status: 500 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const sortMode = normalizeSortMode(searchParams.get("sort"));
  const query = normalizeQuery(searchParams.get("q"));
  const now = new Date();
  const profileTimeZone = await resolveProfileTimeZone(supabase, user.id);
  const timeZone = normalizeTimeZone(profileTimeZone ?? "America/Chicago");
  const likeQuery = query
    ? `%${query.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`
    : null;
  const cursor = parseCursor(searchParams, sortMode);

  let projectQuery = supabase
    .from("projects")
    .select(
      "id,name,duration_min,completed_at,global_rank,goal_id,energy,priority,updated_at,created_at,due_date"
    )
    .eq("user_id", user.id);
  let habitQuery = supabase
    .from("habits")
    .select(
      "id,name,memo_capture_config,duration_minutes,habit_type,window_id,energy,recurrence,recurrence_days,recurrence_mode,anchor_type,anchor_value,anchor_start_date,skill_id,goal_id,completion_target,last_completed_at,current_streak_days,global_order,longest_streak_days,location_context_id,daylight_preference,window_edge_preference,next_due_override,fixed_start_local,fixed_end_local,fixed_timezone,updated_at,created_at,window:windows(id,label,energy,start_local,end_local,days,location_context_id)"
    )
    .eq("user_id", user.id)
    .is("circle_id", null);
  let taskQuery = supabase
    .from("tasks")
    .select(
      "id,name,duration_min,completed_at,goal_id,project_id,skill_id,energy,priority,stage,updated_at,created_at"
    )
    .eq("user_id", user.id);
  if (likeQuery) {
    projectQuery = projectQuery.ilike("name", likeQuery);
    habitQuery = habitQuery.ilike("name", likeQuery);
    taskQuery = taskQuery.ilike("name", likeQuery);
  }

  const [projectResponse, habitResponse, taskResponse] = await Promise.all([
    projectQuery,
    habitQuery,
    taskQuery,
  ]);

  if (projectResponse.error) {
    console.error("FAB search projects error", projectResponse.error);
    return NextResponse.json(
      { error: "Unable to load projects" },
      { status: 500 }
    );
  }
  if (habitResponse.error) {
    console.error("FAB search habits error", habitResponse.error);
    return NextResponse.json(
      { error: "Unable to load habits" },
      { status: 500 }
    );
  }
  if (taskResponse.error) {
    console.error("FAB search tasks error", taskResponse.error);
    return NextResponse.json(
      { error: "Unable to load tasks" },
      { status: 500 }
    );
  }

  const projectData = (projectResponse.data ?? []) as ProjectSearchRecord[];
  const habitData = (habitResponse.data ?? []) as HabitSearchRecord[];
  const taskData = (taskResponse.data ?? []) as TaskSearchRecord[];

  if (projectData.length === 0 && habitData.length === 0 && taskData.length === 0) {
    return NextResponse.json({ results: [], nextCursor: null });
  }

  const projectIds = projectData
    .map((project) => project?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const habitIds = habitData
    .map((habit) => habit?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const taskIds = taskData
    .map((task) => task?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const allSourceIds = [...new Set([...projectIds, ...habitIds, ...taskIds])];

  const goalIds = new Set<string>();
  for (const project of projectData) {
    if (!project?.id) continue;
    const goalId = project.goal_id;
    if (goalId) {
      goalIds.add(goalId);
    }
  }
  const taskProjectIds = new Set<string>();
  for (const task of taskData) {
    if (task.goal_id) {
      goalIds.add(task.goal_id);
    }
    if (task.project_id) {
      taskProjectIds.add(task.project_id);
    }
  }

  const taskProjectGoalLookup = new Map<string, string | null>();
  if (taskProjectIds.size > 0) {
    const { data: taskProjectData, error: taskProjectError } = await supabase
      .from("projects")
      .select("id,goal_id")
      .eq("user_id", user.id)
      .in("id", Array.from(taskProjectIds));
    if (taskProjectError) {
      console.error("FAB search task project fallback error", taskProjectError);
    } else {
      for (const project of (taskProjectData ?? []) as Array<{
        id: string;
        goal_id: string | null;
      }>) {
        if (!project?.id) continue;
        taskProjectGoalLookup.set(project.id, project.goal_id ?? null);
        if (project.goal_id) {
          goalIds.add(project.goal_id);
        }
      }
    }
  }

  const goalLookup = new Map<string, string>();
  const goalMonumentLookup = new Map<string, string | null>();
  const goalAreaLookup = new Map<string, string | null>();
  const goalDueDateLookup = new Map<string, string | null>();
  if (goalIds.size > 0) {
    const { data: goalData, error: goalError } = await supabase
      .from("goals")
      .select("id,name,monument_id,area_id,due_date")
      .eq("user_id", user.id)
      .in("id", Array.from(goalIds));
    if (goalError) {
      console.error("FAB search goals error", goalError);
    } else {
      for (const goal of (goalData ?? []) as Array<{
        id: string;
        name: string | null;
        monument_id: string | null;
        area_id: string | null;
        due_date: string | null;
      }>) {
        if (!goal?.id) continue;
        if (typeof goal.name === "string") {
          goalLookup.set(goal.id, goal.name);
        }
        goalMonumentLookup.set(goal.id, goal.monument_id ?? null);
        goalAreaLookup.set(goal.id, goal.area_id ?? null);
        goalDueDateLookup.set(goal.id, goal.due_date ?? null);
      }
    }
  }

  const projectSkillIds = new Map<string, string[]>();
  if (projectIds.length > 0) {
    const { data: projectSkillData, error: projectSkillError } = await supabase
      .from("project_skills")
      .select("project_id,skill_id")
      .in("project_id", projectIds);
    if (projectSkillError) {
      console.error("FAB search project skills error", projectSkillError);
    } else {
      for (const row of (projectSkillData ?? []) as ProjectSkillRow[]) {
        const projectId = row.project_id;
        const skillId = row.skill_id;
        if (!projectId || !skillId) continue;
        const current = projectSkillIds.get(projectId) ?? [];
        if (!current.includes(skillId)) {
          current.push(skillId);
          projectSkillIds.set(projectId, current);
        }
      }
    }
  }

  const allSkillIds = new Set<string>();
  for (const ids of projectSkillIds.values()) {
    ids.forEach((id) => allSkillIds.add(id));
  }
  for (const habit of habitData) {
    if (habit?.skill_id) {
      allSkillIds.add(habit.skill_id);
    }
  }
  for (const task of taskData) {
    if (task?.skill_id) {
      allSkillIds.add(task.skill_id);
    }
  }

  const skillMonumentLookup = new Map<string, string | null>();
  if (allSkillIds.size > 0) {
    const { data: skillsData, error: skillsError } = await supabase
      .from("skills")
      .select("id,monument_id")
      .in("id", Array.from(allSkillIds));
    if (skillsError) {
      console.error("FAB search skills metadata error", skillsError);
    } else {
      for (const row of (skillsData ?? []) as SkillMonumentRecord[]) {
        if (!row?.id) continue;
        skillMonumentLookup.set(row.id, row.monument_id ?? null);
      }
    }
  }

  const areaBySkillId = new Map<string, string | null>();
  const habitSkillIds = Array.from(
    new Set(
      habitData
        .map((habit) => habit.skill_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );
  if (habitSkillIds.length > 0) {
    const { data: areaSkillData, error: areaSkillError } = await supabase
      .from("area_skills")
      .select("area_id,skill_id")
      .in("skill_id", habitSkillIds);
    if (areaSkillError) {
      console.error("FAB search habit area skills error", areaSkillError);
    } else {
      for (const row of (areaSkillData ?? []) as AreaSkillRow[]) {
        if (!row.skill_id || areaBySkillId.has(row.skill_id)) continue;
        areaBySkillId.set(row.skill_id, row.area_id ?? null);
      }
    }
  }

  const scheduleMap = new Map<string, ScheduleInstanceRow>();
  for (let offset = 0; offset < allSourceIds.length; offset += 100) {
    const sourceIds = allSourceIds.slice(offset, offset + 100);
    const scheduleNowDate = now;
    const scheduleNow = scheduleNowDate.toISOString();
    const scheduleLookback = new Date(
      scheduleNowDate.getTime() - 24 * 60 * 60 * 1000
    ).toISOString();
    const { data: scheduleRows, error: scheduleError } = await supabase
      .from("schedule_instances")
      .select("id,source_id,source_type,start_utc,duration_min")
      .eq("user_id", user.id)
      .in("source_type", ["PROJECT", "TASK", "HABIT"])
      .in("source_id", sourceIds)
      .eq("status", "scheduled")
      .gte("start_utc", scheduleLookback)
      .order("start_utc", { ascending: true });
    if (scheduleError) {
      console.error("FAB search schedule lookup failed", scheduleError);
      return NextResponse.json(
        { error: "Unable to load schedule metadata" },
        { status: 500 }
      );
    }
    for (const row of (scheduleRows ?? []) as ScheduleInstanceRow[]) {
      if (!row) continue;
      const { source_id: sourceId, source_type: sourceType } = row;
      if (!sourceId || !sourceType || !row.start_utc) continue;
      const key = `${sourceType}:${sourceId}`;
      const existing = scheduleMap.get(key);
      if (!existing?.start_utc) {
        scheduleMap.set(key, row);
        continue;
      }
      const rowIsUpcoming = row.start_utc >= scheduleNow;
      const existingIsUpcoming = existing.start_utc >= scheduleNow;
      if (existingIsUpcoming && rowIsUpcoming) {
        continue;
      }
      if (!existingIsUpcoming && rowIsUpcoming) {
        scheduleMap.set(key, row);
        continue;
      }
      if (
        !existingIsUpcoming &&
        !rowIsUpcoming &&
        row.start_utc > existing.start_utc
      ) {
        scheduleMap.set(key, row);
      }
    }
  }

  const results: SearchResult[] = [];
  for (const project of projectData) {
    if (!project?.id) continue;
    const scheduleKey = `PROJECT:${project.id}`;
    const schedule = scheduleMap.get(scheduleKey);
    const completedAt =
      typeof project.completed_at === "string" && project.completed_at.length > 0
        ? project.completed_at
        : null;
    const projectGoalId = project.goal_id ?? null;
    const projectGoalName = projectGoalId
      ? goalLookup.get(projectGoalId) ?? null
      : null;
    const projectGoalMonumentId = projectGoalId
      ? goalMonumentLookup.get(projectGoalId) ?? null
      : null;
    const projectAreaId = resolveCanonicalScheduleAreaId(
      { type: "PROJECT", goalId: projectGoalId },
      { goalAreaByGoalId: goalAreaLookup, areaBySkillId }
    );
    const projectSkills = projectSkillIds.get(project.id) ?? [];
    const projectPrimarySkillId = projectSkills[0] ?? null;
    const normalizedUpdated =
      typeof project.updated_at === "string" && project.updated_at.length > 0
        ? project.updated_at
        : typeof project.created_at === "string" &&
          project.created_at.length > 0
        ? project.created_at
        : null;
    const priorityValue = project.priority ?? null;
    const projectDurationMinutes = normalizePositiveDuration(
      project.duration_min,
      DEFAULT_PROJECT_DURATION_MIN
    );
    const nextDueAt = resolveProjectNextDueAt({
      project,
      goalDueDatesById: goalDueDateLookup,
      now,
      timeZone,
    });
    results.push({
      id: project.id,
      name: project.name?.trim() || "Untitled project",
      type: "PROJECT",
      nextScheduledAt: schedule?.start_utc ?? null,
      scheduleInstanceId: schedule?.id ?? null,
      durationMinutes:
        typeof schedule?.duration_min === "number" &&
        Number.isFinite(schedule.duration_min)
          ? schedule.duration_min
          : projectDurationMinutes,
      nextDueAt,
      completedAt,
      isCompleted: typeof completedAt === "string",
      global_rank: project.global_rank ?? null,
      goalId: projectGoalId,
      goalName: projectGoalName,
      energy: project.energy ?? null,
      priority: priorityValue,
      priority_label: priorityValue,
      updatedAt: normalizedUpdated,
      updated_at: normalizedUpdated,
      skillId: projectPrimarySkillId,
      skill_id: projectPrimarySkillId,
      skillIds: projectSkills,
      areaId: projectAreaId,
      goalMonumentId: projectGoalMonumentId,
      monumentId: projectGoalMonumentId,
      monument_id: projectGoalMonumentId,
    });
  }
  for (const task of taskData) {
    if (!task?.id) continue;
    const scheduleKey = `TASK:${task.id}`;
    const schedule = scheduleMap.get(scheduleKey);
    const completedAt =
      typeof task.completed_at === "string" && task.completed_at.length > 0
        ? task.completed_at
        : null;
    const taskGoalId = task.goal_id ?? taskProjectGoalLookup.get(task.project_id ?? "") ?? null;
    const taskGoalName = taskGoalId ? goalLookup.get(taskGoalId) ?? null : null;
    const taskGoalMonumentId = taskGoalId
      ? goalMonumentLookup.get(taskGoalId) ?? null
      : null;
    const taskSkillId = task.skill_id ?? null;
    const normalizedUpdated =
      typeof task.updated_at === "string" && task.updated_at.length > 0
        ? task.updated_at
        : typeof task.created_at === "string" && task.created_at.length > 0
        ? task.created_at
        : null;
    const taskDurationMinutes = normalizePositiveDuration(task.duration_min, 60);
    const taskAreaId = resolveCanonicalScheduleAreaId(
      {
        type: "TASK",
        goalId: task.goal_id ?? null,
        projectId: task.project_id ?? null,
      },
      {
        goalAreaByGoalId: goalAreaLookup,
        areaBySkillId,
        projectGoalIdByProjectId: taskProjectGoalLookup,
      }
    );
    results.push({
      id: task.id,
      name: task.name?.trim() || "Untitled task",
      type: "TASK",
      nextScheduledAt: schedule?.start_utc ?? null,
      scheduleInstanceId: schedule?.id ?? null,
      durationMinutes:
        typeof schedule?.duration_min === "number" &&
        Number.isFinite(schedule.duration_min)
          ? schedule.duration_min
          : taskDurationMinutes,
      nextDueAt: null,
      completedAt,
      isCompleted: typeof completedAt === "string",
      goalId: taskGoalId,
      goalName: taskGoalName,
      energy: task.energy ?? null,
      priority: task.priority ?? null,
      priority_label: task.priority ?? null,
      updatedAt: normalizedUpdated,
      updated_at: normalizedUpdated,
      skillId: taskSkillId,
      skill_id: taskSkillId,
      skillIds: taskSkillId ? [taskSkillId] : [],
      areaId: taskAreaId,
      goalMonumentId: taskGoalMonumentId,
      monumentId: taskGoalMonumentId,
      monument_id: taskGoalMonumentId,
    });
  }
  for (const habit of habitData) {
    if (!habit?.id) continue;
    const scheduleKey = `HABIT:${habit.id}`;
    const schedule = scheduleMap.get(scheduleKey);
    const normalizedUpdated =
      typeof habit.updated_at === "string" && habit.updated_at.length > 0
        ? habit.updated_at
        : typeof habit.created_at === "string" && habit.created_at.length > 0
        ? habit.created_at
        : null;
    const normalizedHabitType = normalizeHabitType(habit.habit_type);
    const habitDurationMinutes = normalizePositiveDuration(
      habit.duration_minutes,
      DEFAULT_HABIT_DURATION_MIN
    );
    const habitSkillId = habit.skill_id ?? null;
    const habitMonumentId = habitSkillId
      ? skillMonumentLookup.get(habitSkillId) ?? null
      : null;
    const habitAreaId = resolveCanonicalScheduleAreaId(
      { type: "HABIT", skillId: habitSkillId },
      { goalAreaByGoalId: goalAreaLookup, areaBySkillId }
    );
    const habitLastScheduledStart = schedule?.start_utc
      ? new Date(schedule.start_utc)
      : null;
    const nextDueAt = resolveHabitNextDueAt({
      habit,
      now,
      timeZone,
      lastScheduledStart:
        habitLastScheduledStart &&
        Number.isFinite(habitLastScheduledStart.getTime())
          ? habitLastScheduledStart
          : null,
    });
    results.push({
      id: habit.id,
      name: habit.name?.trim() || "Untitled habit",
      type: "HABIT",
      nextScheduledAt: schedule?.start_utc ?? null,
      scheduleInstanceId: schedule?.id ?? null,
      durationMinutes:
        typeof schedule?.duration_min === "number" &&
        Number.isFinite(schedule.duration_min)
          ? schedule.duration_min
          : habitDurationMinutes,
      nextDueAt,
      completedAt: null,
      isCompleted: false,
      habitType: normalizedHabitType,
      currentStreakDays:
        typeof habit.current_streak_days === "number" &&
        Number.isFinite(habit.current_streak_days)
          ? habit.current_streak_days
          : null,
      globalOrder:
        typeof habit.global_order === "number" &&
        Number.isFinite(habit.global_order)
          ? habit.global_order
          : null,
      updatedAt: normalizedUpdated,
      updated_at: normalizedUpdated,
      skillId: habitSkillId,
      skill_id: habitSkillId,
      skillIds: habitSkillId ? [habitSkillId] : [],
      areaId: habitAreaId,
      monumentId: habitMonumentId,
      monument_id: habitMonumentId,
    });
  }

  const filteredResults =
    sortMode === "due"
      ? results.filter(
          (result) =>
            (result.type === "PROJECT" || result.type === "HABIT") &&
            typeof result.nextDueAt === "string" &&
            result.nextDueAt.length > 0
        )
      : results;
  const sortedResults = sortResults(filteredResults, sortMode);
  let startIndex = 0;
  if (cursor) {
    const index = sortedResults.findIndex(
      (result) => result.type === cursor.lastType && result.id === cursor.lastId
    );
    if (index >= 0) {
      startIndex = index + 1;
    }
  }

  const pagedResults = sortedResults.slice(startIndex, startIndex + PAGE_SIZE);
  const hasMore = startIndex + PAGE_SIZE < sortedResults.length;
  const lastItem = pagedResults[pagedResults.length - 1] ?? null;
  const nextCursor = hasMore && lastItem
    ? {
        startUtc: buildCursorPayload({
          lastType: lastItem.type,
          lastId: lastItem.id,
          sortMode,
        }),
        sourceType: lastItem.type,
        sourceId: lastItem.id,
      }
    : null;

  return NextResponse.json({ results: pagedResults, nextCursor });
}
