import { AREAS, getAreaById, type AreaConfig } from "@/config/areas";
import type { Monument } from "@/lib/queries/monuments";
import { resolveScheduleEventSkillContext } from "@/lib/schedule/eventSkillContext";
import type { Json } from "@/types/supabase";
import type { GoalRow, MatrixHabit, MatrixEvent } from "./scheduledEvents";

export const UNLINKED_GROUP_KEY = "__unlinked__";
const areaOrder = new Map(AREAS.map(area => [`area:${area.id}`, area.sortOrder]));

type GroupLabel = { key: string; title: string; emoji: string | null };

export function compareAreaMonumentGroups(a: GroupLabel, b: GroupLabel) {
  if (a.key === b.key) return 0;
  if (a.key === UNLINKED_GROUP_KEY) return 1;
  if (b.key === UNLINKED_GROUP_KEY) return -1;
  const rank = (key: string) => areaOrder.get(key) ?? Infinity;
  return rank(a.key) - rank(b.key) || a.title.localeCompare(b.title);
}

type Card = Pick<MatrixEvent, "monumentId" | "skillIds"> &
  Partial<Pick<MatrixEvent, "instance" | "goal" | "habit" | "routine" | "projectTasks">>;

function isRecord(value: Json | undefined): value is Record<string, Json | undefined> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function createAreaMonumentGrouper({
  monuments, goals, skillIdToMonumentId, areaSkills,
}: {
  monuments: Monument[];
  goals: ReadonlyMap<string, GoalRow>;
  skillIdToMonumentId: ReadonlyMap<string, string>;
  areaSkills: { area_id: string; skill_id: string }[];
}) {
  const byId = new Map(monuments.map(monument => [monument.id, monument]));
  const bySkill = new Map<string, AreaConfig>();
  for (const row of areaSkills) {
    const area = getAreaById(row.area_id);
    if (area && area.sortOrder < (bySkill.get(row.skill_id)?.sortOrder ?? Infinity)) {
      bySkill.set(row.skill_id, area);
    }
  }

  // Resolve the whole presentation card without changing completion or XP ownership.
  function resolve(card: Card): GroupLabel {
    let monument = card.monumentId ? byId.get(card.monumentId) : undefined;
    let area: AreaConfig | null = null;
    const skills = new Set(card.skillIds);
    function addGoal(id: Json | undefined) {
      const goal = typeof id === "string" ? goals.get(id) : undefined;
      if (goal?.monument_id) monument ??= byId.get(goal.monument_id);
      area ??= getAreaById(goal?.area_id);
    }
    function addHabit(habit: MatrixHabit) {
      if (habit.monumentId) monument ??= byId.get(habit.monumentId);
      addGoal(habit.goal_id);
      if (habit.skill_id) skills.add(habit.skill_id);
    }
    function addMetadata(metadata: Json | undefined) {
      if (!isRecord(metadata)) return;
      for (const data of [metadata, metadata.context]) {
        if (!isRecord(data)) continue;
        const id = data.monumentId ?? data.monument_id;
        if (typeof id === "string") monument ??= byId.get(id);
        addGoal(data.goalId ?? data.goal_id);
        const areaId = data.areaId ?? data.area_id;
        if (typeof areaId === "string") area ??= getAreaById(areaId);
      }
      for (const id of resolveScheduleEventSkillContext(metadata).skillIds) skills.add(id);
    }

    // Project cards (including synthetic cards built from tasks) carry the
    // project's id in goal.id and the actual goal in parentGoalId.
    addGoal(card.goal?.parentGoalId);
    if (card.habit) addHabit(card.habit);
    const members = card.routine?.habits ?? [];
    for (const member of members) addHabit(member.sourceHabit);
    addMetadata(card.instance?.metadata);
    for (const member of members) addMetadata(member.sourceInstance?.metadata);
    for (const task of card.projectTasks ?? []) {
      if (task.skillId) skills.add(task.skillId);
      addMetadata(task.sourceInstance.metadata);
    }
    for (const skill of skills) {
      const id = skillIdToMonumentId.get(skill);
      if (id) monument ??= byId.get(id);
      area ??= bySkill.get(skill) ?? null;
    }
    if (monument) return { key: monument.id, title: monument.title, emoji: monument.emoji };
    if (area) return { key: `area:${area.id}`, title: area.label, emoji: area.emoji };
    return { key: UNLINKED_GROUP_KEY, title: "Unlinked", emoji: null };
  }

  return function group<T extends Card>(items: T[]) {
    const groups = new Map<string, GroupLabel & { items: T[] }>();
    for (const item of items) {
      const label = resolve(item);
      const existing = groups.get(label.key);
      if (existing) existing.items.push(item);
      else groups.set(label.key, { ...label, items: [item] });
    }
    return Array.from(groups.values()).sort(compareAreaMonumentGroups);
  };
}
