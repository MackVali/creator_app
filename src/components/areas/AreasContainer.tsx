"use client";

import {
  useCallback,
  useImperativeHandle,
  type Ref,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";

import { AREAS, isAreaId, type AreaConfig } from "@/config/areas";
import { AreaDetail } from "@/components/areas/AreaDetail";
import { waitForAll } from "@/lib/waitForAll";
import { MonumentContainer, type MonumentContainerHandle } from "@/components/ui/MonumentContainer";
import { CLOSE_ACTIVE_AREA_DETAIL_EVENT } from "@/components/areas/events";
import { hapticPress } from "@/lib/haptics/creatorHaptics";
import { normalizeGoalStatus } from "@/lib/goals/status";
import {
  useAreaCardStatuses,
  type AreaCardStatus,
} from "@/lib/hooks/useAreaCardStatuses";
import { useProfileContext } from "@/components/ProfileProvider";
import { getSupabaseBrowser } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const DASHBOARD_DETAIL_SAFE_TOP_GAP = 8;
const AREA_CARD_BORDER_RADIUS = 0;
const AREA_DETAIL_BORDER_RADIUS = 24;

const areaEmojiStyle = {
  fontFamily:
    '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
  WebkitTouchCallout: "none",
  WebkitTapHighlightColor: "transparent",
  WebkitUserSelect: "none",
  userSelect: "none",
} as CSSProperties;

type MeasuredAreaRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type AreaDetailViewportRect = {
  top: number;
  height: number;
};

type AreaDetailTransition = {
  areaId: string;
  phase: "opening" | "open" | "closing";
  sourceRect: MeasuredAreaRect;
  targetRect: MeasuredAreaRect;
  sourceBorderRadius: number;
  targetBorderRadius: number;
  closeRect: MeasuredAreaRect | null;
};

type AreaGoalCountRow = {
  area_id: string | null;
  monument_id: string | null;
  status: string | null;
  active: boolean | null;
  monument: {
    area_id: string | null;
  } | null;
};

function measureAreaRect(rect: DOMRect): MeasuredAreaRect {
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

function getSafeAreaInsetTop() {
  if (typeof document === "undefined") {
    return 0;
  }

  const probe = document.createElement("div");
  probe.style.position = "fixed";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.style.paddingTop = "env(safe-area-inset-top, 0px)";
  document.body.appendChild(probe);

  const safeAreaInsetTop = Number.parseFloat(
    window.getComputedStyle(probe).paddingTop
  );

  probe.remove();

  return Number.isFinite(safeAreaInsetTop) ? safeAreaInsetTop : 0;
}

function getAreaDetailViewport(): AreaDetailViewportRect {
  const viewportHeight = Math.max(
    window.innerHeight || 0,
    window.visualViewport?.height ?? 0
  );
  const topNav = document.querySelector<HTMLElement>(".app-top-nav");
  const safeAreaInsetTop = getSafeAreaInsetTop();

  let top =
    safeAreaInsetTop > 0
      ? Math.min(viewportHeight, safeAreaInsetTop + DASHBOARD_DETAIL_SAFE_TOP_GAP)
      : 0;

  if (topNav) {
    const topNavRect = topNav.getBoundingClientRect();

    if (topNavRect.bottom > 0 && topNavRect.top < viewportHeight) {
      top = Math.max(top, Math.min(topNavRect.bottom, viewportHeight));
    }
  }

  return {
    top,
    height: Math.max(0, viewportHeight - top),
  };
}

function getDesktopCommandAreaDetailRect(): MeasuredAreaRect | null {
  if (typeof window === "undefined" || window.innerWidth < 1024) {
    return null;
  }

  const centerPanel = document.querySelector<HTMLElement>(
    "[data-command-center-panel]"
  );

  if (!centerPanel) {
    return null;
  }

  const centerRect = centerPanel.getBoundingClientRect();
  const rightRail =
    document.querySelector<HTMLElement>("[data-dashboard-right-rail]");
  const rightRailRect = rightRail?.getBoundingClientRect() ?? null;

  const left = Math.max(0, centerRect.left);
  const right =
    rightRailRect &&
    rightRailRect.width > 0 &&
    rightRailRect.left > left
      ? Math.min(centerRect.right, rightRailRect.left)
      : centerRect.right;

  const top = Math.max(0, centerRect.top);
  const viewportHeight = Math.max(window.innerHeight || 0, 0);
  const width = Math.max(0, right - left);
  const height = Math.max(0, viewportHeight - top);

  if (width <= 0 || height <= 0) {
    return null;
  }

  return { top, left, width, height };
}

function getAreaDetailPopupRect(
  viewportRect = getAreaDetailViewport()
): MeasuredAreaRect {
  const commandCenterRect = getDesktopCommandAreaDetailRect();

  if (commandCenterRect) {
    return commandCenterRect;
  }
  const viewportWidth = window.innerWidth || 0;
  const horizontalInset =
    viewportWidth >= 1280
      ? 64
      : viewportWidth >= 1024
        ? 48
        : viewportWidth >= 640
          ? 32
          : 0;
  const maxWidth =
    viewportWidth >= 1280
      ? 1160
      : viewportWidth >= 1024
        ? 960
        : viewportWidth >= 640
          ? 640
          : viewportWidth;
  const availableWidth = Math.max(0, viewportWidth - horizontalInset * 2);
  const width = Math.min(maxWidth, availableWidth || viewportWidth);

  return {
    top: viewportRect.top,
    left: Math.max(horizontalInset, (viewportWidth - width) / 2),
    width,
    height: viewportRect.height,
  };
}

function getAreaDetailTransform(
  rect: MeasuredAreaRect,
  targetRect: MeasuredAreaRect
) {
  return {
    x: rect.left - targetRect.left,
    y: rect.top - targetRect.top,
    scaleX: targetRect.width > 0 ? rect.width / targetRect.width : 1,
    scaleY: targetRect.height > 0 ? rect.height / targetRect.height : 1,
  };
}

function getElementBorderRadius(element: HTMLElement) {
  const radius = Number.parseFloat(getComputedStyle(element).borderRadius);

  return Number.isFinite(radius) ? radius : AREA_CARD_BORDER_RADIUS;
}

function scrollAreaDashboardPageToTop() {
  if (typeof document === "undefined") {
    return;
  }

  const scrollTarget =
    document.scrollingElement instanceof HTMLElement
      ? document.scrollingElement
      : document.documentElement;

  if (scrollTarget.scrollTop <= 0 && window.scrollY <= 0) {
    return;
  }

  scrollTarget.scrollTo({
    top: 0,
    left: 0,
    behavior: "auto",
  });
}

function AreaCard({
  area,
  goalCount,
  status,
  isHidden,
  onClick,
  setCardRef,
}: {
  area: AreaConfig;
  goalCount: number;
  status: AreaCardStatus;
  isHidden: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  setCardRef: (areaId: string, node: HTMLButtonElement | null) => void;
}) {
  const setCombinedRef = useCallback(
    (node: HTMLButtonElement | null) => {
      setCardRef(area.id, node);
    },
    [area.id, setCardRef]
  );

  return (
    <button
      ref={setCombinedRef}
      type="button"
      aria-label={`${area.label} area`}
      data-area-status={status}
      onClick={onClick}
      className={cn(
        "card app-dashboard-area-card relative flex aspect-square w-full select-none flex-col items-center justify-center gap-1 p-1 text-center transition-[background-color,border-color,box-shadow] hover:bg-[var(--subtle-surface)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/20 lg:aspect-auto lg:h-[112px]",
        isHidden && "pointer-events-none opacity-0"
      )}
    >
      <span className="mb-1 shrink-0 select-none text-[22px] leading-none" style={areaEmojiStyle} aria-hidden="true">
        {area.emoji}
      </span>
      <h3 className="w-full select-none break-words text-center text-[10px] font-semibold leading-tight text-zinc-200">
        {area.label.toUpperCase()}
      </h3>
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
        <span
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            status === "red" && "bg-red-400/60",
            status === "orange" && "bg-orange-400/60",
            status === "green" && "bg-emerald-400/60",
            status === "neutral" && "bg-zinc-600/70"
          )}
          aria-hidden="true"
        />
        <span className="select-none text-[9px] text-zinc-500">
          {goalCount} Goal{goalCount === 1 ? "" : "s"}
        </span>
      </span>
    </button>
  );
}

export type AreasHandle = { refresh: () => Promise<void> };

function AreasGrid({ refreshRef }: { refreshRef: Ref<AreasHandle> }) {
  const sortedAreas = useMemo(
    () => [...AREAS].sort((a, b) => a.sortOrder - b.sortOrder),
    []
  );
  const areaIds = useMemo(() => sortedAreas.map((area) => area.id), [sortedAreas]);
  const supabase = useMemo(() => getSupabaseBrowser(), []);
  const { userId, localTimeZone } = useProfileContext();
  const { statuses: areaStatuses, refresh: refreshStatuses } = useAreaCardStatuses({
    areaIds,
    userId,
    profileTimezone: localTimeZone,
  });
  const [goalCounts, setGoalCounts] = useState<Record<string, number>>({});
  const [activeAreaId, setActiveAreaId] = useState<string | null>(null);
  const [areaTransition, setAreaTransition] =
    useState<AreaDetailTransition | null>(null);
  const [isPortalMounted, setIsPortalMounted] = useState(false);
  const [detailOverlayTop, setDetailOverlayTop] = useState(0);
  const [detailOverlayHeight, setDetailOverlayHeight] = useState<number | null>(
    null
  );
  const previousFocus = useRef<HTMLElement | null>(null);
  const previousBodyOverflow = useRef<string | null>(null);
  const previousHtmlOverflow = useRef<string | null>(null);
  const previousBodyOverscrollBehavior = useRef<string | null>(null);
  const previousHtmlOverscrollBehavior = useRef<string | null>(null);
  const detailOverlayScrollRef = useRef<HTMLDivElement | null>(null);
  const areaCardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const selectedArea = activeAreaId
    ? (sortedAreas.find((area) => area.id === activeAreaId) ?? null)
    : null;

  const loadAreaGoalCounts = useCallback(async () => {
    if (!supabase) {
      return;
    }

    if (!userId) {
      setGoalCounts({});
      return;
    }

    const validAreaIds = new Set(
      sortedAreas.map((area) => area.id)
    );

    const { data, error } = await supabase
      .from("goals")
      .select(
        "area_id,monument_id,status,active,monument:monuments(area_id)"
      )
      .eq("user_id", userId);

    if (error) {
      throw error;
    }

    const nextCounts = ((data ?? []) as AreaGoalCountRow[]).reduce<
      Record<string, number>
    >((counts, goal) => {
      if (
        normalizeGoalStatus(goal.status, goal.active) === "COMPLETED"
      ) {
        return counts;
      }

      const resolvedAreaId = goal.monument_id
        ? goal.monument?.area_id
        : goal.area_id;

      if (isAreaId(resolvedAreaId) && validAreaIds.has(resolvedAreaId)) {
        counts[resolvedAreaId] =
          (counts[resolvedAreaId] ?? 0) + 1;
      }

      return counts;
    }, {});

    setGoalCounts(nextCounts);
  }, [sortedAreas, supabase, userId]);

  useImperativeHandle(refreshRef, () => ({
    async refresh() {
      await waitForAll([loadAreaGoalCounts(), refreshStatuses()]);
    },
  }), [loadAreaGoalCounts, refreshStatuses]);

  useEffect(() => {
    void loadAreaGoalCounts().catch(console.error);
  }, [loadAreaGoalCounts]);

  useEffect(() => {
    const handleCreatorEntitySaved = (event: Event) => {
      const detail = (event as CustomEvent<{ entityType?: string }>).detail;

      if (detail?.entityType === "GOAL") {
        void loadAreaGoalCounts().catch(console.error);
      }
    };

    window.addEventListener("creator:entity-saved", handleCreatorEntitySaved);

    return () => {
      window.removeEventListener(
        "creator:entity-saved",
        handleCreatorEntitySaved
      );
    };
  }, [loadAreaGoalCounts]);

  const setAreaCardRef = useCallback(
    (areaId: string, node: HTMLButtonElement | null) => {
      if (node) {
        areaCardRefs.current.set(areaId, node);
      } else {
        areaCardRefs.current.delete(areaId);
      }
    },
    []
  );

  const getAreaCardRect = useCallback((areaId: string) => {
    const sourceCard = areaCardRefs.current.get(areaId);

    if (!sourceCard) {
      return null;
    }

    const rect = sourceCard.getBoundingClientRect();

    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }

    return measureAreaRect(rect);
  }, []);

  const closeAreaDetail = useCallback(() => {
    if (!activeAreaId) {
      return;
    }

    const closingId = activeAreaId;

    // Measure after the close interaction has painted, without mutating the
    // detail scroller first. This keeps the destination rect tied to the
    // actual originating dashboard card.
    window.requestAnimationFrame(() => {
      const closeRect = getAreaCardRect(closingId);

      setAreaTransition((currentTransition) => {
        if (!currentTransition || currentTransition.phase === "closing") {
          return currentTransition;
        }

        return {
          ...currentTransition,
          phase: "closing",
          closeRect,
        };
      });
    });
  }, [activeAreaId, getAreaCardRect]);

  const handleAreaShellAnimationComplete = useCallback(() => {
    if (!areaTransition) {
      return;
    }

    if (areaTransition.phase === "opening") {
      setAreaTransition({
        ...areaTransition,
        phase: "open",
      });
      return;
    }

    if (areaTransition.phase === "closing") {
      setActiveAreaId(null);
      setAreaTransition(null);
    }
  }, [areaTransition]);

  useEffect(() => {
    setIsPortalMounted(true);
  }, []);

  useEffect(() => {
    if (!activeAreaId) {
      previousFocus.current?.focus();
      return;
    }

    previousFocus.current = document.activeElement as HTMLElement;
    const { body, documentElement } = document;

    previousBodyOverflow.current = body.style.overflow;
    previousHtmlOverflow.current = documentElement.style.overflow;
    previousBodyOverscrollBehavior.current = body.style.overscrollBehavior;
    previousHtmlOverscrollBehavior.current =
      documentElement.style.overscrollBehavior;

    body.style.overflow = "hidden";
    documentElement.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    documentElement.style.overscrollBehavior = "none";
    body.classList.add("area-detail-open");
    body.dataset.activeAreaId = activeAreaId;

    return () => {
      delete body.dataset.activeAreaId;
      body.style.overflow = previousBodyOverflow.current ?? "";
      documentElement.style.overflow = previousHtmlOverflow.current ?? "";
      body.style.overscrollBehavior =
        previousBodyOverscrollBehavior.current ?? "";
      documentElement.style.overscrollBehavior =
        previousHtmlOverscrollBehavior.current ?? "";
      previousBodyOverflow.current = null;
      previousHtmlOverflow.current = null;
      previousBodyOverscrollBehavior.current = null;
      previousHtmlOverscrollBehavior.current = null;
      body.classList.remove("area-detail-open");
    };
  }, [activeAreaId]);

  useLayoutEffect(() => {
    if (!activeAreaId) {
      return;
    }

    detailOverlayScrollRef.current?.scrollTo({
      top: 0,
      left: 0,
      behavior: "auto",
    });
  }, [activeAreaId]);

  useEffect(() => {
    if (!activeAreaId) {
      setDetailOverlayTop(0);
      setDetailOverlayHeight(null);
      return;
    }

    const updateStableOverlayHeight = () => {
      const nextViewport = getAreaDetailViewport();
      setDetailOverlayTop(Math.round(nextViewport.top));
      if (nextViewport.height > 0) {
        setDetailOverlayHeight(Math.round(nextViewport.height));
      }
      setAreaTransition((currentTransition) => {
        if (!currentTransition || currentTransition.phase === "closing") {
          return currentTransition;
        }

        return {
          ...currentTransition,
          targetRect: getAreaDetailPopupRect(nextViewport),
          targetBorderRadius:
            getDesktopCommandAreaDetailRect()
              ? 0
              : window.innerWidth >= 768
                ? AREA_DETAIL_BORDER_RADIUS
                : 0,
        };
      });
    };

    updateStableOverlayHeight();
    window.addEventListener("resize", updateStableOverlayHeight);
    window.addEventListener("orientationchange", updateStableOverlayHeight);
    window.visualViewport?.addEventListener("resize", updateStableOverlayHeight);

    return () => {
      window.removeEventListener("resize", updateStableOverlayHeight);
      window.removeEventListener("orientationchange", updateStableOverlayHeight);
      window.visualViewport?.removeEventListener(
        "resize",
        updateStableOverlayHeight
      );
    };
  }, [activeAreaId]);

  useEffect(() => {
    const closeActiveDetail = () => closeAreaDetail();

    window.addEventListener(CLOSE_ACTIVE_AREA_DETAIL_EVENT, closeActiveDetail);
    return () => {
      window.removeEventListener(
        CLOSE_ACTIVE_AREA_DETAIL_EVENT,
        closeActiveDetail
      );
    };
  }, [closeAreaDetail]);

  useEffect(() => {
    if (!activeAreaId) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeAreaDetail();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeAreaId, closeAreaDetail]);

  const openAreaDetail = (
    areaId: string,
    event: MouseEvent<HTMLButtonElement>
  ) => {
    const sourceElement = event.currentTarget;
    const sourceRect = measureAreaRect(sourceElement.getBoundingClientRect());

    if (sourceRect.width <= 0 || sourceRect.height <= 0) {
      return;
    }

    void hapticPress();
    scrollAreaDashboardPageToTop();

    const nextViewport = getAreaDetailViewport();
    const targetRect = getAreaDetailPopupRect(nextViewport);
    setDetailOverlayTop(Math.round(nextViewport.top));
    if (nextViewport.height > 0) {
      setDetailOverlayHeight(Math.round(nextViewport.height));
    }
    setAreaTransition({
      areaId,
      phase: "opening",
      sourceRect,
      targetRect,
      sourceBorderRadius: getElementBorderRadius(sourceElement),
      targetBorderRadius:
        getDesktopCommandAreaDetailRect()
          ? 0
          : window.innerWidth >= 768
            ? AREA_DETAIL_BORDER_RADIUS
            : 0,
      closeRect: null,
    });
    setActiveAreaId(areaId);
  };

  const isAreaCommandCenterDetail =
    Boolean(areaTransition && getDesktopCommandAreaDetailRect());

  const effectiveAreaDetailHeight =
    isAreaCommandCenterDetail && areaTransition
      ? areaTransition.targetRect.height
      : detailOverlayHeight;

  const detailOverlayStyle = {
    "--area-detail-overlay-height": effectiveAreaDetailHeight
      ? `${effectiveAreaDetailHeight}px`
      : "100dvh",
  } as CSSProperties;

  const detailOverlayScrollStyle = {
    top:
      isAreaCommandCenterDetail && areaTransition
        ? `${areaTransition.targetRect.top}px`
        : `${detailOverlayTop}px`,
    height:
      isAreaCommandCenterDetail && areaTransition
        ? `${areaTransition.targetRect.height}px`
        : detailOverlayHeight
          ? `${detailOverlayHeight}px`
          : "100dvh",
    ...(isAreaCommandCenterDetail && areaTransition
      ? {
          left: `${areaTransition.targetRect.left}px`,
          right: "auto",
          width: `${areaTransition.targetRect.width}px`,
        }
      : {}),
  } as CSSProperties;
  const areaShellRect =
    areaTransition?.phase === "closing"
      ? (areaTransition.closeRect ?? areaTransition.targetRect)
      : areaTransition?.targetRect;
  const areaShellIsFallbackClose =
    areaTransition?.phase === "closing" && !areaTransition.closeRect;
  const areaShellBorderRadius =
    areaTransition?.phase === "closing" && areaTransition.closeRect
      ? areaTransition.sourceBorderRadius
      : (areaTransition?.targetBorderRadius ?? AREA_DETAIL_BORDER_RADIUS);
  const areaDetailContentVisible = areaTransition?.phase === "open";
  const isAreaSourceCardHidden =
    areaTransition !== null &&
    areaTransition.areaId === activeAreaId &&
    areaTransition.phase !== "open";

  const areaDetailOverlay =
    selectedArea && areaTransition && areaShellRect
      ? (() => {
          const openingTransform = getAreaDetailTransform(
            areaTransition.sourceRect,
            areaTransition.targetRect
          );
          const activeShellRect =
            areaTransition.phase === "closing" && areaTransition.closeRect
              ? areaTransition.closeRect
              : areaTransition.targetRect;
          const activeTransform = getAreaDetailTransform(
            activeShellRect,
            areaTransition.targetRect
          );

          return (
            <div
              ref={detailOverlayScrollRef}
              data-area-detail-scroll
              className={cn(
                "fixed inset-x-0 z-40 overflow-x-hidden overflow-y-auto overscroll-y-contain [overflow-anchor:none] [-webkit-overflow-scrolling:touch]",
                isAreaCommandCenterDetail
                  ? "bg-black pb-0"
                  : "bg-black pb-0 sm:bg-transparent sm:pb-[calc(2rem+env(safe-area-inset-bottom,0px))]"
              )}
              style={detailOverlayScrollStyle}
            >
              <motion.div
                className={cn(
                  "pointer-events-none fixed inset-0 bg-black/60 backdrop-blur-md",
                  isAreaCommandCenterDetail && "hidden"
                )}
                initial={{ opacity: 0 }}
                animate={{
                  opacity: areaTransition.phase === "closing" ? 0 : 1,
                }}
                transition={{ duration: 0.18, ease: "easeOut" }}
              />
              <motion.div
                role="dialog"
                aria-modal={!isAreaCommandCenterDetail}
                aria-label={`${selectedArea.label} area dashboard`}
                className={cn(
                  "relative z-10 flex min-h-[var(--area-detail-overlay-height,100dvh)] max-h-none w-full flex-col",
                  isAreaCommandCenterDetail
                    ? "rounded-none border-0 bg-black shadow-none ring-0"
                    : "mx-auto max-w-none rounded-none border-0 bg-black shadow-none ring-0 sm:app-card sm:max-w-[min(100vw-4rem,640px)] sm:rounded-3xl sm:shadow-[0_6px_24px_rgba(0,0,0,0.18)] lg:max-w-[min(100vw-6rem,960px)] xl:max-w-[min(100vw-8rem,1160px)]",
                  areaTransition.phase === "open"
                    ? "overflow-visible"
                    : "overflow-hidden"
                )}
                style={{
                  ...detailOverlayStyle,
                  width: areaTransition.targetRect.width,
                  maxWidth: isAreaCommandCenterDetail ? "none" : undefined,
                  marginLeft: isAreaCommandCenterDetail ? 0 : undefined,
                  marginRight: isAreaCommandCenterDetail ? 0 : undefined,
                  transformOrigin: "top left",
                }}
                initial={{
                  x: openingTransform.x,
                  y: openingTransform.y,
                  scaleX: openingTransform.scaleX,
                  scaleY: openingTransform.scaleY,
                  borderRadius: areaTransition.sourceBorderRadius,
                  opacity: 1,
                }}
                animate={{
                  x:
                    areaTransition.phase === "closing" ? activeTransform.x : 0,
                  y:
                    areaTransition.phase === "closing" ? activeTransform.y : 0,
                  scaleX: areaShellIsFallbackClose
                    ? 0.96
                    : areaTransition.phase === "closing"
                      ? activeTransform.scaleX
                      : 1,
                  scaleY: areaShellIsFallbackClose
                    ? 0.96
                    : areaTransition.phase === "closing"
                      ? activeTransform.scaleY
                      : 1,
                  borderRadius: areaShellBorderRadius,
                  opacity: areaShellIsFallbackClose ? 0 : 1,
                }}
                transition={
                  areaTransition.phase === "closing"
                    ? {
                        duration: 0.32,
                        ease: [0.22, 1, 0.36, 1],
                      }
                    : {
                        duration: 0.48,
                        ease: [0.22, 1, 0.36, 1],
                      }
                }
                onAnimationComplete={handleAreaShellAnimationComplete}
              >
                <motion.div
                  className="min-h-full w-full overflow-visible"
                  initial={{ opacity: 0 }}
                  animate={{
                    opacity: areaTransition.phase === "closing" ? 0 : 1,
                  }}
                  transition={{
                    duration: 0.3,
                    delay: areaTransition.phase === "opening" ? 0.1 : 0,
                    ease: "easeOut",
                  }}
                >
                  <AreaDetail area={selectedArea} onClose={closeAreaDetail} />
                </motion.div>
              </motion.div>
            </div>
          );
        })()
      : null;

  return (
    <div>
      <div className="app-dashboard-areas-panel px-4">
        <div className="grid grid-cols-4 gap-1 lg:max-w-[820px] lg:grid-cols-4 lg:gap-3">
          {sortedAreas.map((area) => (
            <AreaCard
              key={area.id}
              area={area}
              goalCount={goalCounts[area.id] ?? 0}
              status={areaStatuses[area.id] ?? "neutral"}
              isHidden={isAreaSourceCardHidden && areaTransition?.areaId === area.id}
              onClick={(event) => openAreaDetail(area.id, event)}
              setCardRef={setAreaCardRef}
            />
          ))}
        </div>
      </div>

      {isPortalMounted ? createPortal(areaDetailOverlay, document.body) : null}
    </div>
  );
}

export function AreasContainer({ refreshRef }: { refreshRef?: Ref<AreasHandle> } = {}) {
  const gridRef = useRef<AreasHandle>(null);
  const monumentsRef = useRef<MonumentContainerHandle>(null);
  useImperativeHandle(refreshRef, () => ({
    async refresh() {
      await waitForAll([gridRef.current?.refresh(), monumentsRef.current?.refresh()]);
    },
  }), []);

  const pagerViewportRef = useRef<HTMLDivElement | null>(null);
  const areasSlideRef = useRef<HTMLDivElement | null>(null);
  const pagerSlideRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [activePagerPage, setActivePagerPage] = useState(0);
  const [pagerHeight, setPagerHeight] = useState<number | null>(null);
  const [slideRegistryVersion, setSlideRegistryVersion] = useState(0);

  const setPagerSlideRef = useCallback(
    (pageIndex: number, node: HTMLDivElement | null) => {
      if (node) {
        if (pagerSlideRefs.current.get(pageIndex) === node) {
          return;
        }

        pagerSlideRefs.current.set(pageIndex, node);
      } else {
        if (!pagerSlideRefs.current.has(pageIndex)) {
          return;
        }

        pagerSlideRefs.current.delete(pageIndex);
      }

      setSlideRegistryVersion((version) => version + 1);
    },
    []
  );

  const setMonumentPageRef = useCallback(
    (pageIndex: number, node: HTMLDivElement | null) => {
      setPagerSlideRef(pageIndex + 1, node);
    },
    [setPagerSlideRef]
  );

  const measurePagerSlide = useCallback((pageIndex = activePagerPage) => {
    const activeSlide =
      pageIndex === 0 ? areasSlideRef.current : pagerSlideRefs.current.get(pageIndex);
    const fallbackSlide = areasSlideRef.current;
    const slide = activeSlide ?? fallbackSlide;

    if (!slide) {
      return;
    }

    let nextHeight = slide.getBoundingClientRect().height;

    if (nextHeight <= 0 && slide !== fallbackSlide) {
      nextHeight = fallbackSlide?.getBoundingClientRect().height ?? 0;
    }

    if (nextHeight <= 0) {
      return;
    }

    setPagerHeight(Math.ceil(nextHeight));
  }, [activePagerPage]);

  useLayoutEffect(() => {
    measurePagerSlide(activePagerPage);
  }, [activePagerPage, measurePagerSlide]);

  useEffect(() => {
    const areasSlide = areasSlideRef.current;
    const pagerSlides = Array.from(pagerSlideRefs.current.values());

    if (!areasSlide && pagerSlides.length === 0) {
      return;
    }

    if (typeof ResizeObserver === "undefined") {
      const handleResize = () => {
        measurePagerSlide(activePagerPage);
      };

      measurePagerSlide(activePagerPage);
      window.addEventListener("resize", handleResize);

      return () => {
        window.removeEventListener("resize", handleResize);
      };
    }

    const observer = new ResizeObserver(() => {
      measurePagerSlide(activePagerPage);
    });

    if (areasSlide) {
      observer.observe(areasSlide);
    }

    pagerSlides.forEach((slide) => {
      observer.observe(slide);
    });

    return () => {
      observer.disconnect();
    };
  }, [activePagerPage, measurePagerSlide, slideRegistryVersion]);

  const handlePagerScroll = useCallback(() => {
    const viewport = pagerViewportRef.current;

    if (!viewport || viewport.clientWidth <= 0) {
      return;
    }

    const maxPage = Math.max(
      0,
      Math.round(viewport.scrollWidth / viewport.clientWidth) - 1
    );
    const nearestPage = Math.min(
      maxPage,
      Math.max(0, Math.round(viewport.scrollLeft / viewport.clientWidth))
    );

    if (activePagerPage !== nearestPage) {
      measurePagerSlide(nearestPage);
      setActivePagerPage(nearestPage);
    }
  }, [activePagerPage, measurePagerSlide]);

  useEffect(() => {
    window.addEventListener("resize", handlePagerScroll);

    return () => {
      window.removeEventListener("resize", handlePagerScroll);
    };
  }, [handlePagerScroll]);

  return (
    <section className="section app-dashboard-section app-dashboard-luxury-section mt-2">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="h-label app-dashboard-luxury-heading block">Areas</h2>
      </div>

      <div
        ref={pagerViewportRef}
        onScroll={handlePagerScroll}
        className="w-full overflow-x-auto overflow-y-hidden overscroll-x-contain snap-x snap-mandatory transition-[height] duration-150 ease-out [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={pagerHeight === null ? undefined : { height: pagerHeight }}
      >
        <div className="flex w-full items-start">
          <div ref={areasSlideRef} className="w-full shrink-0 snap-start">
            <AreasGrid refreshRef={gridRef} />
          </div>

          <MonumentContainer
            ref={monumentsRef}
            embedded
            paginated
            pageSize={8}
            onEmbeddedPageRef={setMonumentPageRef}
          />
        </div>
      </div>
    </section>
  );
}
