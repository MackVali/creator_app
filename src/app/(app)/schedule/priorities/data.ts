import { getSupabaseServer } from "@/lib/supabase";
import type { FlameLevel } from "@/components/FlameEmber";
import { AREAS } from "@/config/areas";
import type { PriorityEditorClientProps } from "./PriorityEditorClient";
import {
  normalizeHabitBucket,
  compareRankValues,
  sortHabitRoadmapItems,
  normalizeCampaignPriority,
  normalizePriority,
  parseGlobalRank,
  PRIORITY_ORDER,
  sortGlobalPriorityItems,
  type RoadmapFilterOptionData,
  type GlobalPriorityRoadmapItem,
  type PriorityTimeBlockFilterOptionData,
  type RoadmapHabitItem,
  type RoadmapPriorityCampaign,
  type RoadmapPriorityGoal,
  type UserPriorityFilterOptionData,
  type UserPrioritySkillCategoryData,
} from "./utils";

export const runtime = "nodejs";

type GoalRow = {
  id: string;
  name?: string | null;
  emoji?: string | null;
  area_id?: string | null;
  monument_id?: string | null;
  roadmap_id?: string | null;
  circle_id?: string | null;
  status?: string | null;
  priority?: string | null;
  priority_code?: string | null;
  priority_order?: number | string | null;
  global_rank?: number | string | null;
  priority_rank?: number | string | null;
  created_at?: string | null;
  monument?: { id?: string | null; title?: string | null; emoji?: string | null } | null;
  projects?: GoalProjectRow[] | null;
};

type CampaignRow = {
  id: string;
  name?: string | null;
  description?: string | null;
  emoji?: string | null;
  priority_code?: string | null;
  priority_order?: number | string | null;
  scheduling_state?: string | null;
  position?: number | null;
  roadmap_id?: string | null;
  primary_area_id?: string | null;
  primary_monument_id?: string | null;
  created_at?: string | null;
};

type GoalProjectRow = {
  id?: string | null;
  name?: string | null;
  priority?: string | null;
  energy?: string | null;
  stage?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
  global_rank?: number | string | null;
  tasks?: GoalProjectTaskRow[] | null;
  project_skills?: GoalProjectSkillRow[] | null;
};

type GoalProjectTaskRow = {
  id?: string | null;
  name?: string | null;
  skill_id?: string | null;
  priority?: string | null;
  energy?: string | null;
  stage?: string | null;
  completed_at?: string | null;
  duration_min?: number | null;
  created_at?: string | null;
  skills?: SkillMetadataRow | null;
};

type GoalProjectSkillRow = {
  skill_id?: string | null;
  skills?: SkillMetadataRow | null;
};

type SkillMetadataRow = {
  id?: string | null;
  name?: string | null;
  icon?: string | null;
  monument_id?: string | null;
  cat_id?: string | null;
  sort_order?: number | string | null;
  created_at?: string | null;
};

type SkillCategoryRow = {
  id?: string | null;
  name?: string | null;
  sort_order?: number | string | null;
  created_at?: string | null;
};

type HabitGoalMetadataRow = {
  id?: string | null;
  area_id?: string | null;
  monument_id?: string | null;
};

type HabitAreaSkillRow = {
  area_id?: string | null;
  skill_id?: string | null;
};

type HabitRow = {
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
  skill?: SkillMetadataRow | SkillMetadataRow[] | null;
  goal?: HabitGoalMetadataRow | HabitGoalMetadataRow[] | null;
};

type DayTypeTimeBlockFilterRow = {
  id: string;
  day_type_id?: string | null;
  energy?: string | null;
  block_type?: string | null;
  time_block_label?: string | null;
  position?: number | string | null;
  allow_all_habit_types?: boolean | null;
  allow_all_skills?: boolean | null;
  allow_all_areas?: boolean | null;
  allow_all_monuments?: boolean | null;
  time_blocks?:
    | {
        id?: string | null;
        label?: string | null;
        start_local?: string | null;
        end_local?: string | null;
      }
    | {
        id?: string | null;
        label?: string | null;
        start_local?: string | null;
        end_local?: string | null;
      }[]
    | null;
  day_types?:
    | {
        id?: string | null;
        name?: string | null;
      }
    | {
        id?: string | null;
        name?: string | null;
      }[]
    | null;
};

type DayTypeTimeBlockAllowedHabitTypeRow = {
  day_type_time_block_id?: string | null;
  habit_type?: string | null;
};

type DayTypeTimeBlockAllowedSkillRow = {
  day_type_time_block_id?: string | null;
  skill_id?: string | null;
};

type DayTypeTimeBlockAllowedMonumentRow = {
  day_type_time_block_id?: string | null;
  monument_id?: string | null;
};

type DayTypeTimeBlockAllowedAreaRow = {
  day_type_time_block_id?: string | null;
  area_id?: string | null;
};

type CampaignGoalRow = {
  campaign_id: string;
  goal_id: string;
  position?: number | null;
  created_at?: string | null;
};

type GlobalPriorityCampaignCandidate = GlobalPriorityRoadmapItem & {
  normalizedName: string;
};

type GlobalPriorityCampaignGroup = {
  candidates: GlobalPriorityCampaignCandidate[];
  goalIds: Set<string>;
};

type MonumentRow = {
  id: string;
  title?: string | null;
  emoji?: string | null;
  created_at?: string | null;
};

function isCompletedGoal(status?: string | null) {
  return typeof status === "string" && status.trim().toUpperCase() === "COMPLETED";
}

function compareText(a?: string | null, b?: string | null) {
  return (a ?? "").localeCompare(b ?? "");
}

function createUserPriorityFilterOption(
  id?: string | null,
  name?: string | null,
  icon?: string | null
): UserPriorityFilterOptionData | null {
  const optionId = (id ?? "").trim();
  if (!optionId) return null;

  return {
    id: optionId,
    name: (name ?? "").trim() || optionId,
    icon: icon?.trim() || null,
  };
}

function parseSortOrder(value?: number | string | null): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function createMonumentFilterOption(
  monument: MonumentRow
): UserPriorityFilterOptionData | null {
  return createUserPriorityFilterOption(
    monument.id,
    monument.title ?? null,
    monument.emoji ?? null
  );
}

function createSkillFilterOption(
  skill: SkillMetadataRow
): UserPriorityFilterOptionData | null {
  const option = createUserPriorityFilterOption(
    skill.id ?? null,
    skill.name ?? null,
    skill.icon ?? null
  );
  if (!option) return null;

  return {
    ...option,
    categoryId: skill.cat_id ?? null,
    sortOrder: parseSortOrder(skill.sort_order),
  };
}

function createAreaFilterOptions(): UserPriorityFilterOptionData[] {
  return AREAS.map((area) => ({
    id: area.id,
    name: area.label,
    icon: area.emoji,
    sortOrder: area.sortOrder,
  }));
}

function createSkillCategoryOption(
  category: SkillCategoryRow
): UserPrioritySkillCategoryData | null {
  const categoryId = (category.id ?? "").trim();
  if (!categoryId) return null;

  return {
    id: categoryId,
    name: (category.name ?? "").trim() || categoryId,
    sortOrder: parseSortOrder(category.sort_order),
  };
}

function normalizeAllowAllFlag(
  value: boolean | null | undefined,
  whitelistSize: number
) {
  return value === true || (value == null && whitelistSize === 0);
}

function addAllowedValue(
  map: Map<string, Set<string>>,
  ownerId?: string | null,
  value?: string | null,
  normalize: (value: string) => string = (entry) => entry.trim()
) {
  const key = ownerId?.trim();
  if (!key || !value?.trim()) return;
  const normalized = normalize(value);
  if (!normalized) return;
  const values = map.get(key) ?? new Set<string>();
  values.add(normalized);
  map.set(key, values);
}

function firstJoinedRow<T>(value?: T | T[] | null): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

function formatTimeBlockTime(value?: string | null) {
  if (!value) return null;
  const [hours, minutes] = value.split(":");
  if (!hours || !minutes) return value;
  return `${hours.padStart(2, "0")}:${minutes.padStart(2, "0")}`;
}

const TIME_BLOCK_FLAME_LEVELS = new Set<FlameLevel>([
  "NO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "ULTRA",
  "EXTREME",
]);

function normalizeTimeBlockEnergy(value?: string | null): FlameLevel {
  const normalized = value?.trim().toUpperCase();
  return TIME_BLOCK_FLAME_LEVELS.has(normalized as FlameLevel)
    ? (normalized as FlameLevel)
    : "NO";
}

function buildPriorityTimeBlockFilterOptions(
  rows: DayTypeTimeBlockFilterRow[],
  allowedHabitTypes: DayTypeTimeBlockAllowedHabitTypeRow[],
  allowedSkills: DayTypeTimeBlockAllowedSkillRow[],
  allowedAreas: DayTypeTimeBlockAllowedAreaRow[],
  allowedMonuments: DayTypeTimeBlockAllowedMonumentRow[]
): PriorityTimeBlockFilterOptionData[] {
  const habitTypesByBlockId = new Map<string, Set<string>>();
  const skillIdsByBlockId = new Map<string, Set<string>>();
  const areaIdsByBlockId = new Map<string, Set<string>>();
  const monumentIdsByBlockId = new Map<string, Set<string>>();

  for (const row of allowedHabitTypes) {
    addAllowedValue(
      habitTypesByBlockId,
      row.day_type_time_block_id,
      row.habit_type,
      (value) => value.trim().toUpperCase()
    );
  }
  for (const row of allowedSkills) {
    addAllowedValue(skillIdsByBlockId, row.day_type_time_block_id, row.skill_id);
  }
  for (const row of allowedAreas) {
    addAllowedValue(areaIdsByBlockId, row.day_type_time_block_id, row.area_id);
  }
  for (const row of allowedMonuments) {
    addAllowedValue(
      monumentIdsByBlockId,
      row.day_type_time_block_id,
      row.monument_id
    );
  }

  return rows
    .filter((row) => row.id)
    .map((row) => {
      const timeBlock = firstJoinedRow(row.time_blocks);
      const dayType = firstJoinedRow(row.day_types);
      const habitTypes = Array.from(habitTypesByBlockId.get(row.id) ?? []);
      const skillIds = Array.from(skillIdsByBlockId.get(row.id) ?? []);
      const areaIds = Array.from(areaIdsByBlockId.get(row.id) ?? []);
      const monumentIds = Array.from(monumentIdsByBlockId.get(row.id) ?? []);
      const start = formatTimeBlockTime(timeBlock?.start_local);
      const end = formatTimeBlockTime(timeBlock?.end_local);
      const timeRange = start && end ? `${start}-${end}` : null;
      const dayTypeName = dayType?.name?.trim() || null;
      const detail = [dayTypeName, timeRange].filter(Boolean).join(" / ") || null;

      return {
        id: row.id,
        name:
          row.time_block_label?.trim() ||
          timeBlock?.label?.trim() ||
          "Time Block",
        detail,
        energy: normalizeTimeBlockEnergy(row.energy),
        blockType: row.block_type ?? null,
        allowAllHabitTypes: normalizeAllowAllFlag(
          row.allow_all_habit_types,
          habitTypes.length
        ),
        allowAllSkills: normalizeAllowAllFlag(row.allow_all_skills, skillIds.length),
        allowAllAreas: normalizeAllowAllFlag(row.allow_all_areas, areaIds.length),
        allowAllMonuments: normalizeAllowAllFlag(
          row.allow_all_monuments,
          monumentIds.length
        ),
        allowedHabitTypes: habitTypes,
        allowedSkillIds: skillIds,
        allowedAreaIds: areaIds,
        allowedMonumentIds: monumentIds,
      };
    })
    .sort((a, b) => {
      const nameDelta = a.name.localeCompare(b.name, undefined, {
        sensitivity: "base",
      });
      if (nameDelta !== 0) return nameDelta;
      return (a.detail ?? "").localeCompare(b.detail ?? "", undefined, {
        sensitivity: "base",
      });
    });
}

function normalizeMetadataKey(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

function mergeFilterOptionData(
  optionsByKey: Map<string, RoadmapFilterOptionData>,
  option: RoadmapFilterOptionData | null
) {
  const id = (option?.id ?? "").trim();
  const name = (option?.name ?? "").trim();
  if (!id && !name) return;

  const key = normalizeMetadataKey(id || name);
  const existing = optionsByKey.get(key);
  optionsByKey.set(key, {
    id: (existing?.id ?? id) || null,
    name: (existing?.name ?? name) || null,
    icon: existing?.icon ?? option?.icon ?? null,
  });
}

function collectGoalSkillIds(row: GoalRow) {
  const skillIds = new Set<string>();

  for (const project of row.projects ?? []) {
    for (const task of project.tasks ?? []) {
      if (task.skill_id) {
        skillIds.add(task.skill_id);
      }
    }

    for (const projectSkill of project.project_skills ?? []) {
      if (projectSkill.skill_id) {
        skillIds.add(projectSkill.skill_id);
      }
    }
  }

  return Array.from(skillIds);
}

function collectGoalSkills(
  row: GoalRow,
  skillsById: Map<string, SkillMetadataRow> = new Map()
): RoadmapFilterOptionData[] {
  const optionsByKey = new Map<string, RoadmapFilterOptionData>();

  for (const project of row.projects ?? []) {
    for (const task of project.tasks ?? []) {
      const skill = task.skill_id ? skillsById.get(task.skill_id) : undefined;
      mergeFilterOptionData(optionsByKey, {
        id: task.skill_id ?? task.skills?.id ?? null,
        name: skill?.name ?? task.skills?.name ?? null,
        icon: skill?.icon ?? task.skills?.icon ?? null,
      });
    }

    for (const projectSkill of project.project_skills ?? []) {
      const skill = projectSkill.skill_id
        ? skillsById.get(projectSkill.skill_id)
        : undefined;
      mergeFilterOptionData(optionsByKey, {
        id: projectSkill.skill_id ?? projectSkill.skills?.id ?? null,
        name: skill?.name ?? projectSkill.skills?.name ?? null,
        icon: skill?.icon ?? projectSkill.skills?.icon ?? null,
      });
    }
  }

  return Array.from(optionsByKey.values()).sort((a, b) =>
    (a.name ?? a.id ?? "").localeCompare(b.name ?? b.id ?? "", undefined, {
      sensitivity: "base",
    })
  );
}

function getSkillFilterData(
  skillId?: string | null,
  rowSkill?: SkillMetadataRow | null,
  skillsById: Map<string, SkillMetadataRow> = new Map()
): RoadmapFilterOptionData | null {
  const skill = skillId ? skillsById.get(skillId) : undefined;
  const id = skillId ?? rowSkill?.id ?? skill?.id ?? null;
  const name = skill?.name ?? rowSkill?.name ?? null;
  const icon = skill?.icon?.trim() || rowSkill?.icon?.trim() || null;
  if (!id && !name && !icon) return null;
  return { id, name, icon };
}

function sortGoalProjects(projects: NonNullable<GoalRow["projects"]>) {
  return [...projects].sort((a, b) => {
    const rankDelta = compareRankValues(
      parseGlobalRank(a.global_rank),
      parseGlobalRank(b.global_rank)
    );
    if (rankDelta !== 0) return rankDelta;

    const createdDelta = compareText(a.created_at, b.created_at);
    if (createdDelta !== 0) return createdDelta;

    return compareText(a.id, b.id);
  });
}

function sortProjectTasks(tasks: NonNullable<GoalProjectRow["tasks"]>) {
  return [...tasks].sort((a, b) => {
    const createdDelta = compareText(a.created_at, b.created_at);
    if (createdDelta !== 0) return createdDelta;
    return compareText(a.id, b.id);
  });
}

function firstRelatedRow<T>(value?: T | T[] | null): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

function normalizeGoal(
  row: GoalRow,
  skillsById: Map<string, SkillMetadataRow> = new Map(),
  monumentsById: Map<string, MonumentRow> = new Map()
): RoadmapPriorityGoal {
  const relatedMonument = firstRelatedRow(row.monument);
  const monumentId = row.monument_id ?? relatedMonument?.id ?? null;
  const monument = monumentId
    ? monumentsById.get(monumentId) ?? relatedMonument
    : relatedMonument;
  const monumentEmoji =
    monument?.emoji?.trim() || relatedMonument?.emoji?.trim() || null;

  return {
    id: row.id,
    name: (row.name ?? "").trim() || "Untitled Goal",
    emoji: row.emoji ?? null,
    areaId: row.area_id ?? null,
    monumentId,
    monumentName: monument?.title ?? null,
    monumentIcon: monumentEmoji,
    monumentEmoji,
    skills: collectGoalSkills(row, skillsById),
    priority: normalizePriority(row.priority_code ?? row.priority),
    status: row.status ?? null,
    globalRank: parseGlobalRank(row.global_rank),
    priorityOrder: parseGlobalRank(row.priority_order),
    priorityRank: parseGlobalRank(row.priority_rank),
    createdAt: row.created_at ?? null,
    projects: sortGoalProjects(row.projects ?? [])
      .filter((project) => project.id)
      .map((project) => {
        const projectSkills = (project.project_skills ?? [])
          .map((projectSkill) =>
            getSkillFilterData(
              projectSkill.skill_id,
              projectSkill.skills ?? null,
              skillsById
            )
          )
          .filter((skill): skill is RoadmapFilterOptionData => Boolean(skill));
        const tasks = sortProjectTasks(project.tasks ?? [])
          .filter((task) => task.id)
          .map((task) => {
            const skill = getSkillFilterData(
              task.skill_id,
              task.skills ?? null,
              skillsById
            );
            return {
              id: task.id as string,
              name: (task.name ?? "").trim() || "Untitled Task",
              skillId: task.skill_id ?? skill?.id ?? null,
              skillName: skill?.name ?? null,
              skillIcon: skill?.icon ?? null,
              skillMonumentId: task.skills?.monument_id ?? null,
              areaId: row.area_id ?? null,
              priority: normalizePriority(task.priority),
              energy: task.energy ?? null,
              stage: task.stage ?? null,
              completedAt: task.completed_at ?? null,
              durationMin: task.duration_min ?? null,
              createdAt: task.created_at ?? null,
            };
          });
        const taskSkillOptions = tasks
          .map<RoadmapFilterOptionData>((task) => ({
            id: task.skillId ?? null,
            name: task.skillName ?? null,
            icon: task.skillIcon ?? null,
          }))
          .filter((skill) => Boolean(skill.id || skill.name || skill.icon));
        const primarySkill = [...projectSkills, ...taskSkillOptions].find(
          (skill) => skill.id || skill.name || skill.icon
        );
        const skillIds = Array.from(
          new Set(
            projectSkills
              .map((skill) => skill.id)
              .filter((skillId): skillId is string => Boolean(skillId))
          )
        );
        const skillMonumentIds = Array.from(
          new Set(
            [
              ...(project.project_skills ?? []).map(
                (projectSkill) => projectSkill.skills?.monument_id
              ),
              ...tasks.map((task) => task.skillMonumentId),
            ].filter((monumentId): monumentId is string => Boolean(monumentId))
          )
        );

        return {
          id: project.id as string,
          name: (project.name ?? "").trim() || "Untitled Project",
          emoji:
            primarySkill?.icon?.trim() ||
            [...projectSkills, ...taskSkillOptions]
              .find((skill) => skill.icon?.trim())?.icon?.trim() ||
            null,
          skillId: primarySkill?.id ?? null,
          skillName: primarySkill?.name ?? null,
          skillIcon: primarySkill?.icon ?? null,
          skillMonumentId: skillMonumentIds[0] ?? null,
          areaId: row.area_id ?? null,
          skillIds,
          skillMonumentIds,
          taskSkillIds: tasks.map((task) => task.skillId ?? null),
          priority: normalizePriority(project.priority),
          energy: project.energy ?? null,
          stage: project.stage ?? null,
          completedAt: project.completed_at ?? null,
          globalRank: parseGlobalRank(project.global_rank),
          createdAt: project.created_at ?? null,
          tasks,
        };
      }),
  };
}

function normalizeHabit(
  row: HabitRow,
  monumentsById: Map<string, MonumentRow> = new Map(),
  areaIdBySkillId: Map<string, string> = new Map(),
  skillsById: Map<string, SkillMetadataRow> = new Map()
): RoadmapHabitItem {
  const relatedSkill = firstRelatedRow(row.skill);
  const goal = firstRelatedRow(row.goal);
  const skillId = row.skill_id ?? relatedSkill?.id ?? null;
  const skill = skillId
    ? skillsById.get(skillId) ?? relatedSkill
    : relatedSkill;
  const skillMonumentId =
    skill?.monument_id ?? relatedSkill?.monument_id ?? null;
  const goalMonumentId = goal?.monument_id ?? null;
  const monumentId = skillMonumentId ?? goalMonumentId;
  const monument = monumentId ? monumentsById.get(monumentId) : undefined;

  return {
    id: row.id,
    name: (row.name ?? "").trim() || "Untitled Habit",
    habitType: normalizeHabitBucket(row.habit_type),
    rawHabitType: row.habit_type ?? null,
    globalOrder: parseGlobalRank(row.global_order),
    skillId,
    skillName: skill?.name ?? relatedSkill?.name ?? null,
    skillIcon: skill?.icon?.trim() || relatedSkill?.icon?.trim() || null,
    skillMonumentId,
    areaId: skillId ? areaIdBySkillId.get(skillId) ?? null : null,
    goalId: row.goal_id ?? goal?.id ?? null,
    goalAreaId: goal?.area_id ?? null,
    goalMonumentId,
    monumentId,
    monumentName: monument?.title ?? null,
    monumentIcon: monument?.emoji ?? null,
    monumentEmoji: monument?.emoji ?? null,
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

function normalizeCampaignGoal(
  row: GoalRow,
  campaignGoal: CampaignGoalRow,
  skillsById: Map<string, SkillMetadataRow> = new Map(),
  monumentsById: Map<string, MonumentRow> = new Map()
): RoadmapPriorityGoal {
  return {
    ...normalizeGoal(row, skillsById, monumentsById),
    campaignPosition: parseGlobalRank(campaignGoal.position),
    campaignGoalCreatedAt: campaignGoal.created_at ?? null,
  };
}

function normalizeCampaign(
  campaign: CampaignRow,
  goals: RoadmapPriorityGoal[] = [],
  monumentsById: Map<string, MonumentRow> = new Map()
): RoadmapPriorityCampaign {
  const monument = campaign.primary_monument_id
    ? monumentsById.get(campaign.primary_monument_id)
    : undefined;

  return {
    id: campaign.id,
    name: (campaign.name ?? "").trim() || "Untitled Campaign",
    emoji: campaign.emoji ?? null,
    description: campaign.description ?? null,
    areaId: campaign.primary_area_id ?? null,
    monumentId: campaign.primary_monument_id ?? null,
    monumentName: monument?.title ?? null,
    monumentIcon: monument?.emoji ?? null,
    priority: normalizeCampaignPriority(campaign.priority_code),
    schedulingState: campaign.scheduling_state ?? null,
    position: parseGlobalRank(campaign.position),
    goals,
  };
}

function sortCampaignNestedGoals(
  goals: RoadmapPriorityGoal[]
): RoadmapPriorityGoal[] {
  return [...goals].sort((a, b) => {
    const priorityDelta =
      PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority);
    if (priorityDelta !== 0) return priorityDelta;

    const rankDelta = compareRankValues(
      a.priorityOrder ?? a.priorityRank,
      b.priorityOrder ?? b.priorityRank
    );
    if (rankDelta !== 0) return rankDelta;

    const campaignPositionDelta = compareRankValues(
      a.campaignPosition,
      b.campaignPosition
    );
    if (campaignPositionDelta !== 0) return campaignPositionDelta;

    const campaignCreatedDelta = compareText(
      a.campaignGoalCreatedAt,
      b.campaignGoalCreatedAt
    );
    if (campaignCreatedDelta !== 0) return campaignCreatedDelta;

    const createdDelta = compareText(a.createdAt, b.createdAt);
    if (createdDelta !== 0) return createdDelta;

    return compareText(a.id, b.id);
  });
}

function buildGlobalPriorityItems({
  goals,
  campaigns,
  campaignGoals,
  monumentsById,
  skillsById,
}: {
  goals: GoalRow[];
  campaigns: CampaignRow[];
  campaignGoals: CampaignGoalRow[];
  monumentsById?: Map<string, MonumentRow>;
  skillsById?: Map<string, SkillMetadataRow>;
}): GlobalPriorityRoadmapItem[] {
  const goalsById = new Map(goals.map((goal) => [goal.id, goal]));
  const campaignGoalIds = new Set<string>();
  const campaignGoalsByCampaignId = new Map<string, CampaignGoalRow[]>();
  const campaignCandidatesById = new Map<string, GlobalPriorityCampaignCandidate>();

  for (const campaignGoal of campaignGoals) {
    campaignGoalIds.add(campaignGoal.goal_id);
    const existing = campaignGoalsByCampaignId.get(campaignGoal.campaign_id) ?? [];
    existing.push(campaignGoal);
    campaignGoalsByCampaignId.set(campaignGoal.campaign_id, existing);
  }

  for (const groupedCampaignGoals of campaignGoalsByCampaignId.values()) {
    groupedCampaignGoals.sort((a, b) => {
      const aPosition = a.position ?? Number.POSITIVE_INFINITY;
      const bPosition = b.position ?? Number.POSITIVE_INFINITY;
      if (aPosition !== bPosition) return aPosition - bPosition;
      const createdDelta = compareText(a.created_at, b.created_at);
      if (createdDelta !== 0) return createdDelta;
      return compareText(a.goal_id, b.goal_id);
    });
  }

  for (const campaign of campaigns) {
    const campaignNestedGoalsById = new Map<string, RoadmapPriorityGoal>();
    for (const campaignGoal of campaignGoalsByCampaignId.get(campaign.id) ?? []) {
      const goal = goalsById.get(campaignGoal.goal_id);
      if (
        !goal ||
        goal.circle_id ||
        isCompletedGoal(goal.status) ||
        campaignNestedGoalsById.has(goal.id)
      ) {
        continue;
      }
      campaignNestedGoalsById.set(
        goal.id,
        normalizeCampaignGoal(goal, campaignGoal, skillsById, monumentsById)
      );
    }

    if (campaignNestedGoalsById.size === 0) continue;

    const normalizedCampaign = normalizeCampaign(
      campaign,
      sortCampaignNestedGoals(Array.from(campaignNestedGoalsById.values())),
      monumentsById
    );
    const candidate: GlobalPriorityCampaignCandidate = {
      id: campaign.id,
      type: "campaign",
      sourceIds: [campaign.id],
      normalizedName: normalizeGlobalPriorityCampaignName(normalizedCampaign.name),
      name: normalizedCampaign.name,
      emoji: normalizedCampaign.emoji,
      areaId: normalizedCampaign.areaId,
      monumentId: normalizedCampaign.monumentId,
      monumentName: normalizedCampaign.monumentName,
      monumentIcon: normalizedCampaign.monumentIcon,
      priority: normalizedCampaign.priority,
      priorityOrder: parseGlobalRank(campaign.priority_order),
      position: normalizedCampaign.position,
      createdAt: campaign.created_at ?? null,
      goals: normalizedCampaign.goals,
    };
    const existing = campaignCandidatesById.get(campaign.id);

    if (!existing) {
      campaignCandidatesById.set(campaign.id, candidate);
      continue;
    }

    const goalsForMergedItem = mergeGlobalPriorityCampaignGoals(
      existing.goals,
      candidate.goals
    );
    const preferredItem =
      compareGlobalPriorityCampaignStability(candidate, existing) < 0
        ? candidate
        : existing;

    campaignCandidatesById.set(campaign.id, {
      ...preferredItem,
      sourceIds: mergeSourceIds(existing.sourceIds, candidate.sourceIds),
      goals: sortCampaignNestedGoals(goalsForMergedItem),
    });
  }

  const campaignItems = buildGlobalPriorityCampaignItems(
    Array.from(campaignCandidatesById.values())
  );

  const standaloneGoalItems: GlobalPriorityRoadmapItem[] = goals
    .filter(
      (goal) =>
        !goal.circle_id && !isCompletedGoal(goal.status) && !campaignGoalIds.has(goal.id)
    )
    .map((goal) => {
      const normalizedGoal = normalizeGoal(goal, skillsById, monumentsById);

      return {
        id: goal.id,
        type: "goal",
        name: normalizedGoal.name,
        emoji: normalizedGoal.emoji,
        areaId: normalizedGoal.areaId,
        monumentId: normalizedGoal.monumentId,
        monumentName: normalizedGoal.monumentName,
        monumentIcon: normalizedGoal.monumentIcon,
        monumentEmoji: normalizedGoal.monumentEmoji,
        skills: normalizedGoal.skills,
        priority: normalizedGoal.priority,
        priorityOrder: parseGlobalRank(goal.priority_order),
        globalRank: normalizedGoal.globalRank,
        priorityRank: normalizedGoal.priorityRank,
        createdAt: goal.created_at ?? null,
        projects: normalizedGoal.projects,
      };
    });

  return sortGlobalPriorityItems([...campaignItems, ...standaloneGoalItems]);
}

function compareGlobalPriorityCampaignStability(
  a: GlobalPriorityRoadmapItem,
  b: GlobalPriorityRoadmapItem
) {
  const priorityOrderDelta = compareRankValues(a.priorityOrder, b.priorityOrder);
  if (priorityOrderDelta !== 0) return priorityOrderDelta;

  const createdDelta = compareText(a.createdAt, b.createdAt);
  if (createdDelta !== 0) return createdDelta;

  return compareText(a.id, b.id);
}

function mergeGlobalPriorityCampaignGoals(
  first?: RoadmapPriorityGoal[],
  second?: RoadmapPriorityGoal[]
) {
  const goalsById = new Map<string, RoadmapPriorityGoal>();

  for (const goal of [...(first ?? []), ...(second ?? [])]) {
    if (goalsById.has(goal.id)) continue;
    goalsById.set(goal.id, goal);
  }

  return Array.from(goalsById.values());
}

function mergeRoadmapFilterOptions(
  first?: RoadmapFilterOptionData[],
  second?: RoadmapFilterOptionData[]
) {
  const optionsByKey = new Map<string, RoadmapFilterOptionData>();
  for (const option of [...(first ?? []), ...(second ?? [])]) {
    mergeFilterOptionData(optionsByKey, option);
  }
  return Array.from(optionsByKey.values());
}

function normalizeGlobalPriorityCampaignName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function mergeSourceIds(first?: string[], second?: string[]) {
  return Array.from(new Set([...(first ?? []), ...(second ?? [])]));
}

function campaignCandidatesOverlap(
  group: GlobalPriorityCampaignGroup,
  candidate: GlobalPriorityCampaignCandidate
) {
  if (!candidate.normalizedName) return false;
  const candidateGoalIds = new Set((candidate.goals ?? []).map((goal) => goal.id));
  if (candidateGoalIds.size === 0) return false;

  for (const goalId of candidateGoalIds) {
    if (group.goalIds.has(goalId)) return true;
  }

  return false;
}

function mergeGlobalPriorityCampaignGroup(
  group: GlobalPriorityCampaignGroup
): GlobalPriorityRoadmapItem {
  const { candidates } = group;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error(
      "Invalid Global Priority Campaign group: expected a non-empty candidates array."
    );
  }

  const sortedCandidates = [...candidates].sort(
    compareGlobalPriorityCampaignStability
  );
  const preferredItem = sortedCandidates[0];
  const sourceIds = sortedCandidates.reduce<string[]>(
    (mergedIds, candidate) =>
      mergeSourceIds(mergedIds, candidate.sourceIds ?? [candidate.id]),
    []
  );
  return {
    id: preferredItem.id,
    type: "campaign",
    name: preferredItem.name,
    emoji: preferredItem.emoji,
    areaId:
      preferredItem.areaId ??
      sortedCandidates.find((candidate) => candidate.areaId)?.areaId ??
      null,
    monumentId: preferredItem.monumentId,
    monumentName: preferredItem.monumentName,
    monumentIcon: preferredItem.monumentIcon,
    skills: sortedCandidates.reduce<RoadmapFilterOptionData[]>(
      (mergedOptions, candidate) =>
        mergeRoadmapFilterOptions(mergedOptions, candidate.skills),
      []
    ),
    priority: preferredItem.priority,
    priorityOrder: preferredItem.priorityOrder,
    position: preferredItem.position,
    createdAt: preferredItem.createdAt,
    sourceIds,
    goals: sortCampaignNestedGoals(
      sortedCandidates.reduce<RoadmapPriorityGoal[]>(
        (mergedGoals, candidate) =>
          mergeGlobalPriorityCampaignGoals(mergedGoals, candidate.goals),
        []
      )
    ),
  };
}

function buildGlobalPriorityCampaignItems(
  candidates: GlobalPriorityCampaignCandidate[]
) {
  const groupsByName = new Map<string, GlobalPriorityCampaignGroup[]>();

  for (const candidate of candidates) {
    const groups = groupsByName.get(candidate.normalizedName) ?? [];
    const overlappingGroup = groups.find((group) =>
      campaignCandidatesOverlap(group, candidate)
    );

    if (overlappingGroup) {
      overlappingGroup.candidates.push(candidate);
      for (const goal of candidate.goals ?? []) {
        overlappingGroup.goalIds.add(goal.id);
      }
    } else {
      groups.push({
        candidates: [candidate],
        goalIds: new Set((candidate.goals ?? []).map((goal) => goal.id)),
      });
      groupsByName.set(candidate.normalizedName, groups);
    }
  }

  return Array.from(groupsByName.values())
    .flat()
    .map((group) => mergeGlobalPriorityCampaignGroup(group));
}

export async function loadPriorityEditorProps(
  supabase: NonNullable<ReturnType<typeof getSupabaseServer>>,
  userId: string
): Promise<PriorityEditorClientProps> {
  const { data: allMonumentData, error: allMonumentError } = await supabase
    .from("monuments")
    .select("id,title,emoji,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (allMonumentError) {
    console.error(
      "Failed to load Monument options for priority editor",
      allMonumentError
    );
  }

  const { data: allSkillData, error: allSkillError } = await supabase
    .from("skills")
    .select("id,name,icon,monument_id,cat_id,sort_order,created_at")
    .eq("user_id", userId)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (allSkillError) {
    console.error("Failed to load Skill options for priority editor", allSkillError);
  }

  const { data: skillCategoryData, error: skillCategoryError } = await supabase
    .from("cats")
    .select("id,name,sort_order,created_at")
    .eq("user_id", userId)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (skillCategoryError) {
    console.error(
      "Failed to load Skill categories for priority editor",
      skillCategoryError
    );
  }

  const { data: timeBlockData, error: timeBlockError } = await supabase
    .from("day_type_time_blocks")
    .select(
      `id,day_type_id,energy,block_type,time_block_label,position,allow_all_habit_types,allow_all_skills,allow_all_areas,allow_all_monuments,
      time_blocks(id,label,start_local,end_local),
      day_types(id,name)`
    )
    .eq("user_id", userId)
    .order("position", { ascending: true });

  if (timeBlockError) {
    console.error(
      "Failed to load Time Block options for priority editor",
      timeBlockError
    );
  }

  const { data: goalData, error: goalError } = await supabase
    .from("goals")
    .select(
      `id,name,emoji,area_id,monument_id,roadmap_id,circle_id,status,priority,priority_code,priority_order,global_rank,priority_rank,created_at,monument:monuments(id,title,emoji),
      projects(
        id,name,priority,energy,stage,completed_at,created_at,global_rank,
        tasks(id,name,skill_id,priority,energy,stage,completed_at,duration_min,created_at,skills(id,name,icon,monument_id,cat_id,sort_order,created_at)),
        project_skills(skill_id,skills(id,name,icon,monument_id,cat_id,sort_order,created_at))
      )`
    )
    .eq("user_id", userId);

  if (goalError) {
    console.error("Failed to load goals for priority editor", goalError);
  }

  const { data: habitData, error: habitError } = await supabase
    .from("habits")
    .select(
      `id,name,habit_type,global_order,skill_id,goal_id,routine_id,routine_position,duration_minutes,energy,recurrence_mode,current_streak_days,last_completed_at,created_at,updated_at,circle_id,
      skill:skills(id,name,icon,monument_id),
      goal:goals(id,area_id,monument_id)`
    )
    .eq("user_id", userId)
    .is("circle_id", null);

  if (habitError) {
    console.error("Failed to load habits for priority editor", habitError);
  }

  let campaigns: CampaignRow[] = [];
  let campaignGoals: CampaignGoalRow[] = [];
  let campaignErrorMessage: string | null = null;
  let campaignGoalErrorMessage: string | null = null;

  const { data: campaignData, error: campaignError } = await supabase
    .from("campaigns")
    .select(
      "id,name,description,emoji,priority_code,priority_order,scheduling_state,position,roadmap_id,primary_area_id,primary_monument_id,created_at"
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (campaignError) {
    console.error("Failed to load campaigns for priority editor", campaignError);
    campaignErrorMessage = campaignError.message || "Unable to load Campaigns.";
  } else {
    campaigns = (campaignData ?? []) as CampaignRow[];
  }

  const campaignIds = campaigns.map((campaign) => campaign.id);

  if (campaignIds.length > 0) {
    const { data: campaignGoalData, error: campaignGoalError } = await supabase
      .from("campaign_goals")
      .select("campaign_id,goal_id,position,created_at")
      .eq("user_id", userId)
      .in("campaign_id", campaignIds)
      .order("position", { ascending: true });

    if (campaignGoalError) {
      console.error("Failed to load campaign goals for priority editor", campaignGoalError);
      campaignGoalErrorMessage =
        campaignGoalError.message || "Unable to load Campaign Goals.";
    } else {
      campaignGoals = (campaignGoalData ?? []) as CampaignGoalRow[];
    }
  }

  const goals = (goalData ?? []) as GoalRow[];
  const habits = (habitData ?? []) as HabitRow[];
  const allMonuments = (allMonumentData ?? []) as MonumentRow[];
  const allSkills = (allSkillData ?? []) as SkillMetadataRow[];
  const timeBlockRows = (timeBlockData ?? []) as DayTypeTimeBlockFilterRow[];
  const dayTypeTimeBlockIds = timeBlockRows.map((row) => row.id).filter(Boolean);
  const [
    allowedHabitTypesResult,
    allowedSkillsResult,
    allowedAreasResult,
    allowedMonumentsResult,
  ] =
    !timeBlockError && dayTypeTimeBlockIds.length > 0
      ? await Promise.all([
          supabase
            .from("day_type_time_block_allowed_habit_types")
            .select("day_type_time_block_id,habit_type")
            .in("day_type_time_block_id", dayTypeTimeBlockIds),
          supabase
            .from("day_type_time_block_allowed_skills")
            .select("day_type_time_block_id,skill_id")
            .in("day_type_time_block_id", dayTypeTimeBlockIds),
          supabase
            .from("day_type_time_block_allowed_areas")
            .select("day_type_time_block_id,area_id")
            .in("day_type_time_block_id", dayTypeTimeBlockIds),
          supabase
            .from("day_type_time_block_allowed_monuments")
            .select("day_type_time_block_id,monument_id")
            .in("day_type_time_block_id", dayTypeTimeBlockIds),
        ])
      : [
          { data: [] as DayTypeTimeBlockAllowedHabitTypeRow[] | null, error: null },
          { data: [] as DayTypeTimeBlockAllowedSkillRow[] | null, error: null },
          { data: [] as DayTypeTimeBlockAllowedAreaRow[] | null, error: null },
          { data: [] as DayTypeTimeBlockAllowedMonumentRow[] | null, error: null },
        ];

  if (allowedHabitTypesResult.error) {
    console.error(
      "Failed to load Time Block Habit constraints for priority editor",
      allowedHabitTypesResult.error
    );
  }
  if (allowedSkillsResult.error) {
    console.error(
      "Failed to load Time Block Skill constraints for priority editor",
      allowedSkillsResult.error
    );
  }
  if (allowedAreasResult.error) {
    console.error(
      "Failed to load Time Block Area constraints for priority editor",
      allowedAreasResult.error
    );
  }
  if (allowedMonumentsResult.error) {
    console.error(
      "Failed to load Time Block Monument constraints for priority editor",
      allowedMonumentsResult.error
    );
  }
  const skillIds = Array.from(
    new Set(goals.flatMap((goal) => collectGoalSkillIds(goal)))
  );
  const skillsById = new Map<string, SkillMetadataRow>();

  if (!allSkillError) {
    for (const skill of allSkills) {
      if (skill.id) {
        skillsById.set(skill.id, skill);
      }
    }
  } else if (skillIds.length > 0) {
    const { data: skillData, error: skillError } = await supabase
      .from("skills")
      .select("id,name,icon,monument_id,cat_id,sort_order")
      .eq("user_id", userId)
      .in("id", skillIds);

    if (skillError) {
      console.error("Failed to load skills for priority editor", skillError);
    } else {
      for (const skill of (skillData ?? []) as SkillMetadataRow[]) {
        if (skill.id) {
          skillsById.set(skill.id, skill);
        }
      }
    }
  }

  const habitSkillIds = Array.from(
    new Set(
      habits
        .map((habit) =>
          typeof habit.skill_id === "string" && habit.skill_id.trim()
            ? habit.skill_id.trim()
            : null
        )
        .filter((skillId): skillId is string => Boolean(skillId))
    )
  );
  const areaIdByHabitSkillId = new Map<string, string>();
  let habitAreaSkillErrorMessage: string | null = null;
  if (habitSkillIds.length > 0) {
    const { data: habitAreaSkillData, error: habitAreaSkillError } =
      await supabase
        .from("area_skills")
        .select("area_id,skill_id")
        .eq("user_id", userId)
        .in("skill_id", habitSkillIds);

    if (habitAreaSkillError) {
      console.error(
        "Failed to load Habit Skill Area metadata for priority editor",
        habitAreaSkillError
      );
      habitAreaSkillErrorMessage =
        habitAreaSkillError.message || "Unable to load Habit Area metadata.";
    } else {
      for (const row of (habitAreaSkillData ?? []) as HabitAreaSkillRow[]) {
        const skillId =
          typeof row.skill_id === "string" && row.skill_id.trim()
            ? row.skill_id.trim()
            : null;
        const areaId =
          typeof row.area_id === "string" && row.area_id.trim()
            ? row.area_id.trim()
            : null;
        if (!skillId || !areaId || areaIdByHabitSkillId.has(skillId)) continue;
        areaIdByHabitSkillId.set(skillId, areaId);
      }
    }
  }

  const monumentIds = Array.from(
    new Set(
      [
        ...goals.map((goal) => goal.monument_id),
        ...campaigns.map((campaign) => campaign.primary_monument_id),
        ...habits.flatMap((habit) => {
          const skill = firstRelatedRow(habit.skill);
          const goal = firstRelatedRow(habit.goal);
          return [skill?.monument_id, goal?.monument_id];
        }),
      ].filter((id): id is string => Boolean(id))
    )
  );
  const monumentsById = new Map<string, MonumentRow>();

  if (!allMonumentError) {
    for (const monument of allMonuments) {
      monumentsById.set(monument.id, monument);
    }
  } else if (monumentIds.length > 0) {
    const { data: monumentData, error: monumentError } = await supabase
      .from("monuments")
      .select("id,title,emoji")
      .eq("user_id", userId)
      .in("id", monumentIds);

    if (monumentError) {
      console.error("Failed to load monuments for priority editor", monumentError);
    } else {
      for (const monument of (monumentData ?? []) as MonumentRow[]) {
        monumentsById.set(monument.id, monument);
      }
    }
  }

  const fetchErrorMessages = [];
  if (allMonumentError) {
    fetchErrorMessages.push(
      `Monuments select error: ${
        allMonumentError.message || "Unable to load Monument options."
      }`
    );
  }
  if (allSkillError) {
    fetchErrorMessages.push(
      `Skills select error: ${allSkillError.message || "Unable to load Skill options."}`
    );
  }
  if (skillCategoryError) {
    fetchErrorMessages.push(
      `Skill categories select error: ${
        skillCategoryError.message || "Unable to load Skill categories."
      }`
    );
  }
  if (timeBlockError) {
    fetchErrorMessages.push(
      `Time Blocks select error: ${
        timeBlockError.message || "Unable to load Time Blocks."
      }`
    );
  }
  if (allowedHabitTypesResult.error) {
    fetchErrorMessages.push(
      `Time Block Habit constraints select error: ${
        allowedHabitTypesResult.error.message ||
        "Unable to load Time Block Habit constraints."
      }`
    );
  }
  if (allowedSkillsResult.error) {
    fetchErrorMessages.push(
      `Time Block Skill constraints select error: ${
        allowedSkillsResult.error.message ||
        "Unable to load Time Block Skill constraints."
      }`
    );
  }
  if (allowedMonumentsResult.error) {
    fetchErrorMessages.push(
      `Time Block Monument constraints select error: ${
        allowedMonumentsResult.error.message ||
        "Unable to load Time Block Monument constraints."
      }`
    );
  }
  if (goalError) {
    fetchErrorMessages.push(
      `Goals select error: ${goalError.message || "Unable to load Goals."}`
    );
  }
  if (habitError) {
    fetchErrorMessages.push(
      `Habits select error: ${habitError.message || "Unable to load Habits."}`
    );
  }
  if (habitAreaSkillErrorMessage) {
    fetchErrorMessages.push(
      `Habit Area metadata select error: ${habitAreaSkillErrorMessage}`
    );
  }
  if (campaignErrorMessage) {
    fetchErrorMessages.push(`Campaigns select error: ${campaignErrorMessage}`);
  }
  if (campaignGoalErrorMessage) {
    fetchErrorMessages.push(`Campaign Goals select error: ${campaignGoalErrorMessage}`);
  }

  const nonCompletedGoals = goals.filter((goal) => !isCompletedGoal(goal.status));
  const globalPriorityItems = buildGlobalPriorityItems({
    goals: nonCompletedGoals,
    campaigns,
    campaignGoals,
    monumentsById,
    skillsById,
  });
  const habitItems = sortHabitRoadmapItems(
    habits
      .filter((habit) => !habit.circle_id)
      .map((habit) =>
        normalizeHabit(habit, monumentsById, areaIdByHabitSkillId, skillsById)
      )
  );
  const monumentFilterOptions = allMonuments
    .map(createMonumentFilterOption)
    .filter((option): option is UserPriorityFilterOptionData => Boolean(option));
  const areaFilterOptions = createAreaFilterOptions();
  const skillFilterOptions = allSkills
    .map(createSkillFilterOption)
    .filter((option): option is UserPriorityFilterOptionData => Boolean(option));
  const skillCategoryOptions = ((skillCategoryData ?? []) as SkillCategoryRow[])
    .map(createSkillCategoryOption)
    .filter((option): option is UserPrioritySkillCategoryData => Boolean(option));
  const timeBlockFilterOptions = buildPriorityTimeBlockFilterOptions(
    timeBlockRows,
    (allowedHabitTypesResult.data ??
      []) as DayTypeTimeBlockAllowedHabitTypeRow[],
    (allowedSkillsResult.data ?? []) as DayTypeTimeBlockAllowedSkillRow[],
    (allowedAreasResult.data ?? []) as DayTypeTimeBlockAllowedAreaRow[],
    (allowedMonumentsResult.data ??
      []) as DayTypeTimeBlockAllowedMonumentRow[]
  );

  return {
    userId,
    initialGlobalPriorityItems: globalPriorityItems,
    initialHabitItems: habitItems,
    initialAreaOptions: areaFilterOptions,
    initialMonumentOptions: monumentFilterOptions,
    initialSkillOptions: skillFilterOptions,
    initialSkillCategories: skillCategoryOptions,
    initialTimeBlockOptions: timeBlockFilterOptions,
    initialError: fetchErrorMessages.length ? fetchErrorMessages.join(" ") : null,
  };
}
