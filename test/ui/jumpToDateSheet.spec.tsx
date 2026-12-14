import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JumpToDateSheet } from "../../src/components/schedule/JumpToDateSheet";
import type { JumpToDateSnapshot } from "../../src/lib/scheduler/snapshot";
import { emptyEnergyTotals } from "../../src/lib/scheduler/energy";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  getSupabaseBrowser: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "test-user" } } }) },
    from,
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/haptics/creatorHaptics", () => ({
  hapticSnap: vi.fn(),
  hapticSoftTick: vi.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

const baseDate = new Date(2026, 7, 12, 12);
const dayTypes = [{
  id: "routine",
  name: "Routine",
  days: [0, 1, 2, 3, 4, 5, 6],
  is_default: true,
}];
const timeBlocks = [{
  id: "focus",
  label: "Focus block",
  start_local: "09:00",
  end_local: "12:00",
}];

describe("JumpToDateSheet", () => {
  let host: HTMLDivElement;
  let root: Root;
  const fromFallback = Object.getOwnPropertyDescriptor(Object.prototype, "from");
  const onSelectDate = vi.fn();
  const onInlineEditorModeChange = vi.fn();
  const onOpenChange = vi.fn();

  async function render(open: boolean, snapshot?: JumpToDateSnapshot) {
    await act(async () => root.render(
      <StrictMode>
        <JumpToDateSheet
          variant="inline"
          open={open}
          currentDate={baseDate}
          timeZone="UTC"
          snapshot={snapshot}
          onSelectDate={onSelectDate}
          onOpenChange={onOpenChange}
          onInlineEditorModeChange={onInlineEditorModeChange}
        />
      </StrictMode>
    ));
  }

  function element<T extends HTMLElement>(selector: string): T {
    const result = host.querySelector<T>(selector);
    expect(result).not.toBeNull();
    return result!;
  }

  async function click(selector: string) {
    await act(async () => element(selector).click());
  }

  function mockReads(read: (table: string) => unknown = () => []) {
    from.mockImplementation((table: string) => {
      let deleting = false;
      const query = {
        select: () => query,
        delete: () => {
          deleting = true;
          return query;
        },
        eq: () => query,
        gte: () => query,
        lte: () => query,
        lt: () => query,
        order: () => query,
        in: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (value: { data: unknown; error: null }) => void) =>
          Promise.resolve(deleting ? [] : read(table)).then((data) =>
            resolve({ data, error: null })
          ),
      };
      return query;
    });
  }

  beforeEach(() => {
    // The shared Supabase mock's fallback shadows Framer Motion's keyframe options.
    Reflect.deleteProperty(Object.prototype, "from");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    onSelectDate.mockClear();
    onInlineEditorModeChange.mockClear();
    localStorage.clear();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    mockReads();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    if (fromFallback) Object.defineProperty(Object.prototype, "from", fromFallback);
    vi.unstubAllGlobals();
  });

  it("keeps the calendar and its focused control mounted when a delayed snapshot arrives", async () => {
    await render(false);
    expect(host.querySelector("table")).toBeNull();
    await render(true);
    expect(host.textContent).toContain("Loading energy hours");
    const table = element("table");
    const next = element<HTMLButtonElement>('[aria-label="Next month"]');
    next.focus();
    await click('[aria-label="Next month"]');
    expect(host.textContent).toContain("September");
    const totals = { ...emptyEnergyTotals(), high: 2.5 };
    const snapshot = {
      energyHours: { day: totals, week: totals, month: totals },
      projected: {},
    };

    await render(true, snapshot);
    expect(element("table")).toBe(table);
    expect(document.activeElement).toBe(next);
    expect(host.textContent).toContain("September");
    expect(host.textContent).toContain("2.5h");
    expect(host.textContent).not.toContain("Loading energy hours");
    await click('[aria-label="Previous month"]');
    await click('[aria-current="date"]');
    expect(onSelectDate).toHaveBeenCalledTimes(1);

    await render(false, snapshot);
    await render(true, snapshot);
    expect(host.textContent).toContain("August");
    expect(host.textContent).toContain("2.5h");
  });

  it("keeps the painted date and preview mounted through delayed reads and retains loaded blocks on reopen", async () => {
    const blocks = deferred<typeof timeBlocks>();
    const refresh = deferred<typeof timeBlocks>();
    const types = deferred<typeof dayTypes>();
    let blockReads = 0;
    mockReads((table) => {
      if (table === "time_blocks") return blockReads++ === 0 ? blocks.promise : refresh.promise;
      if (table === "day_types") return types.promise;
      if (table === "day_type_time_blocks") {
        return [{ day_type_id: "routine", time_block_id: "focus" }];
      }
      return [];
    });

    await render(true);
    await click('[aria-label="Toggle day selection paint mode"]');
    await click('[aria-current="date"]');
    await click('[aria-label="Toggle time blocks"]');
    expect(onInlineEditorModeChange).toHaveBeenLastCalledWith(true);
    expect(host.textContent).toContain("Loading day types");
    const preview = element('[aria-busy="true"]');
    expect(preview.textContent).toContain("Loading time blocks");
    expect(host.textContent).not.toContain("No time blocks for this day type");
    expect(onSelectDate).not.toHaveBeenCalled();

    await act(async () => {
      types.resolve(dayTypes);
      blocks.resolve(timeBlocks);
    });
    expect(preview.isConnected).toBe(true);
    expect(preview.textContent).toContain("FOCUS BLOCK");
    expect(element('[aria-label="Paint mode day type"]').textContent).toContain("Routine");

    await render(false);
    expect(onInlineEditorModeChange).toHaveBeenLastCalledWith(false);
    await render(true);
    expect(element('[aria-label="Toggle day selection paint mode"]').getAttribute("aria-pressed")).toBe("false");
    await click('[aria-label="Toggle day selection paint mode"]');
    await click('[aria-current="date"]');
    await click('[aria-label="Toggle time blocks"]');
    expect(host.textContent).toContain("FOCUS BLOCK");
    expect(host.textContent).not.toContain("Loading time blocks");
    await act(async () => refresh.resolve(timeBlocks));
  });

  it("discards a paint request that resolves after a close and immediate reopen", async () => {
    const cancelled = deferred<typeof dayTypes>();
    const current = deferred<typeof dayTypes>();
    let readCount = 0;
    mockReads((table) =>
      table === "day_types" ? (readCount++ === 0 ? cancelled.promise : current.promise) : []
    );

    await render(true);
    await click('[aria-label="Toggle day selection paint mode"]');
    await render(false);
    await render(true);
    await click('[aria-label="Toggle day selection paint mode"]');
    await click('[aria-current="date"]');

    await act(async () => cancelled.resolve([{ ...dayTypes[0], name: "Stale" }]));
    expect(element('[aria-label="Paint mode day type"]').textContent).toContain("Loading day types");
    await act(async () => current.resolve(dayTypes));
    expect(element('[aria-label="Paint mode day type"]').textContent).toContain("Routine");
  });
});
