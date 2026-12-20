// Only move the overlay and, for Show Completed, the routine's capped list.
// Read the painted grid row each frame so reversals and hydration need no timer.
export function followAreaReveal(
  row: HTMLElement,
  onInterrupt: () => void
) {
  const overlay = row.closest<HTMLElement>("[data-area-detail-scroll]");
  const header = row.previousElementSibling;
  if (!overlay || !header) return;

  const list = row.closest<HTMLElement>("[data-routine-scroll]");
  const navigation = document.querySelectorAll<HTMLElement>(
    "[data-bottom-nav], [data-bottom-nav-fab-launcher]"
  );
  const safeBottom =
    parseFloat(getComputedStyle(overlay).getPropertyValue("--sat-safe-bottom")) || 0;
  let previousTop = header.getBoundingClientRect().top + overlay.scrollTop;
  let expectedScroll = overlay.scrollTop;
  let expectedListScroll = list?.scrollTop;
  let frame = 0;
  const controller = new AbortController();

  function stop() {
    cancelAnimationFrame(frame);
    controller.abort();
  }

  function interrupt() {
    stop();
    onInterrupt();
  }

  for (const type of ["pointerdown", "touchmove", "wheel", "keydown"]) {
    overlay.addEventListener(type, interrupt, {
      capture: true,
      passive: true,
      signal: controller.signal,
    });
  }

  const update = () => {
    if (controller.signal.aborted || row.closest("[inert]")) return;
    // Also yield to scrollbar dragging, momentum and accessibility scrolling.
    if (overlay.scrollTop !== expectedScroll || list?.scrollTop !== expectedListScroll) {
      interrupt();
      return;
    }
    const viewport = window.visualViewport;
    const bounds = overlay.getBoundingClientRect();
    const top = Math.max(bounds.top, viewport?.offsetTop ?? 0);
    let bottom = Math.min(
      bounds.bottom,
      (viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - safeBottom
    );
    for (const nav of navigation) {
      const rect = nav.getBoundingClientRect();
      if (
        rect.height && rect.bottom > top &&
        rect.left < bounds.right && rect.right > bounds.left
      ) {
        bottom = Math.min(bottom, rect.top);
      }
    }

    let headerTop = header.getBoundingClientRect().top;
    let edge = row.getBoundingClientRect().bottom;
    if (list) {
      const clip = list.getBoundingClientRect();
      const shift = Math.min(edge - clip.bottom, headerTop - clip.top);
      if (shift > 0) {
        const before = list.scrollTop;
        list.scrollTop += shift;
        expectedListScroll = list.scrollTop;
        headerTop -= expectedListScroll - before;
        edge -= expectedListScroll - before;
      }
      edge = Math.min(edge, clip.bottom);
    }

    // A previously open goal can shrink above the new one. Preserve its
    // replacement's position, without undoing scroll on an ordinary close.
    const contentTop = headerTop + overlay.scrollTop;
    const lostAbove = list ? 0 : Math.min(0, contentTop - previousTop);
    previousTop = contentTop;
    const delta = Math.max(lostAbove, edge - bottom);
    const shift = Math.min(delta, Math.max(0, headerTop - top));
    if (shift) {
      overlay.scrollTop += shift;
      expectedScroll = overlay.scrollTop;
    }
  };

  const tick = () => {
    update();
    if (!controller.signal.aborted) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return {
    stop,
    finish() {
      update();
      stop();
    },
  };
}
