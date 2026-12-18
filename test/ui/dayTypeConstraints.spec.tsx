import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import NewDayTypePage from "../../src/app/(app)/schedule/day-types/new/page";
import * as persistence from "@/lib/scheduler/dayTypeConstraints";

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
  motion: { div: ({ children }: { children: ReactNode }) => <div>{children}</div> },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/auth/ProtectedRoute", () => ({
  ProtectedRoute: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/billing/PaywallModal", () => ({ PaywallModal: () => null }));
vi.mock("@/components/FlameEmber", () => ({ default: () => null }));
vi.mock("@/components/schedule/DayType24hPreview", () => ({
  DayType24hPreview: () => null, blockToSegments: () => [],
}));
vi.mock("@/components/habits/habit-form-fields", () => ({
  HABIT_TYPE_OPTIONS: [{ value: "CHORE", label: "Chore" }],
}));
vi.mock("@/lib/hooks/useLocationContexts", () => ({ useLocationContexts: () => ({ options: [] }) }));
vi.mock("@/lib/queries/skills", () => ({ getSkillsForUser: async () => [] }));
vi.mock("@/lib/queries/monuments", () => ({ getMonumentsForUser: async () => [] }));
vi.mock("@/lib/data/cats", () => ({ getCatsForUser: async () => [] }));

const { client, insert } = vi.hoisted(() => {
  const insert = vi.fn();
  const days = ["Monday preset", "Tuesday preset"].map((name, index) => ({
    id: "day" + index, name, days: [index + 1], is_default: true,
  }));
  const rows: Record<string, unknown[]> = {
    day_types: days,
    time_blocks: [{ id: "shared", label: "WORK", start_local: "09:00", end_local: "17:00" },
      { id: "later", label: "EVENING", start_local: "18:00", end_local: "20:00" }],
    day_type_time_blocks: days.flatMap(({ id }) => ["shared", "later"].map((block) => ({
      id: id + "-" + block, day_type_id: id, time_block_id: block,
    }))),
  };
  return { insert, client: {
    auth: { getUser: async () => ({ data: { user: { id: "user" } } }) },
    from: (table: string) => ({
      data: rows[table] ?? [], insert,
      select() { return this; }, eq() { return this; }, order() { return this; }, in() { return this; },
    }),
  } };
});
vi.mock("@/lib/supabase", () => ({ getSupabaseBrowser: () => client }));

it("flushes before switching presets and never clones a block for constraint-only updates", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const scrollTo = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const save = vi.spyOn(persistence, "saveConstraints").mockResolvedValue(undefined);
  const click = async (node: Element | null | undefined) => {
    expect(node).toBeTruthy();
    await act(async () => (node as HTMLElement).click());
  };
  const open = () => click(host.querySelector('[aria-label="Open actions for WORK"]')?.closest('[role="button"]'));
  const chore = () => [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Chore");
  try {
    await act(async () => root.render(<NewDayTypePage />));
    await open();
    expect(host.querySelector('[data-tour="time-block-create-panel"]')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    await click(chore());
    expect(chore()?.getAttribute("aria-pressed")).toBe("true");
    expect(save).not.toHaveBeenCalled();
    const switchDay = () => act(async () => {
      host.querySelector('[data-day-preview-key="tue"]')!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    save.mockRejectedValueOnce(new Error("offline"));
    await switchDay();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Unable to save constraints");
    expect(host.querySelector('[aria-current="date"]')?.getAttribute("data-day-preview-key")).toBe("mon");
    expect(chore()?.getAttribute("aria-pressed")).toBe("true");
    log.mockRestore();
    await switchDay();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(save).toHaveBeenCalledWith(client, "day0", "shared", expect.objectContaining({ habits: new Set(["CHORE"]) }), []);
    await open();
    await click(chore());
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(save).toHaveBeenLastCalledWith(client, "day1", "shared", expect.objectContaining({ habits: new Set(["CHORE"]) }), []);
    expect(insert).not.toHaveBeenCalled();
    await act(async () => {
      host.querySelector('[aria-label="Open actions for WORK"]')!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    const edit = [...document.querySelectorAll('[role="menuitem"]')]
      .find((item) => item.textContent?.trim() === "Edit block");
    await click(edit);
    expect(host.querySelector<HTMLInputElement>('[data-tour="selected-time-block-name"]')?.value).toBe("WORK");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    HTMLElement.prototype.scrollTo = scrollTo;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("anchors the tapped card through an earlier row's exit and releases on touch scroll", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const scrollTo = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let resize = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  let top = 250;
  const scroll = vi.spyOn(window, "scrollBy").mockImplementation((options) => {
    top -= (options as ScrollToOptions).top ?? 0;
  });
  const header = (name: string) => host.querySelector(`[aria-label="Open actions for ${name}"]`)!
    .closest<HTMLElement>('[role="button"]')!;
  try {
    await act(async () => root.render(<NewDayTypePage />));
    await act(async () => header("WORK").click());
    const later = header("EVENING");
    vi.spyOn(later.parentElement!, "getBoundingClientRect").mockImplementation(
      () => ({ top, bottom: top + 500 } as DOMRect)
    );
    await act(async () => later.click());
    expect(header("WORK").getAttribute("aria-expanded")).toBe("false");
    expect(later.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector('[data-tour="time-block-create-panel"]')).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
    for (const shrink of [80, 45, 10]) {
      top -= shrink;
      resize();
      expect(top).toBe(250);
    }
    const control = host.querySelector('[data-tour="selected-time-block-type"]')!;
    vi.spyOn(control, "getBoundingClientRect").mockImplementation(
      () => ({ bottom: window.innerHeight + 12 + top - 250 } as DOMRect)
    );
    vi.mocked(later.parentElement!.getBoundingClientRect).mockImplementation(
      () => ({ top, bottom: top + window.innerHeight } as DOMRect)
    );
    resize();
    resize();
    expect(top).toBe(238);
    window.dispatchEvent(new Event("touchmove"));
    top -= 30;
    resize();
    expect(top).toBe(208);
    await act(async () => later.click());
    expect(later.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector('[data-tour="selected-time-block-constraints-panel"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    HTMLElement.prototype.scrollTo = scrollTo;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
