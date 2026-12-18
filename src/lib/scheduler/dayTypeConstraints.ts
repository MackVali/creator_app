import type { BlockType } from "@/components/schedule/DayType24hPreview";
import type { LocationContextOption } from "@/lib/hooks/useLocationContexts";
import { normalizeLocationValue, resolveLocationContextId } from "@/lib/location-metadata";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";

type Client = SupabaseClient<Database>;

// null means Allow All. An empty set deliberately allows nothing.
export type BlockConstraints = {
  location: LocationContextOption | null;
  type: BlockType;
  habits: Set<string> | null;
  skills: Set<string> | null;
  areas: Set<string> | null;
  monuments: Set<string> | null;
};

export const defaultConstraints: BlockConstraints = {
  location: null, type: "FOCUS", habits: null, skills: null, areas: null, monuments: null,
};

export function toggleSelection(values: Set<string>, id: string) {
  const next = new Set(values);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export async function constraintColumns(
  client: Client, userId: string, settings: BlockConstraints, options: LocationContextOption[]
) {
  const { location } = settings;
  const value = normalizeLocationValue(location?.value ?? location?.label);
  let locationId = null;
  if (location && value && value !== "ANY" && location.id !== "__any__") {
    // Offline/default options use their value as a placeholder ID.
    const match = options.find((option) => normalizeLocationValue(option.value) === value);
    locationId = location.id && location.id !== value
      ? location.id
      : match?.id && match.id !== match.value
        ? match.id
        : await resolveLocationContextId(client, userId, value);
    if (!locationId) throw new Error("Unable to resolve location");
  }
  return {
    location_context_id: locationId,
    block_type: settings.type,
    allow_all_habit_types: settings.habits === null,
    allow_all_skills: settings.skills === null,
    allow_all_areas: settings.areas === null,
    allow_all_monuments: settings.monuments === null,
  };
}

const lists = [
  ["habits", "day_type_time_block_allowed_habit_types", "habit_type"],
  ["skills", "day_type_time_block_allowed_skills", "skill_id"],
  ["areas", "day_type_time_block_allowed_areas", "area_id"],
  ["monuments", "day_type_time_block_allowed_monuments", "monument_id"],
] as const;

export async function syncWhitelists(
  client: Client, userId: string, linkId: string, settings: BlockConstraints, newLink = false
) {
  // Add before removing so a failed insert leaves existing selections intact.
  for (const [field, table, column] of lists) {
    const wanted = new Set<string>();
    settings[field]?.forEach((value) => {
      const id = value.trim();
      if (id) wanted.add(field === "habits" ? id.toUpperCase() : id);
    });
    const existing = new Set<string>();
    if (!newLink) {
      const { data, error } = await client.from(table).select(column)
        .eq("day_type_time_block_id", linkId)
        .overrideTypes<Record<string, string>[], { merge: false }>();
      if (error) throw error;
      for (const row of data ?? []) existing.add(row[column]);
    }
    const additions = [...wanted].filter((id) => !existing.has(id));
    if (additions.length) {
      type Insert = Database["public"]["Tables"][typeof table]["Insert"];
      const rows = additions.map((id) => ({
        user_id: userId, day_type_time_block_id: linkId, [column]: id,
      } as Insert));
      const { error } = await client.from(table).insert(rows);
      if (error) throw error;
    }
    const removed = [...existing].filter((id) => !wanted.has(id));
    if (removed.length) {
      const { error } = await client.from(table).delete()
        .eq("day_type_time_block_id", linkId).in(column, removed);
      if (error) throw error;
    }
  }
}

export async function saveConstraints(
  client: Client, dayTypeId: string, blockId: string,
  settings: BlockConstraints, options: LocationContextOption[]
) {
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) throw error ?? new Error("Sign in to save constraints");
  const columns = await constraintColumns(client, user.id, settings, options);
  const result = await client.from("day_type_time_blocks").update(columns)
    .eq("user_id", user.id).eq("day_type_id", dayTypeId).eq("time_block_id", blockId)
    .select("id").single();
  if (result.error || !result.data?.id) throw result.error ?? new Error("Missing block link");
  await syncWhitelists(client, user.id, result.data.id, settings);
}

type DayTypeBlockLink = {
  id: string;
  location_context?: { value?: string | null; label?: string | null } | null;
  block_type?: string | null;
  location_context_id?: string | null;
  allow_all_habit_types?: boolean | null;
  allow_all_skills?: boolean | null;
  allow_all_areas?: boolean | null;
  allow_all_monuments?: boolean | null;
};

function normalizeHabitTypeValue(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
}

export async function readConstraints(supabase: Client, links: DayTypeBlockLink[]) {
  const byLink = new Map<string, BlockConstraints>();
  for (const row of links) {
    const settings: BlockConstraints = {
      type: (row.block_type as BlockType) ?? "FOCUS",
      location: null,
      habits: row.allow_all_habit_types === false ? new Set() : null,
      skills: row.allow_all_skills === false ? new Set() : null,
      areas: row.allow_all_areas === false ? new Set() : null,
      monuments: row.allow_all_monuments === false ? new Set() : null,
    };

    byLink.set(row.id, settings);
    if (row.location_context_id) {
      const locationContext = row.location_context;
      const value =
        typeof locationContext?.value === "string"
          ? locationContext.value.trim().toUpperCase()
          : null;
      const label =
        typeof locationContext?.label === "string" ? locationContext.label.trim() : value;
      settings.location = {
        id: row.location_context_id,
        value: value ?? row.location_context_id,
        label: label ?? row.location_context_id,
      };
    }
  }
  const dttbIds = Array.from(byLink.keys());
  if (dttbIds.length > 0) {
    const [habitWhitelist, skillWhitelist, areaWhitelist, monumentWhitelist] = await Promise.all([
      supabase
        .from("day_type_time_block_allowed_habit_types")
        .select("day_type_time_block_id, habit_type")
        .in("day_type_time_block_id", dttbIds),
      supabase
        .from("day_type_time_block_allowed_skills")
        .select("day_type_time_block_id, skill_id")
        .in("day_type_time_block_id", dttbIds),
      supabase
        .from("day_type_time_block_allowed_areas")
        .select("day_type_time_block_id, area_id")
        .in("day_type_time_block_id", dttbIds),
      supabase
        .from("day_type_time_block_allowed_monuments")
        .select("day_type_time_block_id, monument_id")
        .in("day_type_time_block_id", dttbIds),
    ]);
    if (habitWhitelist.error) throw habitWhitelist.error;
    if (skillWhitelist.error) throw skillWhitelist.error;
    if (areaWhitelist.error) throw areaWhitelist.error;
    if (monumentWhitelist.error) throw monumentWhitelist.error;

    for (const row of habitWhitelist.data ?? []) {
      const value = normalizeHabitTypeValue(row.habit_type);
      if (value) byLink.get(row.day_type_time_block_id)?.habits?.add(value);
    }
    for (const row of skillWhitelist.data ?? []) {
      if (row.skill_id) byLink.get(row.day_type_time_block_id)?.skills?.add(row.skill_id.trim());
    }
    for (const row of areaWhitelist.data ?? []) {
      if (row.area_id) byLink.get(row.day_type_time_block_id)?.areas?.add(row.area_id.trim());
    }
    for (const row of monumentWhitelist.data ?? []) {
      if (row.monument_id) byLink.get(row.day_type_time_block_id)?.monuments?.add(row.monument_id.trim());
    }
  }
  return byLink;
}

type Write = () => Promise<void>;
type Pending = {
  write: Write;
  timer?: ReturnType<typeof setTimeout>;
  running?: Promise<boolean>;
  failed?: boolean;
};

export function createConstraintQueue(reportFailure: (failed: boolean) => void) {
  const pending = new Map<string, Pending>();

  function drain(key: string, entry: Pending): Promise<boolean> {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (entry.running) return entry.running;
    entry.running = (async () => {
      const write = entry.write;
      try {
        await Promise.resolve().then(write);
        entry.failed = false;
        if (entry.write === write) pending.delete(key);
        return true;
      } catch (error) {
        console.error("Failed to save time block constraints", error);
        entry.failed = true;
        return false;
      } finally {
        entry.running = undefined;
        reportFailure([...pending.values()].some((item) => item.failed));
        if (entry.write !== write && !entry.timer) void drain(key, entry);
      }
    })();
    return entry.running;
  }

  return {
    get dirty() { return pending.size > 0; },
    schedule(key: string, write: Write) {
      const entry: Pending = pending.get(key) ?? { write };
      pending.set(key, entry);
      entry.write = write;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => void drain(key, entry), 400);
    },
    async flush() {
      while (pending.size) {
        const results = await Promise.all([...pending].map(([key, entry]) => drain(key, entry)));
        if (results.includes(false)) return false;
      }
      return true;
    },
  };
}
