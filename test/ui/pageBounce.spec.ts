// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachPageBounce } from "../../src/lib/pageBounce";

const page = document.createElement("main");
const animate = vi.fn(() => ({ cancel: vi.fn() }));
let detach: () => void;

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("scrollY", 100);
  vi.spyOn(performance, "now").mockReturnValue(100);
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
    innerHeight + 1000,
  );
  Object.assign(page, { animate });
  detach = attachPageBounce(page);
});

afterEach(() => {
  detach();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  animate.mockClear();
});

function wheel(deltaY: number, deltaX = 0) {
  page.dispatchEvent(new WheelEvent("wheel", { deltaY, deltaX }));
}

function scrollToY(y: number) {
  window.scrollY = y;
  window.dispatchEvent(new Event("scroll"));
}

it.each([[0, -1], [1000, 1]])("rebounds once at %i after momentum scrolling", (edge, sign) => {
  wheel(100 * sign);
  scrollToY(edge - 20 * sign);
  expect(animate).not.toHaveBeenCalled();
  scrollToY(edge);
  wheel(50 * sign);
  expect(animate).toHaveBeenCalledTimes(1);
  expect(animate).toHaveBeenCalledWith(
    [
      expect.objectContaining({ top: "0px" }),
      expect.objectContaining({ top: `${-sign * 8}px` }),
      expect.objectContaining({ top: "0px" }),
    ],
    { duration: 260 },
  );
});

it("ignores programmatic scrolling and horizontal input at an edge", () => {
  scrollToY(0);
  wheel(-20, 100);
  expect(animate).not.toHaveBeenCalled();
  wheel(-100);
  expect(animate).toHaveBeenCalledOnce();
});

it("respects reduced motion", () => {
  detach();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  detach = attachPageBounce(page);
  scrollToY(0);
  wheel(-100);
  expect(animate).not.toHaveBeenCalled();
});

it("leaves a claimed pull-to-refresh gesture alone and handles a fresh swipe", () => {
  scrollToY(0);
  function touch(type: string, y: number, claimed = false) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { touches: [{ clientX: 40, clientY: y }] });
    if (claimed) event.preventDefault();
    page.dispatchEvent(event);
  }
  touch("touchstart", 50);
  touch("touchmove", 90, true);
  expect(animate).not.toHaveBeenCalled();
  touch("touchstart", 50);
  touch("touchmove", 90);
  touch("touchmove", 130);
  expect(animate).toHaveBeenCalledOnce();
});
