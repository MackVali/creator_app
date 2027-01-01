// Keep native momentum scrolling. Only move the page when a gesture hits an edge.
export function attachPageBounce(page: HTMLElement) {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const controller = new AbortController();
  const options = { passive: true, signal: controller.signal };
  let animation: Animation | undefined;
  let lastY = window.scrollY;
  let lastTime = 0;
  let lastSpeed = 0;
  let direction = 0;
  let bounced = false;
  let lastWheel = -Infinity;
  let touch: Touch | undefined;

  function bounce(sign: number, speed: number) {
    if (bounced || reducedMotion.matches || speed < 0.25) return;
    bounced = true;
    const distance = -sign * Math.min(8, 2 + speed * 3);
    animation?.cancel();
    // Relative positioning keeps fixed descendants anchored to the viewport.
    animation = page.animate(
      [
        { top: "0px", easing: "ease-out" },
        { top: `${distance}px`, offset: 0.25, easing: "cubic-bezier(.2,.7,.3,1)" },
        { top: "0px" },
      ],
      { duration: 260 },
    );
  }

  function atEdge(y: number) {
    const bottom = document.documentElement.scrollHeight - window.innerHeight;
    return bottom > 1 && (direction < 0 ? y <= 0.5 : y >= bottom - 0.5);
  }

  function onScroll() {
    const now = performance.now();
    const y = window.scrollY;
    const delta = y - lastY;
    const elapsed = now - lastTime;
    lastY = y;
    lastTime = now;
    if (!direction || elapsed > 160 || Math.sign(delta) !== direction) {
      direction = 0;
      return;
    }

    const speed = Math.abs(delta) / Math.max(8, elapsed);
    if (atEdge(y)) {
      // The final frame may cover only a fraction of the flick's actual speed.
      bounce(direction, Math.max(speed, lastSpeed));
      direction = 0;
    }
    lastSpeed = speed;
  }

  function track(event: Event, dx: number, dy: number) {
    if (Math.abs(dy) <= Math.abs(dx)) return;
    const now = performance.now();
    if (direction !== Math.sign(dy) || now - lastTime > 160) {
      lastTime = now;
      if (direction && direction !== Math.sign(dy)) bounced = false;
      lastSpeed = 0;
      direction = Math.sign(dy);
    }

    // Pulling beyond an existing edge produces no scroll event.
    if (bounced || !atEdge(window.scrollY)) return;
    for (const node of event.composedPath()) {
      if (node === page) break;
      if (!(node instanceof HTMLElement)) continue;
      const style = getComputedStyle(node);
      if (
        style.position === "fixed" ||
        (node.scrollHeight > node.clientHeight && /auto|scroll/.test(style.overflowY))
      ) {
        return;
      }
    }
    bounce(direction, Math.abs(dy) / 16);
  }

  page.addEventListener("touchstart", (event) => {
    direction = 0;
    bounced = false;
    touch = event.touches[0];
    animation?.cancel();
  }, options);
  page.addEventListener("touchmove", (event) => {
    const next = event.touches[0];
    if (touch && event.touches.length === 1 && !event.defaultPrevented) {
      track(event, touch.clientX - next.clientX, touch.clientY - next.clientY);
    }
    touch = next;
  }, options);
  page.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.defaultPrevented) return;
    if (event.timeStamp - lastWheel > 160) bounced = false;
    lastWheel = event.timeStamp;
    track(event, event.deltaX, event.deltaY);
  }, options);
  window.addEventListener("scroll", onScroll, options);

  return () => {
    controller.abort();
    animation?.cancel();
  };
}
