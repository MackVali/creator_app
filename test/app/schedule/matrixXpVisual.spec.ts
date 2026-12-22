// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect, it, vi } from "vitest";
import {
  dispatchCreatorXpBurstArrived,
  subscribeToCreatorXpBursts,
  type CreatorXpBurstDetail,
} from "@/lib/effects/creatorXpBurstBus";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("framer-motion", async (load) => ({
  ...await load<typeof import("framer-motion")>(),
  useReducedMotion: () => motion.reduced,
}));
vi.mock("@/lib/audio/uiSounds", () => ({ playUiSound: vi.fn() }));
vi.mock("@/lib/haptics/creatorHaptics", () => ({ hapticLevelUp: vi.fn() }));

it.each([false, true])("keeps overlap, overflow and level breaks independent (reduced motion %s)", async (reduced) => {
  motion.reduced = reduced;
  vi.clearAllMocks();
  // The global Supabase test shim otherwise shadows Framer Motion's 'from' option.
  const shim = Object.getOwnPropertyDescriptor(Object.prototype, "from");
  Reflect.deleteProperty(Object.prototype, "from");
  vi.stubGlobal("matchMedia", () => ({
    matches: reduced, addEventListener() {}, removeEventListener() {},
  }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => new DOMRect(80, 100, 118, 118));
  const { CreatorXpSurgeProvider } = await import("@/components/xp/CreatorXpSurgeHud");
  const { dispatchCreatorXpRewardVisual } = await import("@/lib/effects/creatorXpRewardVisual");
  const { hapticLevelUp } = await import("@/lib/haptics/creatorHaptics");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const bursts: CreatorXpBurstDetail[] = [];
  const unsubscribe = subscribeToCreatorXpBursts((burst) => bursts.push(burst));
  try {
    flushSync(() => root.render(createElement(CreatorXpSurgeProvider, null, null)));
    let y = 120;
    const reward = (id: string, level = false) => dispatchCreatorXpRewardVisual({
      burstId: "matrix:" + id,
      scheduleInstanceId: id + String(reduced),
      completedAt: "2026-02-01T12:00:00Z",
      matrix: { source: () => new DOMRect(10, y, 50, 30) },
      surge: {
        title: id, sourceType: "TASK", displayXp: 1, progressFrom: 25, progressTo: 45,
        levelBreak: level ? { oldLevel: 1, newLevel: 2, progressRolloverTo: 5 } : null,
      },
    });
    flushSync(() => {
      reward("Writing");
      reward("Writing");
      reward("Drawing", true);
      reward("Reading");
      reward("Running");
      y = 270;
    });
    expect(bursts.map((b) => b.burstId)).toEqual(["matrix:Writing", "matrix:Drawing", "matrix:Reading"]);
    expect(bursts.every((b) => !("matrixFast" in b))).toBe(true);
    expect(bursts.every((b) => b.sourceRect?.top === 270)).toBe(true);
    expect(container.querySelectorAll('[id$="-reflection"]')).toHaveLength(reduced ? 0 : 2);
    // Confirmed feedback is mounted immediately, but the ordinary hex must
    // still be filling well after the old compressed Matrix timeline.
    const writing = container.querySelector('[data-creator-xp-burst="matrix:Writing"]');
    const progress = writing?.querySelector('path[stroke-width="4.4"]');
    expect(progress).toBeTruthy();
    expect(Number(progress?.getAttribute("stroke-dashoffset"))).toBe(reduced ? 55 : 75);
    dispatchCreatorXpBurstArrived("matrix:Drawing");
    if (!reduced) {
      await new Promise((resolve) => setTimeout(resolve, 850));
      expect(Number(progress?.getAttribute("stroke-dashoffset"))).toBeGreaterThan(55);
      expect(Number(progress?.getAttribute("stroke-dashoffset"))).toBeLessThan(75);
    }
    await vi.waitFor(() => expect(bursts).toHaveLength(4), { timeout: 4200 });
    expect(bursts[3].burstId).toBe("matrix:Running");
    expect(container.textContent).toContain("Drawing");
    await vi.waitFor(() => expect(hapticLevelUp).toHaveBeenCalledTimes(1), { timeout: 2000 });
  } finally {
    unsubscribe();
    root.unmount();
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (shim) Object.defineProperty(Object.prototype, "from", shim);
  }
}, 8000);
