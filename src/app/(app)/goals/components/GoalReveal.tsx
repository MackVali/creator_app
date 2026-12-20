"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";
import { followAreaReveal } from "./followAreaReveal";

// A fractional grid row follows the intrinsic content size, including any
// nested task animation. Only an empty → hydrated workspace needs retargeting.
export function GoalReveal({
  open,
  empty = false,
  children,
}: {
  open: boolean;
  empty?: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [present, setPresent] = useState(open);
  const grid = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const previous = useRef({ open, empty, height: 0 });
  const interrupted = useRef(false);
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => () => running.current?.cancel(), []);

  useLayoutEffect(() => {
    const node = grid.current;
    const inner = content.current;
    const last = previous.current;
    if (!node || !inner) {
      previous.current = { open, empty, height: 0 };
      return;
    }

    const height = inner.getBoundingClientRect().height;
    const hydrated = last.empty && !empty;
    const basis = hydrated ? last.height : height;
    const animation = running.current;
    // Read the interpolated row before cancelling, even on a rapid reversal.
    const fraction = animation && height
      ? node.getBoundingClientRect().height / height
      : Number(last.open);
    const from = height ? Math.min(1, (fraction * basis) / height) : 0;
    const opacity = animation ? getComputedStyle(node).opacity : Number(last.open);
    animation?.cancel();
    running.current = null;
    previous.current = { open, empty, height };
    node.style.gridTemplateRows = open ? "1fr" : "0fr";
    if (open) setPresent(true);

    if (!last.open) interrupted.current = false;
    const follow = open && !interrupted.current && (!last.open || hydrated)
      ? followAreaReveal(node, () => { interrupted.current = true; })
      : undefined;

    if (reduced || !node.animate || !height || from === Number(open)) {
      follow?.finish();
      setPresent(open);
      return;
    }

    const reveal = node.animate(
      [
        { gridTemplateRows: `${from}fr`, opacity },
        { gridTemplateRows: open ? "1fr" : "0fr", opacity: Number(open) },
      ],
      { duration: open ? 440 : 380, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)" }
    );
    running.current = reveal;
    reveal.onfinish = () => {
      if (running.current !== reveal) return;
      running.current = null;
      follow?.finish();
      setPresent(open);
    };
    return follow?.stop;
  }, [open, empty, reduced]);

  if (!open && !present) return null;

  return (
    <div ref={grid} className="grid" inert={!open}>
      <div className="min-h-0 overflow-hidden">
        <div ref={content} className="flow-root">{children}</div>
      </div>
    </div>
  );
}
