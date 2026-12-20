// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalReveal } from "../../src/app/(app)/goals/components/GoalReveal";

const reduced = vi.hoisted(() => ({ current: false }));
vi.mock("framer-motion", () => ({ useReducedMotion: () => reduced.current }));

describe("GoalReveal", () => {
  let host: HTMLDivElement;
  let root: Root;
  let naturalHeight: number;
  let fraction: number;
  const animations: Array<{
    frames: Keyframe[];
    options: KeyframeAnimationOptions;
    cancel: ReturnType<typeof vi.fn>;
    onfinish?: () => void;
  }> = [];

  function render(open: boolean, empty = false) {
    const props = { open, empty, children: "Rows" };
    act(() => root.render(createElement(GoalReveal, props)));
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    root = createRoot(host);
    naturalHeight = 100;
    fraction = 1;
    reduced.current = false;
    animations.length = 0;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const height = this === host.firstElementChild ? naturalHeight * fraction : naturalHeight;
        return new DOMRect(0, 0, 300, height);
      }
    );
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      value(frames: Keyframe[], options: KeyframeAnimationOptions) {
        const animation = { frames, options, cancel: vi.fn() };
        animations.push(animation);
        return animation;
      },
    });
    render(false);
  });

  afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reverses from the painted row and ignores stale completion events", () => {
    render(true);
    expect(animations[0].options.duration).toBe(440);
    fraction = 0.6;
    render(false);
    expect(animations[0].cancel).toHaveBeenCalledOnce();
    expect(animations[1].frames[0].gridTemplateRows).toBe("0.6fr");
    expect(animations[1].options.duration).toBe(380);
    fraction = 0.2;
    render(true);
    expect(animations[2].frames[0].gridTemplateRows).toBe("0.2fr");
    act(() => animations[1].onfinish?.());
    expect(host.textContent).toBe("Rows");
    render(false);
    act(() => animations[3].onfinish?.());
    expect(host.childElementCount).toBe(0);
  });

  it.each([0.5, 1])("keeps the visible height when projects arrive at %s", (progress) => {
    render(true, true);
    fraction = progress;
    if (progress === 1) act(() => animations[0].onfinish?.());
    naturalHeight = 400;
    render(true);
    expect(animations[1].frames[0].gridTemplateRows).toBe(`${progress / 4}fr`);
    expect(animations[1].frames[1].gridTemplateRows).toBe("1fr");
  });

  it("settles immediately with reduced motion", () => {
    reduced.current = true;
    render(true);
    expect(host.textContent).toBe("Rows");
    render(false);
    expect(host.childElementCount).toBe(0);
    expect(animations).toHaveLength(0);
  });
});
