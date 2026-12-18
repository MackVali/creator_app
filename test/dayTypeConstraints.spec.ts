import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";
import {
  createConstraintQueue, defaultConstraints, readConstraints, saveConstraints,
  toggleSelection, type BlockConstraints,
} from "@/lib/scheduler/dayTypeConstraints";

const work: BlockConstraints = {
  location: { id: "office", value: "WORK", label: "Work" },
  type: "PRACTICE",
  habits: new Set(["CHORE"]),
  skills: new Set(["a", "b"]),
  areas: new Set(["health"]),
  monuments: new Set(["goal"]),
};

// Exercise the real Supabase query builder against an in-memory REST endpoint.
function fixture() {
  const links = ["mon", "tue"].map((day) => ({
    id: day + "-link", day_type_id: day, time_block_id: "shared", user_id: "user",
    energy: "HIGH", location_context_id: null as string | null,
  }));
  type Row = Record<string, unknown>;
  const tables: Record<string, Row[]> = { day_type_time_blocks: links };
  const mutations: string[] = [];
  let failInsert = false;
  const client = createClient<Database>("https://test.supabase.co", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").pop()!;
        const rows = tables[table] ??= [];
        const matches = rows.filter((row) => [...url.searchParams].every(([key, filter]) => {
          if (key === "select") return true;
          if (filter.startsWith("eq.")) return row[key] === filter.slice(3);
          return filter.slice(4, -1).split(",").includes(String(row[key]));
        }));
        const method = init?.method;
        if (method === "GET") return Response.json(matches);
        mutations.push(method + " " + table);
        if (method === "PATCH") {
          if (matches.length !== 1) return Response.json({ message: "Missing link" }, { status: 406 });
          Object.assign(matches[0], JSON.parse(String(init?.body)));
          return Response.json(matches[0]);
        }
        if (method === "POST") {
          if (failInsert) return Response.json({ message: "Failed insert" }, { status: 403 });
          rows.push(...JSON.parse(String(init?.body)));
        } else if (method === "DELETE") {
          tables[table] = rows.filter((row) => !matches.includes(row));
        }
        return new Response(null, { status: 204 });
      },
    },
  });
  vi.spyOn(client.auth, "getUser").mockResolvedValue({
    data: { user: { id: "user" } }, error: null,
  } as Awaited<ReturnType<typeof client.auth.getUser>>);
  return {
    links, mutations,
    fail(value: boolean) { failInsert = value; },
    save: (settings: BlockConstraints, day = "mon") =>
      saveConstraints(client, day, "shared", settings, []),
    refresh: () => readConstraints(client, links.map((row) => ({
      ...row, location_context: row.location_context_id ? work.location : null,
    }))),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Day Type constraints", () => {
  it("hydrates without writing and restores every selection after refresh", async () => {
    const db = fixture();
    expect((await db.refresh()).get("mon-link")).toEqual(defaultConstraints);
    expect(db.mutations).toEqual([]);
    await db.save(work);
    expect((await db.refresh()).get("mon-link")).toEqual(work);
    expect(db.links[0].energy).toBe("HIGH");
    expect(db.mutations).not.toContain("POST time_blocks");
    expect(db.mutations).not.toContain("POST day_type_time_blocks");
  });

  it("persists removals, Anywhere, empty lists and Allow All without changing another day", async () => {
    const db = fixture();
    await db.save(work, "tue");
    await db.save(work);
    const cleared = {
      ...work, location: null, skills: toggleSelection(work.skills!, "a"),
      habits: new Set<string>(), areas: new Set<string>(), monuments: new Set<string>(),
    };
    await db.save(cleared);
    expect((await db.refresh()).get("mon-link")).toEqual(cleared);
    await db.save(defaultConstraints);
    const loaded = await db.refresh();
    expect(loaded.get("mon-link")).toEqual(defaultConstraints);
    expect(loaded.get("tue-link")).toEqual(work);
    expect(db.mutations.filter((op) => op.startsWith("DELETE"))).toHaveLength(5);
  });

  it("debounces each relationship independently", async () => {
    vi.useFakeTimers();
    const queue = createConstraintQueue(vi.fn());
    const save = vi.fn(async (value: string) => { void value; });
    queue.schedule("mon:shared", () => save("old"));
    queue.schedule("tue:shared", () => save("tue"));
    await vi.advanceTimersByTimeAsync(300);
    queue.schedule("mon:shared", () => save("new"));
    await vi.advanceTimersByTimeAsync(100);
    expect(save.mock.calls).toEqual([["tue"]]);
    await vi.advanceTimersByTimeAsync(300);
    expect(save.mock.calls).toEqual([["tue"], ["new"]]);
  });

  it("waits for in-flight and newer edits before switching Day Types", async () => {
    vi.useFakeTimers();
    const db = fixture();
    const queue = createConstraintQueue(vi.fn());
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    queue.schedule("mon:shared", async () => { await gate; await db.save(work); });
    await vi.advanceTimersByTimeAsync(400);
    const latest = { ...work, skills: new Set(["final"]) };
    queue.schedule("mon:shared", () => db.save(latest));
    await vi.advanceTimersByTimeAsync(500);
    const switchDay = queue.flush();
    expect(db.mutations).toEqual([]);
    release();
    expect(await switchDay).toBe(true);
    expect((await db.refresh()).get("mon-link")).toEqual(latest);
    expect(queue.dirty).toBe(false);
  });

  it("reports a failed whitelist write, blocks leaving and retries the pending snapshot", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fixture();
    const report = vi.fn();
    const queue = createConstraintQueue(report);
    db.fail(true);
    queue.schedule("mon:shared", () => db.save(work));
    expect(await queue.flush()).toBe(false);
    expect(report).toHaveBeenLastCalledWith(true);
    expect(queue.dirty).toBe(true);
    db.fail(false);
    expect(await queue.flush()).toBe(true);
    expect(report).toHaveBeenLastCalledWith(false);
    expect((await db.refresh()).get("mon-link")).toEqual(work);
  });
});
