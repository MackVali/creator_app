// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { GlobalMyList } from "@/components/my-list/GlobalMyList";
import { setSourceItemPinned } from "@/lib/my-list/pinnedSourceItems";

const db = vi.hoisted(() => ({
  task: {
    id: "t", name: "Draft", project_id: "p", goal_id: null, skill_id: "s" as string | null,
    stage: "PREPARE", completed_at: null as string | null,
  },
  extraTasks: [] as Record<string, string>[],
  extraProjects: [] as Record<string, string>[],
  pins: [] as Record<string, string>[],
  writes: [] as Record<string, string>[],
  projectCompletion: vi.fn(),
  complete: vi.fn(),
  visual: vi.fn(),
}));

vi.mock("@/lib/projects/projectCompletion", () => ({ recordProjectCompletion: db.projectCompletion }));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../../components/auth/AuthProvider", () => ({
  useAuth: () => ({ ready: true, user: { id: "u" } }),
}));
vi.mock("@/app/(app)/schedule/matrix/MatrixContent", () => ({ MatrixContent: () => null }));
vi.mock("@/lib/data/cats", () => ({ getCatsForUser: async () => [] }));
vi.mock("@/lib/data/skills", () => ({
  getSkillsForUser: async () => [{ id: "s", name: "Writing", icon: "✍️" }],
}));
vi.mock("@/lib/haptics/creatorHaptics", () => ({
  hapticPress: vi.fn(), hapticComplete: db.complete, hapticWarningPattern: vi.fn(),
}));
vi.mock("@/lib/effects/creatorXpRewardVisual", () => ({
  dispatchCreatorXpRewardVisual: db.visual,
}));
vi.mock("@/lib/my-list/myListListsStorage", async (original) => ({
  ...(await original<typeof import("@/lib/my-list/myListListsStorage")>()),
  loadMyListLists: async () => [],
}));
vi.mock("@/lib/todos/todosStorage", () => ({ loadTodos: async () => [] }));
vi.mock("@/lib/supabase", () => ({
  getSupabaseBrowser: () => ({
    from(table: string) {
      const tables: Record<string, Record<string, string | null>[]> = {
        tasks: [db.task, ...db.extraTasks],
        my_list_items: db.pins,
        goals: [{ id: "g", name: "Book", area_id: "mind", global_rank: "8" },
                { id: "g2", name: "Run", area_id: "body", global_rank: "1", status: "COMPLETED" }],
        habits: [{ id: "h", name: "Journal", skill_id: "s" }],
        projects: [{ id: "p", name: "Chapter", goal_id: "g" },
                   { id: "p2", name: "Training", goal_id: "g2", stage: "RELEASE" }, ...db.extraProjects],
      };
      return {
        data: tables[table] ?? [], error: null,
        update(values: Partial<typeof db.task>) {
          if (table === "projects") return this;
          expect(table).toBe("tasks");
          Object.assign(db.task, values);
          return this;
        },
        insert(row: Record<string, string>) {
          db.writes.push(row);
          return this;
        },
        select() { return this; },
        eq(key: string, value: string) {
          if (table === "my_list_items" || key === "project_id") {
            this.data = this.data.filter((row) => row[key] === value);
          }
          return this;
        },
        order() { return this; }, not() { return this; },
        in(key: string, ids: string[]) {
          this.data = this.data.filter((row) => ids.includes(row[key] ?? ""));
          return this;
        },
      };
    },
  }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => {
  db.extraProjects = [];
  db.extraTasks = [];
  db.pins = [];
  db.writes = [];
  Object.assign(db.task, { stage: "PREPARE", skill_id: "s", completed_at: null });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.body.innerHTML = "";
});

it("hydrates area pins before the write resolves and toggles a project-only task across reopen and reload", async () => {
  vi.stubGlobal("scrollTo", vi.fn());
  const request = vi.fn(async () => ({
    ok: true, json: async () => ({ inserted: 1, surge: { title: "Writing" } }),
  }));
  vi.stubGlobal("fetch", request);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const click = async (selector: string) => {
    const element = container.querySelector<HTMLElement>(selector);
    expect(element, selector).toBeTruthy();
    await act(async () => element!.click());
  };
  const mount = async (key: string) => {
    await act(async () => root.render(React.createElement(GlobalMyList, {
      key, useFullExpandedHeight: false,
    })));
    await click('[aria-label="Open My List"]');
  };
  const expand = async () => {
    await click('[aria-controls="pinned-goal-projects:g"]');
    await click('[aria-label="Expand tasks for Chapter"]');
  };
  const checkbox = () => container.querySelector<HTMLInputElement>("#my-list-goal-task-t")!;
  const pins = [
    { sourceType: "GOAL", sourceId: "g", sortOrder: 0 },
    { sourceType: "PROJECT", sourceId: "p2", sortOrder: 1 },
    { sourceType: "HABIT", sourceId: "h", sortOrder: 2 },
  ] as const;
  await mount("initial");
  await act(async () => {
    for (const pin of pins) setSourceItemPinned({ ...pin, userId: "u", pinned: true });
    window.dispatchEvent(new CustomEvent("creator:entity-saved"));
  });
  expect(container.textContent).toContain("🧠Book");
  expect(container.textContent).toContain("🦾Training");
  expect(container.textContent).toContain("✍️Journal");
  await vi.waitFor(() => expect(db.writes).toHaveLength(pins.length));
  db.pins = [...db.writes];
  await expand();
  expect(container.textContent).toContain("✍️Chapter");
  expect(container.textContent).toContain("✍️Draft");
  expect(checkbox().disabled).toBe(false);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  request.mockImplementationOnce(async () => {
    await gate;
    return { ok: true, json: async () => ({ inserted: 1, surge: { title: "Writing" } }) };
  });
  await click('label[for="my-list-goal-task-t"]');
  expect(checkbox().checked).toBe(true);
  expect(checkbox().disabled).toBe(true);
  expect(db.task.completed_at).toBeNull();
  await act(async () => release());
  expect(checkbox().disabled).toBe(false);
  expect(checkbox().checked).toBe(true);
  expect(db.task.stage).toBe("PERFECT");
  expect(db.task.completed_at).toBeTruthy();
  expect(db.complete).toHaveBeenCalledOnce();
  expect(db.visual).toHaveBeenCalledOnce();
  await click('[aria-label="Close My List"]');
  await click('[aria-label="Open My List"]');
  expect(container.textContent).toContain("🦾Training");
  expect(checkbox()).toBeNull();
  expect(container.querySelector('[aria-label="Collapse tasks for Chapter"]')).toBeTruthy();
  await click('[id="pinned-goal-projects:g"] button[aria-expanded="false"]');
  expect(checkbox().checked).toBe(true);
  window.localStorage.clear();
  await mount("refresh");
  expect(container.textContent).toContain("🧠Book");
  await expand();
  expect(checkbox()).toBeNull();
  await click('[id="pinned-goal-projects:g"] button[aria-expanded="false"]');
  expect(checkbox().checked).toBe(true);
  await click('label[for="my-list-goal-task-t"]');
  expect(checkbox().checked).toBe(false);
  expect(db.task.completed_at).toBeNull();
  expect(request).toHaveBeenLastCalledWith("/api/xp/reverse", expect.objectContaining({
    body: JSON.stringify({ occurrenceStem: "task:t:complete" }),
  }));
  db.task.skill_id = null;
  await mount("no-skill");
  await expand();
  expect(container.textContent).toContain("🧠Draft");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  request.mockResolvedValueOnce({
    ok: true, json: async () => ({ inserted: 1, surge: { title: "Writing" } }),
  }).mockRejectedValueOnce(new Error("XP unavailable"));
  await click('label[for="my-list-goal-task-t"]');
  expect(checkbox().checked).toBe(false);
  expect(checkbox().disabled).toBe(false);
  expect(db.task.completed_at).toBeNull();
  expect(error).toHaveBeenCalledWith("My List task completion failed", expect.any(Error));
  error.mockRestore();
  await click('label[for="my-list-goal-task-t"]');
  expect(checkbox().checked).toBe(true);
  expect(db.task.stage).toBe("PERFECT");
  expect(db.task.skill_id).toBeNull();
  await act(async () => root.unmount());
});

it("ranks siblings, isolates completed toggles and reveals all direct children of completed parents", async () => {
  vi.stubGlobal("scrollTo", vi.fn());
  db.extraProjects = [
    { id: "a", goal_id: "g", name: "Alpha", global_rank: "9", priority: "HIGH" },
    { id: "z", goal_id: "g", name: "Zulu", global_rank: "2", priority: "LOW" },
    { id: "low", goal_id: "g", name: "Low", priority: "LOW" },
    { id: "urgent", goal_id: "g", name: "Urgent", priority: "CRITICAL" },
    { id: "done", goal_id: "g", name: "Released", stage: "RELEASE", global_rank: "6" },
    { id: "other", goal_id: "g", name: "Shipped", completed_at: "2025-01-01", global_rank: "3" },
  ];
  db.extraTasks = [
    { id: "a1", project_id: "a", name: "Alpha done", stage: "PERFECT" },
    { id: "z1", project_id: "z", name: "Later", completed_at: "2026-01-02", created_at: "2026-01-02" },
    { id: "z2", project_id: "z", name: "Earlier", stage: "PERFECT", created_at: "2026-01-01" },
    { id: "d1", project_id: "done", name: "Unfinished", stage: "PREPARE" },
    { id: "d2", project_id: "done", name: "Finished", stage: "PERFECT" },
    { id: "run", project_id: "p2", name: "Race", stage: "PERFECT" },
  ];
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(GlobalMyList, { useFullExpandedHeight: false })));
  const click = async (selector: string) => {
    const button = container.querySelector<HTMLElement>(selector);
    expect(button, selector).toBeTruthy();
    await act(async () => button!.click());
  };
  await click('[aria-label="Open My List"]');
  await act(async () => {
    for (const sourceId of ["g", "g2", "p2"]) {
      setSourceItemPinned({ userId: "u", sourceType: sourceId === "p2" ? "PROJECT" : "GOAL", sourceId, pinned: true });
    }
    window.dispatchEvent(new CustomEvent("creator:entity-saved"));
  });
  expect(container.textContent).toMatch(/Run.*Book/);
  await click('[aria-controls="pinned-goal-projects:g"]');
  const goal = container.querySelector('[id="pinned-goal-projects:g"]')!;
  expect(goal.textContent).toMatch(/Zulu.*Alpha.*Urgent.*Low.*Show completed$/);
  expect(goal.textContent).not.toContain("Released");
  await click('[aria-label="Expand tasks for Zulu"]');
  await click('[aria-label="Expand tasks for Alpha"]');
  const toggles = () => [...goal.querySelectorAll("button")].filter(b => b.textContent?.includes("completed"));
  expect(toggles()).toHaveLength(3);
  await act(async () => toggles()[0].click());
  expect(goal.textContent).toMatch(/Earlier.*Later/);
  expect(goal.textContent).not.toContain("Alpha done");
  await act(async () => toggles()[2].click());
  expect(goal.textContent).toMatch(/Shipped.*Released/);
  await click('[aria-label="Expand tasks for Released"]');
  expect(goal.textContent).toMatch(/Unfinished.*Finished/);
  expect(goal.querySelector<HTMLInputElement>("#my-list-goal-task-d1")!.checked).toBe(false);
  expect(toggles()).toHaveLength(3);
  await act(async () => toggles()[1].click());
  expect(goal.textContent).toMatch(/Earlier.*Later.*Alpha done.*Released/);
  await click('[aria-controls="pinned-goal-projects:g2"]');
  const run = container.querySelector('[id="pinned-goal-projects:g2"]')!;
  expect(run.textContent).toContain("Training");
  expect(run.textContent).not.toContain("Show completed");
  await click('[id="pinned-goal-projects:g2"] [aria-label="Expand tasks for Training"]');
  expect(run.textContent).toContain("Race");
  await click('[aria-label="Expand tasks for Training"]');
  expect(container.querySelector("#my-list-project-task-run")).toBeTruthy();
  await click('[aria-label="Close My List"]');
  await click('[aria-label="Open My List"]');
  expect(toggles().map(b => b.getAttribute("aria-expanded"))).toEqual(["false", "false", "false"]);
  expect(goal.textContent).not.toContain("Released");
  db.projectCompletion.mockResolvedValueOnce({ ok: true, completedAt: "2026-01-01" });
  await click('label[for="my-list-goal-project-urgent"]');
  expect(db.projectCompletion).toHaveBeenCalledWith(expect.objectContaining({ projectId: "urgent" }), "complete");
  expect(goal.querySelector<HTMLInputElement>("#my-list-goal-project-urgent")!.checked).toBe(true);
  expect(goal.textContent).toMatch(/Urgent.*Low/);
  await click('[aria-label="Close My List"]');
  await click('[aria-label="Open My List"]');
  expect(goal.textContent).not.toContain("Urgent");
  await act(async () => toggles()[2].click());
  expect(goal.textContent).toMatch(/Low.*Shipped.*Released.*Urgent/);
  db.projectCompletion.mockResolvedValueOnce({ ok: true, completedAt: null });
  await click('label[for="my-list-goal-project-urgent"]');
  expect(db.projectCompletion).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: "urgent" }), "undo");
  expect(goal.textContent).toMatch(/Urgent.*Low/);
  await act(async () => root.unmount());
});
