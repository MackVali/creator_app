// @vitest-environment jsdom
import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { MatrixRefreshHandle } from "@/app/(app)/schedule/matrix/MatrixContent";
import { PullRefreshShell } from "@/components/ui/PullRefreshShell";
import { waitForAll } from "@/lib/waitForAll";

vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "qa" } }) }));
vi.mock("@/lib/hooks/useProfile", () => ({ useProfile: () => ({ localTimeZone: "UTC" }) }));
vi.mock("@/components/ui/FabCreationContext", () => ({ useFabCreation: vi.fn() }));
vi.mock("@/components/schedule/MemoCompletionDialog", () => ({ MemoCompletionDialog: () => null }));
vi.mock("@/components/xp/CreatorXpSurgeHud", () => ({
  CREATOR_XP_SURGE_DISPLAY_XP_BY_SOURCE_TYPE: { HABIT: 10 },
}));
vi.mock("@/lib/haptics/creatorHaptics", () => ({
  hapticMediumImpact: vi.fn(), hapticErrorPattern: vi.fn(), hapticWarningPattern: vi.fn(),
}));
vi.mock("@/lib/effects/creatorXpRewardVisual", () => ({ dispatchCreatorXpRewardVisual: vi.fn() }));
vi.mock("@/lib/queries/monuments", () => ({ getMonumentsForUser: async () => [] }));
vi.mock("@/lib/supabase", () => ({ getSupabaseBrowser: () => db }));

// The shared Supabase test shim shadows Framer Motion's "from" option.
beforeEach(() => {
  const shim = Object.getOwnPropertyDescriptor(Object.prototype, "from");
  Reflect.deleteProperty(Object.prototype, "from");
  return () => {
    if (shim) Object.defineProperty(Object.prototype, "from", shim);
  };
});

const done = new Set(["Old"]);
const db = {
  from(table: string) {
    const data = table === "habits"
      ? ["Alpha", "Beta", "Gamma", "Old"].map((id) => ({
          id, name: id, skill_id: "skill", recurrence: "daily", habit_type: "HABIT",
          created_at: "2024-01-01T00:00:00Z", duration_minutes: 10,
        }))
      : table === "habit_completion_days"
        ? [...done].map((habit_id) => ({ habit_id }))
        : [];
    const result = Promise.resolve({ data, error: null });
    const query: object = new Proxy(result, {
      get: (_, key) => key === "then" ? result.then.bind(result) : () => query,
    });
    return query;
  },
};

it("only pulls at the top and waits for slow siblings after a failure", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let finish!: () => void;
  const slow = new Promise<void>((resolve) => { finish = resolve; });
  const onFailure = vi.fn();
  const refresh = vi.fn(async () => {
    await waitForAll([Promise.reject("offline"), slow]).catch(onFailure);
  });
  try {
    flushSync(() => root.render(
      <PullRefreshShell lockDocumentScroll={false} onRefresh={refresh}>
        <main style={{ overflowY: "auto" }} />
      </PullRefreshShell>
    ));
    const target = container.querySelector("main")!;
    Object.defineProperty(target, "scrollHeight", { value: 400 });
    const pull = () => {
      for (const [type, y] of [["touchstart", 30], ["touchmove", 210], ["touchend", 210]] as const) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", { value: [{ clientX: 50, clientY: y }] });
        flushSync(() => { target.dispatchEvent(event); });
      }
    };
    document.documentElement.scrollTop = 100;
    pull();
    expect(refresh).not.toHaveBeenCalled();
    document.documentElement.scrollTop = 0;
    pull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toContain("Refreshing");
    expect(onFailure).not.toHaveBeenCalled();
    finish();
    await vi.waitFor(() => expect(container.textContent).not.toContain("Refreshing"));
    expect(onFailure).toHaveBeenCalledWith("offline");
  } finally {
    document.documentElement.scrollTop = 0;
    root.unmount();
    container.remove();
  }
});

it("retains new completions through background loads until a successful dashboard pull", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const refreshRef = createRef<MatrixRefreshHandle>();
  const rows = () => [...container.querySelectorAll<HTMLButtonElement>("[data-matrix-checkbox]")];
  let loads = 0;
  let offline = false;
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url.startsWith("/api/windows")) {
      loads++;
      if (offline) return new Response(null, { status: 503 });
    }
    if (url === "/api/habits/completion") done.add(JSON.parse(String(options.body)).habitId);
    return Response.json({ inserted: 1, windows: [], meals: [] });
  });
  const scrollTo = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  try {
    const { MatrixContent } = await import("@/app/(app)/schedule/matrix/MatrixContent");
    flushSync(() => root.render(<MatrixContent variant="dashboard" refreshRef={refreshRef} />));
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
    const initial = rows();
    initial[0].click();
    initial[1].click();
    await vi.waitFor(() => {
      expect(done.size).toBe(3);
      expect(rows()[0].disabled).toBe(false);
      expect(rows()[1].disabled).toBe(false);
    });
    const before = loads;
    window.dispatchEvent(new CustomEvent("creator:entity-saved", { detail: { entityType: "GOAL" } }));
    await vi.waitFor(() => expect(loads).toBeGreaterThan(before));
    offline = true;
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await refreshRef.current!.refresh()).toBeUndefined();
      expect(report).toHaveBeenCalled();
      expect(rows()[0]).toBe(initial[0]);
    } finally {
      report.mockRestore();
      offline = false;
    }
    const finish = await refreshRef.current!.refresh();
    expect(rows().map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "true", "false"]);
    expect(rows()[0]).toBe(initial[0]);
    flushSync(() => finish!());
    expect(rows()).toHaveLength(1);
    const toggle = [...container.querySelectorAll("button")].find((b) => b.textContent === "Show completed");
    flushSync(() => toggle!.click());
    expect(rows()).toHaveLength(4);
  } finally {
    root.unmount();
    container.remove();
    HTMLElement.prototype.scrollTo = scrollTo;
    vi.unstubAllGlobals();
  }
}, 30000);
