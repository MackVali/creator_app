// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followAreaReveal } from "../../src/app/(app)/goals/components/followAreaReveal";

describe("Area Details reveal scrolling", () => {
  let overlay: HTMLElement;
  let row: HTMLElement;
  let header: HTMLElement;
  let nextFrame: FrameRequestCallback;
  let height: number;
  let start: number;

  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      nextFrame = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("visualViewport", { offsetTop: 0, height: 800 });
    document.body.innerHTML = `
      <div data-area-detail-scroll style="--sat-safe-bottom: 34px">
        <button>Header</button><div></div>
      </div>
      <nav data-bottom-nav></nav>`;
    overlay = document.querySelector("[data-area-detail-scroll]")!;
    header = overlay.querySelector("button")!;
    row = overlay.querySelector("div")!;
    height = 0;
    start = 620;
    overlay.getBoundingClientRect = () => new DOMRect(0, 60, 390, 740);
    header.getBoundingClientRect = () => new DOMRect(0, start - overlay.scrollTop, 390, 48);
    row.getBoundingClientRect = () => new DOMRect(0, header.getBoundingClientRect().bottom, 390, height);
    document.querySelector("nav")!.getBoundingClientRect = () => new DOMRect(0, 720, 390, 80);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it.each([65, 350, 620])("follows only overflow and keeps the header visible at %i", (top) => {
    start = top;
    const follow = followAreaReveal(row, vi.fn())!;
    for (height of [0, 40, 180, 500, 1250]) {
      nextFrame(0);
      expect(overlay.scrollTop).toBe(Math.min(top - 60, Math.max(0, top + 48 + height - 720)));
    }
    follow.finish();
    expect(document.documentElement.scrollTop).toBe(0);
  });

  it("uses the visual viewport and safe inset when navigation is absent", () => {
    document.querySelector("nav")!.remove();
    vi.stubGlobal("visualViewport", { offsetTop: 10, height: 740 });
    height = 220;
    followAreaReveal(row, vi.fn())!.finish();
    expect(row.getBoundingClientRect().bottom).toBe(716);
  });

  it.each(["touchmove", "wheel", "pointerdown", "keydown", "scroll"])(
    "yields to %s even when the animation finishes",
    (event) => {
      const interrupt = vi.fn();
      const follow = followAreaReveal(row, interrupt)!;
      height = 160;
      nextFrame(0);
      if (event === "scroll") overlay.scrollTop = 15;
      else header.dispatchEvent(new Event(event, { bubbles: true }));
      const position = overlay.scrollTop;
      height = 600;
      follow.finish();
      expect(interrupt).toHaveBeenCalledOnce();
      expect(overlay.scrollTop).toBe(position);
    }
  );

  it("stops following on reversal and ignores reveals outside Area Details", () => {
    const follow = followAreaReveal(row, vi.fn())!;
    height = 200;
    nextFrame(0);
    follow.stop();
    height = 0;
    follow.finish();
    expect(overlay.scrollTop).toBe(148);
    overlay.removeAttribute("data-area-detail-scroll");
    expect(followAreaReveal(row, vi.fn())).toBeUndefined();
  });
});
