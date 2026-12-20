"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  MoreVertical,
  Pause,
  PencilLine,
  Play,
  Plus,
  Sparkles,
} from "lucide-react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { Goal, Project, Task } from "../types";
import {
  type ProjectCardMorphOrigin,
} from "./ProjectRow";
import type { FabEditTarget } from "@/components/ui/Fab";
import {
  DETAIL_ROW_EMOJI_CLASS,
  GOAL_LIBRARY_ROW_CLASS,
} from "@/components/ui/detail-row-styles";
import { normalizeGoalStatus } from "@/lib/goals/status";
import { GoalReveal } from "./GoalReveal";
import { GoalWorkspace } from "./GoalWorkspace";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import FlameEmber, { type FlameLevel } from "@/components/FlameEmber";
import { ProjectQuickEditDialog } from "./ProjectQuickEditDialog";
import { useFabCreation } from "@/components/ui/FabCreationContext";
import { hapticLongPress } from "@/lib/haptics/creatorHaptics";

const energyAccent: Record<Goal["energy"], { dot: string; bar: string }> = {
  No: {
    dot: "bg-slate-200",
    bar: "linear-gradient(90deg, rgba(148,163,184,0.7), rgba(71,85,105,0.3))",
  },
  Low: {
    dot: "bg-emerald-300",
    bar: "linear-gradient(90deg, rgba(74,222,128,0.8), rgba(13,148,136,0.3))",
  },
  Medium: {
    dot: "bg-sky-300",
    bar: "linear-gradient(90deg, rgba(56,189,248,0.8), rgba(99,102,241,0.35))",
  },
  High: {
    dot: "bg-amber-300",
    bar: "linear-gradient(90deg, rgba(251,191,36,0.85), rgba(249,115,22,0.4))",
  },
  Ultra: {
    dot: "bg-fuchsia-300",
    bar: "linear-gradient(90deg, rgba(244,114,182,0.9), rgba(168,85,247,0.4))",
  },
  Extreme: {
    dot: "bg-yellow-300",
    bar: "linear-gradient(90deg, rgba(250,204,21,0.9), rgba(244,63,94,0.45))",
  },
};

interface GoalCardProps {
  goal: Goal;
  onEdit?(): void;
  onToggleActive?(): void;
  onDelete?(): void;
  onBoost?(): void;
  onCardClick?(): void;
  onGoalLongPressEdit?: (goal: Goal, element: HTMLElement | null) => void;
  showWeight?: boolean;
  showCreatedAt?: boolean;
  showEmojiPrefix?: boolean;
  hideEnergyPill?: boolean;
  monumentContext?: boolean;
  variant?: "default" | "compact" | "library-list";
  selected?: boolean;
  drawerCompact?: boolean;
  showEnergyInCompact?: boolean;
  areaLibraryTile?: boolean;
  areaLibraryLarge?: boolean;
  onProjectUpdated?: (projectId: string, updates: Partial<Project>) => void;
  onProjectDeleted?: (projectId: string) => void;
  onProjectEditOpen?: (
    target: FabEditTarget,
    project: Project,
    origin: ProjectCardMorphOrigin | null
  ) => void;
  onTaskEditOpen?: (
    task: Task,
    project: Project,
    origin: ProjectCardMorphOrigin | null
  ) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  projectDropdownMode?: "default" | "tasks-only";
  onTaskToggleCompletion?: (
    goalId: string,
    projectId: string,
    taskId: string,
    currentCompletedAt: string | null
  ) => void;
  onAddTask?: (goalId: string) => void | Promise<void>;
  onProjectHoldComplete?: (
    goalId: string,
    projectId: string,
    stage: string
  ) => void;
  completeWhenProjectsDone?: boolean;
  completionTheme?: "auto" | "emerald" | "monument" | "border";
  suppressReadyToast?: boolean;
  hideGoalEditAction?: boolean;
  onManualComplete?: (
    goal: Goal,
    sourceRect?: DOMRect | null
  ) => void | boolean | Promise<void | boolean>;
  onManualUndo?: (goal: Goal) => void | boolean | Promise<void | boolean>;
  newProjectRevealId?: string | null;
  onNewProjectRevealComplete?: (projectId: string) => void;
  suppressDrawerOpenAnimation?: boolean;
  sourceCampaignId?: string | null;
}

function isProjectComplete(project: Project) {
  return (
    project.status === "Done" ||
    project.stage === "RELEASE" ||
    Number(project.progress ?? 0) >= 100
  );
}

function getProjectCompletedTimestamp(project: Project) {
  const projectWithCompletion = project as Project & {
    completedAt?: string | null;
    completed_at?: string | null;
  };

  return (
    projectWithCompletion.completedAt ?? projectWithCompletion.completed_at ?? null
  );
}

function areMemoizedProjectsEqual(previous: Project[], next: Project[]) {
  if (previous.length !== next.length) return false;

  return previous.every((project, index) => {
    const nextProject = next[index];
    return (
      project.id === nextProject.id &&
      project.status === nextProject.status &&
      project.stage === nextProject.stage &&
      project.progress === nextProject.progress &&
      getProjectCompletedTimestamp(project) ===
        getProjectCompletedTimestamp(nextProject)
    );
  });
}

const shellSpringTransition = {
  type: "spring",
  stiffness: 580,
  damping: 29,
  mass: 0.7,
} as const;

const projectDropdownTransition = {
  duration: 0.24,
  ease: [0.22, 1, 0.36, 1],
} as const;

const drawerCompactDropdownTransition = {
  duration: 0.48,
  ease: [0.16, 1, 0.3, 1],
} as const;

const drawerCompactDropdownCloseTransition = {
  duration: 0.4,
  ease: [0.4, 0, 0.2, 1],
} as const;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

type MotionDivProps = ComponentProps<typeof motion.div>;

function ProgressRing({ progress }: { progress: number }) {
  const size = 29;
  const stroke = 2.4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const safeProgress = Math.round(clamp(Number(progress) || 0, 0, 100));
  const offset = circumference - (safeProgress / 100) * circumference;

  return (
    <div className="relative grid h-[30px] w-[30px] shrink-0 place-items-center">
      <svg
        className="-rotate-90"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(244,244,245,0.11)" 
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(52,211,153,0.78)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
    </div>
  );
}

const detailRevealVariant = {
  hidden: { opacity: 0, height: 0, y: 6 },
  visible: {
    opacity: 1,
    height: "auto",
    y: 0,
    transition: projectDropdownTransition,
  },
  exit: {
    opacity: 0,
    height: 0,
    y: 4,
    transition: { duration: 0.22, ease: "easeOut" },
  },
} as const;

const drawerCompactDetailRevealVariant = {
  hidden: { opacity: 0, height: 0, y: -4 },
  visible: {
    opacity: 1,
    height: "auto",
    y: 0,
    transition: drawerCompactDropdownTransition,
  },
  exit: {
    opacity: 0,
    height: 0,
    y: -4,
    transition: drawerCompactDropdownCloseTransition,
  },
} as const;

const detailContentVariant = {
  hidden: { opacity: 0, y: 5 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      delay: 0.03,
      duration: 0.2,
      ease: "easeOut",
    },
  },
  exit: {
    opacity: 0,
    y: 3,
    transition: { duration: 0.18, ease: "easeOut" },
  },
} as const;

function GoalCardImpl({
  goal,
  onEdit,
  onToggleActive,
  onDelete,
  onBoost,
  onCardClick,
  onGoalLongPressEdit,
  showWeight = true,
  showCreatedAt = true,
  showEmojiPrefix = false,
  hideEnergyPill = false,
  variant = "default",
  selected = false,
  drawerCompact = false,
  showEnergyInCompact = false,
  areaLibraryTile = false,
  areaLibraryLarge = false,
  monumentContext = false,
  onProjectUpdated,
  onProjectDeleted,
  onProjectEditOpen,
  onTaskEditOpen,
  open: openProp,
  onOpenChange,
  projectDropdownMode = "default",
  onTaskToggleCompletion,
  onAddTask,
  onProjectHoldComplete,
  completeWhenProjectsDone = false,
  completionTheme = "auto",
  onManualComplete,
  onManualUndo,
  sourceCampaignId = null,
}: GoalCardProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = typeof openProp === "boolean";
  const open = isControlled ? (openProp as boolean) : internalOpen;
  const [loading] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const fabCreation = useFabCreation();
  const [editingProjectOrigin, setEditingProjectOrigin] =
    useState<ProjectCardMorphOrigin | null>(null);
  const [addingProject, setAddingProject] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const isDrawerCompactDefault = drawerCompact && variant === "default";
  const defaultCardRef = useRef<HTMLDivElement | null>(null);
  const manualCompletionPendingRef = useRef(false);
  const drawerCompactDropdownContentRef = useRef<HTMLDivElement | null>(null);
  const latestDrawerCompactDropdownHeightRef = useRef(0);
  const [drawerCompactDropdownHeight, setDrawerCompactDropdownHeight] =
    useState(0);

  const setOpen = useCallback(
    (value: boolean) => {
      if (!isControlled) {
        setInternalOpen(value);
      }
      onOpenChange?.(value);
    },
    [isControlled, onOpenChange]
  );

  const toggle = useCallback(() => {
    setOpen(!open);
  }, [open, setOpen]);

  const handleProjectLongPress = useCallback(
    (project: Project, origin: ProjectCardMorphOrigin | null) => {
      if (onProjectEditOpen) {
        onProjectEditOpen(
          {
            entityType: "PROJECT",
            entityId: project.id,
            title: project.name,
            status: project.status,
            stage: project.stage ?? null,
            progress: project.progress,
            completedAt: getProjectCompletedTimestamp(project),
            originRect: origin
              ? {
                  top: origin.y,
                  left: origin.x,
                  width: origin.width,
                  height: origin.height,
                }
              : null,
          },
          project,
          origin
        );
        return;
      }
      setEditingProjectOrigin(origin ?? null);
      setEditingProject(project);
    },
    [onProjectEditOpen]
  );

  useEffect(() => {
    if (!open || isDrawerCompactDefault) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const node = defaultCardRef.current;
      if (!node || !(event.target instanceof Node)) {
        return;
      }

      if (node.contains(event.target)) {
        return;
      }

      setOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isDrawerCompactDefault, open, setOpen]);

  useLayoutEffect(() => {
    if (!isDrawerCompactDefault || !open) {
      return;
    }

    const node = drawerCompactDropdownContentRef.current;
    if (!node) return;

    const updateMeasuredHeight = () => {
      const nextHeight = node.scrollHeight;
      if (nextHeight > 0) {
        latestDrawerCompactDropdownHeightRef.current = nextHeight;
      }
      setDrawerCompactDropdownHeight((currentHeight) =>
        Math.abs(currentHeight - nextHeight) > 0.5 ? nextHeight : currentHeight
      );
    };

    updateMeasuredHeight();

    if (typeof ResizeObserver === "undefined") return;

    const resizeObserver = new ResizeObserver(() => {
      updateMeasuredHeight();
    });
    resizeObserver.observe(node);

    return () => {
      resizeObserver.disconnect();
    };
  }, [goal.projects, isDrawerCompactDefault, open, projectDropdownMode]);

  const isTasksOnlyCompactShell =
    variant === "compact" && projectDropdownMode === "tasks-only";
  const compactShellClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const compactShellClickCountRef = useRef(0);
  const suppressCompactShellClickRef = useRef(false);
  const projectLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const projectLongPressTriggeredRef = useRef(false);
  const goalLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const goalLongPressTriggeredRef = useRef(false);
  const goalLongPressElementRef = useRef<HTMLElement | null>(null);
  const clearCompactShellClickTimer = useCallback(() => {
    if (compactShellClickTimerRef.current) {
      clearTimeout(compactShellClickTimerRef.current);
      compactShellClickTimerRef.current = null;
    }
  }, []);
  const cancelCompactShellClick = useCallback(() => {
    clearCompactShellClickTimer();
    compactShellClickCountRef.current = 0;
  }, [clearCompactShellClickTimer]);
  const cancelProjectLongPress = useCallback(() => {
    if (projectLongPressTimerRef.current) {
      clearTimeout(projectLongPressTimerRef.current);
      projectLongPressTimerRef.current = null;
    }
  }, []);
  const cancelGoalLongPress = useCallback(() => {
    if (goalLongPressTimerRef.current) {
      clearTimeout(goalLongPressTimerRef.current);
      goalLongPressTimerRef.current = null;
    }
  }, []);
  const triggerProjectHold = useCallback(() => {
    if (!onProjectHoldComplete) return;
    const project = goal.projects[0];
    if (!project) return;
    onProjectHoldComplete(goal.id, project.id, project.stage ?? "BUILD");
  }, [goal, onProjectHoldComplete]);
  const openFirstProjectEditor = useCallback(() => {
    const project = goal.projects[0];
    if (!project) return;
    handleProjectLongPress(project, null);
  }, [goal.projects, handleProjectLongPress]);
  const handleTasksOnlyCompactShellClick = useCallback(() => {
    if (suppressCompactShellClickRef.current) {
      suppressCompactShellClickRef.current = false;
      return;
    }

    compactShellClickCountRef.current += 1;

    if (compactShellClickCountRef.current === 1) {
      compactShellClickTimerRef.current = setTimeout(() => {
        compactShellClickTimerRef.current = null;
        compactShellClickCountRef.current = 0;
        toggle();
      }, 240);
      return;
    }

    cancelCompactShellClick();
    triggerProjectHold();
  }, [cancelCompactShellClick, toggle, triggerProjectHold]);
  const handleShellClick = useCallback(() => {
    if (goalLongPressTriggeredRef.current) {
      goalLongPressTriggeredRef.current = false;
      return;
    }

    if (isTasksOnlyCompactShell) {
      handleTasksOnlyCompactShellClick();
      return;
    }
    if (onCardClick) {
      onCardClick();
      return;
    }
    toggle();
  }, [
    handleTasksOnlyCompactShellClick,
    isTasksOnlyCompactShell,
    onCardClick,
    toggle,
  ]);
  const startProjectLongPress = useCallback(() => {
    if (!onProjectHoldComplete && !isTasksOnlyCompactShell) return;
    cancelProjectLongPress();
    if (isTasksOnlyCompactShell) {
      clearCompactShellClickTimer();
    }
    projectLongPressTriggeredRef.current = false;
    projectLongPressTimerRef.current = setTimeout(() => {
      projectLongPressTimerRef.current = null;
      projectLongPressTriggeredRef.current = true;
      void hapticLongPress();
      if (isTasksOnlyCompactShell) {
        cancelCompactShellClick();
        openFirstProjectEditor();
        return;
      }
      triggerProjectHold();
    }, 650);
  }, [
    cancelCompactShellClick,
    cancelProjectLongPress,
    clearCompactShellClickTimer,
    isTasksOnlyCompactShell,
    onProjectHoldComplete,
    openFirstProjectEditor,
    triggerProjectHold,
  ]);
  const handleProjectPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      cancelProjectLongPress();
      if (projectLongPressTriggeredRef.current) {
        projectLongPressTriggeredRef.current = false;
        if (isTasksOnlyCompactShell) {
          suppressCompactShellClickRef.current = true;
        }
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [cancelProjectLongPress, isTasksOnlyCompactShell]
  );
  const handleProjectPointerCancel = useCallback(() => {
    cancelProjectLongPress();
    projectLongPressTriggeredRef.current = false;
  }, [cancelProjectLongPress]);

  const startGoalLongPress = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!onGoalLongPressEdit) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;

      cancelGoalLongPress();
      goalLongPressTriggeredRef.current = false;
      goalLongPressElementRef.current = event.currentTarget;
      goalLongPressTimerRef.current = setTimeout(() => {
        goalLongPressTimerRef.current = null;
        goalLongPressTriggeredRef.current = true;
        void hapticLongPress();
        onGoalLongPressEdit(goal, goalLongPressElementRef.current);
      }, 520);
    },
    [cancelGoalLongPress, goal, onGoalLongPressEdit]
  );

  const handleShellPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (onGoalLongPressEdit) {
        startGoalLongPress(event);
        return;
      }
      startProjectLongPress();
    },
    [onGoalLongPressEdit, startGoalLongPress, startProjectLongPress]
  );

  const handleShellPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      cancelGoalLongPress();
      if (goalLongPressTriggeredRef.current) {
        event.preventDefault();
        event.stopPropagation();
        setTimeout(() => {
          goalLongPressTriggeredRef.current = false;
        }, 0);
        return;
      }
      handleProjectPointerUp(event);
    },
    [cancelGoalLongPress, handleProjectPointerUp]
  );

  const handleShellPointerCancel = useCallback(() => {
    cancelGoalLongPress();
    goalLongPressTriggeredRef.current = false;
    goalLongPressElementRef.current = null;
    handleProjectPointerCancel();
  }, [cancelGoalLongPress, handleProjectPointerCancel]);
  const handleShellContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (!onGoalLongPressEdit) return;

      event.preventDefault();
    },
    [onGoalLongPressEdit]
  );

  useEffect(() => cancelCompactShellClick, [cancelCompactShellClick]);
  useEffect(
    () => () => {
      cancelGoalLongPress();
    },
    [cancelGoalLongPress]
  );

  const handleAddProject = useCallback(async (originRect?: DOMRect) => {
    if (addingProject) return;
    setAddingProject(true);
    try {
      if (projectDropdownMode === "tasks-only") {
        await onAddTask?.(goal.id);
        return;
      }
      fabCreation?.requestProjectCreation(
        goal.id,
        originRect ?? null,
        sourceCampaignId
          ? {
              preserveDrawer: {
                type: "goal",
                id: goal.id,
                parentId: sourceCampaignId,
              },
            }
          : undefined
      );
    } finally {
      setAddingProject(false);
    }
  }, [
    addingProject,
    fabCreation,
    goal.id,
    onAddTask,
    projectDropdownMode,
    sourceCampaignId,
  ]);
  const canAddProjectFromHeader =
    projectDropdownMode === "tasks-only" ? Boolean(onAddTask) : Boolean(fabCreation);

  const closeProjectEditor = useCallback(() => {
    setEditingProject(null);
    setEditingProjectOrigin(null);
  }, []);

  const energy = energyAccent[goal.energy];
  const normalizedStatus = normalizeGoalStatus(goal.status, goal.active);
  const canToggleGoalStatus =
    Boolean(onToggleActive) && normalizedStatus !== "COMPLETED";
  const goalStatusActionLabel =
    normalizedStatus === "PAUSED" ? "Resume" : "Pause";
  const GoalStatusActionIcon = normalizedStatus === "PAUSED" ? Play : Pause;
  const allProjectsCompleted =
    goal.projects.length > 0 && goal.projects.every(isProjectComplete);
  const isCompleted =
    normalizedStatus === "COMPLETED" ||
    (completeWhenProjectsDone && allProjectsCompleted);
  const resolvedCompletionTheme =
    completionTheme === "auto"
      ? monumentContext
        ? "monument"
        : "emerald"
      : completionTheme;
  const isBorderOnlyCompleted =
    isCompleted && resolvedCompletionTheme === "border";
  const isMonumentCompactCompleted =
    isCompleted &&
    resolvedCompletionTheme === "monument" &&
    variant === "compact";
  const completedClass = isCompleted
    ? resolvedCompletionTheme === "border"
      ? "goal-card-emerald-outline completion-border-only"
      : resolvedCompletionTheme === "monument"
      ? variant === "compact"
        ? "border border-white/10 bg-white/[0.04] text-white/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),_0_4px_10px_rgba(0,0,0,0.45)] opacity-85"
        : "monument-completed"
      : variant === "compact"
        ? "emerald-completed-compact"
        : drawerCompact
          ? ""
          : "emerald-completed"
    : "";
  const completedIconClass = isCompleted
    ? isBorderOnlyCompleted
      ? "bg-white/5 text-white"
      : isMonumentCompactCompleted
      ? "bg-white/[0.045] border border-white/10 text-white/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] grayscale"
      : "bg-gradient-to-b from-[#0a5c3a] via-[#0a4f34] to-[#043022] border border-emerald-400/60 text-emerald-100 shadow-[inset_0_2px_0_rgba(255,255,255,0.08)]"
    : "bg-white/5 text-white";
  const progressBarStyle = {
    width: `${goal.progress}%`,
    height: "100%",
    borderRadius: "inherit",
    background:
      "linear-gradient(to bottom, #4fd18b 0%, #2fb36f 50%, #21965b 100%)",
    boxShadow:
      "inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -1px 0 rgba(0,0,0,0.35)",
  };
  const createdAt = useMemo(() => {
    if (goal.createdAt) return new Date(goal.createdAt).toLocaleDateString();
    if (goal.updatedAt) return new Date(goal.updatedAt).toLocaleDateString();
    return null;
  }, [goal.createdAt, goal.updatedAt]);
  const etaDisplay = useMemo(() => {
    if (!goal.estimatedCompletionAt) return null;
    return new Date(goal.estimatedCompletionAt).toLocaleDateString();
  }, [goal.estimatedCompletionAt]);
  const shellMotionProps = prefersReducedMotion
    ? {}
    : {
        whileTap: { scale: 0.962, y: 2 },
        transition: shellSpringTransition,
      };
  const drawerCompactOpenDuration = clamp(
    0.45 + drawerCompactDropdownHeight / 900,
    0.55,
    1.15
  );
  const latestDrawerCompactDropdownHeight = Math.max(
    drawerCompactDropdownHeight,
    latestDrawerCompactDropdownHeightRef.current
  );
  const drawerCompactCloseDuration = clamp(
    0.75 + latestDrawerCompactDropdownHeight / 900,
    0.85,
    1.45
  );
  const drawerCompactMeasuredDetailMotionProps: MotionDivProps = prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0.08 },
      }
    : {
        initial: { opacity: 0, height: 0 },
        animate: {
          opacity: 1,
          height: latestDrawerCompactDropdownHeight,
          transition: {
            height: {
              duration: drawerCompactOpenDuration,
              ease: [0.25, 0.1, 0.25, 1],
            },
            opacity: { duration: 0.18, ease: "linear" },
          },
        },
        exit: {
          opacity: [1, 1, 0.92],
          height: 0,
          transition: {
            height: {
              duration: drawerCompactCloseDuration,
              ease: "linear",
            },
            opacity: {
              duration: drawerCompactCloseDuration,
              ease: "linear",
              times: [0, 0.82, 1],
            },
          },
        },
      };
  const drawerCompactMeasuredContentMotionProps: MotionDivProps = prefersReducedMotion
    ? {
        initial: false,
      }
    : {
        initial: { opacity: 0, y: 5 },
        animate: {
          opacity: 1,
          y: 0,
          transition: {
            delay: 0.03,
            duration: 0.2,
            ease: "easeOut",
          },
        },
        exit: {
          opacity: [1, 1, 0.92],
          y: 0,
          transition: {
            opacity: {
              duration: drawerCompactCloseDuration,
              ease: "linear",
              times: [0, 0.82, 1],
            },
            y: { duration: drawerCompactCloseDuration, ease: "linear" },
          },
        },
      };
  const detailMotionProps: MotionDivProps = prefersReducedMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: isDrawerCompactDefault ? 0.08 : 0.12 },
      }
    : {
        variants: isDrawerCompactDefault
          ? drawerCompactDetailRevealVariant
          : detailRevealVariant,
        initial: "hidden" as const,
        animate: "visible" as const,
        exit: "exit" as const,
      };
  const defaultLongPressEditClass = onGoalLongPressEdit
    ? "select-none touch-manipulation [user-select:none] [-webkit-touch-callout:none] [-webkit-user-select:none]"
    : "";
  const isOpenWorkspacePresentation = open && !isDrawerCompactDefault;

  // When switching down the list, only compensate for layout lost above
  // the tapped row. Measuring in scroll coordinates preserves manual scrolling.
  const headerAnchor = useRef<{
    button: HTMLButtonElement;
    scroller: HTMLElement;
    top: number;
  } | null>(null);
  useLayoutEffect(() => {
    const anchor = headerAnchor.current;
    headerAnchor.current = null;
    if (!open || !anchor) return;

    const { button, scroller } = anchor;
    let frame = 0;
    let previousTop = anchor.top;
    let remainder = 0;
    const followHeader = () => {
      const top = button.getBoundingClientRect().top + scroller.scrollTop;
      const delta = top - previousTop + remainder;
      if (delta) {
        const target = Math.max(0, scroller.scrollTop + delta);
        scroller.scrollTop = target;
        remainder = target - scroller.scrollTop;
      }
      previousTop = top;
      if (button.nextElementSibling?.getAnimations?.().length) {
        frame = requestAnimationFrame(followHeader);
      }
    };
    followHeader();
    return () => cancelAnimationFrame(frame);
  }, [open]);

  if (variant === "library-list") {
    const progress = Math.round(clamp(Number(goal.progress) || 0, 0, 100));
    const isListCompleted = normalizedStatus === "COMPLETED";
    const isListReadyToComplete =
      !isListCompleted &&
      progress >= 100 &&
      allProjectsCompleted &&
      Boolean(onManualComplete);
    const projectCount = goal.projects.length;
    const itemIcon = goal.emoji?.trim() || goal.monumentEmoji?.trim() || ".";
    const displayTitle = goal.title;
    const listCompletedClass = isListCompleted
      ? "shimmer-border-complete focus-pomo-start-glint relative isolate z-0 !overflow-hidden !border-green-900/45 !bg-[linear-gradient(155deg,rgba(34,197,94,0.94)_0%,rgba(22,163,74,0.97)_48%,rgba(21,128,61,0.98)_100%)] !text-white !ring-1 !ring-green-900/45 !shadow-[0_22px_38px_rgba(0,0,0,0.34),0_9px_18px_rgba(3,83,45,0.22),inset_0_1px_0_rgba(255,255,255,0.045),inset_0_-2px_8px_rgba(0,0,0,0.11),inset_0_0_0_1px_rgba(0,0,0,0.08)]"
      : "";
    const listContainerClass = [
      "group relative w-full overflow-hidden rounded-[8px] border border-white/[0.055] bg-[#090A0D]/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.02)] transition-colors hover:bg-[#101116]",
      selected ? "goal-card-emerald-outline" : "",
      listCompletedClass,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <>
        <div className={listContainerClass} data-variant="library-list">
          <motion.button
            type="button"
            onClick={(event) => {
              const button = event.currentTarget;
              const scroller = button.closest<HTMLElement>("[data-area-detail-scroll]");
              if (!open && scroller && !goalLongPressTriggeredRef.current) {
                headerAnchor.current = {
                  button,
                  scroller,
                  top: button.getBoundingClientRect().top + scroller.scrollTop,
                };
              }
              handleShellClick();
            }}
            aria-expanded={onCardClick ? undefined : open}
            aria-controls={onCardClick ? undefined : `goal-${goal.id}`}
            onPointerDown={handleShellPointerDown}
            onPointerUp={handleShellPointerUp}
            onPointerCancel={handleShellPointerCancel}
            onPointerLeave={handleShellPointerCancel}
            onContextMenu={handleShellContextMenu}
            className={`${GOAL_LIBRARY_ROW_CLASS} ${defaultLongPressEditClass}`}
            {...shellMotionProps}
          >
            {isListCompleted ? (
            <span
              role={onManualUndo ? "checkbox" : undefined}
              aria-checked={onManualUndo ? true : undefined}
              tabIndex={onManualUndo ? 0 : undefined}
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={(event) => {
                if (!onManualUndo) return;
                event.preventDefault();
                event.stopPropagation();
                if (manualCompletionPendingRef.current) return;
                manualCompletionPendingRef.current = true;
                void Promise.resolve(onManualUndo(goal)).then(
                  () => { manualCompletionPendingRef.current = false; },
                  () => { manualCompletionPendingRef.current = false; }
                );
              }}
              onKeyDown={(event) => {
                if (!onManualUndo || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                event.stopPropagation();
                if (manualCompletionPendingRef.current) return;
                manualCompletionPendingRef.current = true;
                void Promise.resolve(onManualUndo(goal)).then(
                  () => { manualCompletionPendingRef.current = false; },
                  () => { manualCompletionPendingRef.current = false; }
                );
              }}
              className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-emerald-200/45 bg-emerald-500 text-white shadow-[0_8px_16px_rgba(3,83,45,0.24),inset_0_1px_0_rgba(255,255,255,0.24)] ${onManualUndo ? "cursor-pointer hover:brightness-110 active:scale-95" : ""}`}
              aria-label="Goal completed"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m5 12 4 4L19 6" />
              </svg>
            </span>
          ) : isListReadyToComplete ? (
            <span
              tabIndex={0}
              aria-label={`Complete ${goal.title}`}
              title="Complete goal"
              onPointerDown={(event) => {
                event.stopPropagation();
              }}
              onPointerUp={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();

                const sourceRect =
                  event.currentTarget.getBoundingClientRect();

                if (manualCompletionPendingRef.current) return;
                manualCompletionPendingRef.current = true;
                void Promise.resolve(onManualComplete?.(goal, sourceRect)).then(
                  () => { manualCompletionPendingRef.current = false; },
                  () => { manualCompletionPendingRef.current = false; }
                );
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;

                event.preventDefault();
                event.stopPropagation();

                const sourceRect =
                  event.currentTarget.getBoundingClientRect();

                if (manualCompletionPendingRef.current) return;
                manualCompletionPendingRef.current = true;
                void Promise.resolve(onManualComplete?.(goal, sourceRect)).then(
                  () => { manualCompletionPendingRef.current = false; },
                  () => { manualCompletionPendingRef.current = false; }
                );
              }}
              aria-checked={false}
              role="checkbox"
              className="shrink-0 cursor-pointer rounded-full transition hover:brightness-125 active:scale-95"
            >
              <ProgressRing progress={progress} />
            </span>
          ) : (
            <ProgressRing progress={progress} />
          )}
            <div
              className={DETAIL_ROW_EMOJI_CLASS}
              aria-hidden="true"
            >
              {itemIcon}
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id={`goal-${goal.id}-label`}
                className={`truncate text-[13.5px] font-semibold leading-tight sm:text-[14px] ${isListCompleted ? "text-emerald-50" : "text-zinc-100/88"}`}
                title={goal.title}
              >
                {displayTitle}
              </h3>
              <p className={`mt-px text-[10px] font-normal leading-none ${isListCompleted ? "text-emerald-100/65" : "text-white/38"}`}>
                {projectCount} {projectCount === 1 ? "project" : "projects"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <span className={`min-w-[1.75rem] text-right text-[12.5px] font-medium tabular-nums ${isListCompleted ? "text-emerald-50/90" : "text-white/58"}`}>
                {progress}%
              </span>
              <ChevronRight className={`h-3.5 w-3.5 ${isListCompleted ? "text-emerald-100/70" : "text-white/24"}`} aria-hidden />
            </div>
          </motion.button>

          <GoalReveal open={open} empty={projectCount === 0}>
            <div className="overflow-hidden border-t border-white/[0.06] bg-black/[0.12]">
              <div className="px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
                <GoalWorkspace
                  goal={goal}
                  loading={loading}
                  alwaysShowNotes={projectDropdownMode !== "tasks-only"}
                  onProjectLongPress={handleProjectLongPress}
                  onProjectUpdated={onProjectUpdated}
                  projectDropdownMode={projectDropdownMode}
                  onAddProject={handleAddProject}
                  addingProject={addingProject}
                  onTaskEditOpen={onTaskEditOpen}
                  onTaskToggleCompletion={onTaskToggleCompletion}
                />
              </div>
            </div>
          </GoalReveal>
        </div>

        {!onProjectEditOpen ? (
          <ProjectQuickEditDialog
            project={editingProject}
            goalId={goal.id}
            origin={editingProjectOrigin}
            onClose={closeProjectEditor}
            onUpdated={(projectId, updates) =>
              onProjectUpdated?.(projectId, updates)
            }
            onDeleted={(projectId) => onProjectDeleted?.(projectId)}
          />
        ) : null}
      </>
    );
  }

  // Compact tile for dense mobile grids
  if (variant === "compact") {
    const containerBase =
      "group relative h-full rounded-[13px] p-1.5 text-white goal-card sm:rounded-2xl sm:p-4";
    const longPressEditClass = onGoalLongPressEdit
      ? "select-none touch-manipulation [user-select:none] [-webkit-touch-callout:none] [-webkit-user-select:none]"
      : "";
    const containerClass = [
      containerBase,
      completedClass,
      isTasksOnlyCompactShell
        ? "select-none touch-manipulation [-webkit-touch-callout:none] [-webkit-user-select:none]"
        : "",
      selected ? "goal-card-emerald-outline" : "",
      areaLibraryTile
        ? "!h-[74px] !min-h-[74px] !aspect-auto !rounded-[11px] !border-white/[0.10] !bg-none !bg-[#0B0D10] !p-1 !ring-0 !shadow-[inset_0_1px_0_rgba(255,255,255,0.035),0_10px_18px_-16px_rgba(0,0,0,0.95)]"
        : areaLibraryLarge
          ? "min-h-[96px] aspect-[5/6]"
          : showEnergyInCompact
            ? "min-h-[60px]"
            : "min-h-[92px] sm:min-h-[96px] aspect-[14/23] sm:aspect-[5/6]",
    ]
      .filter(Boolean)
      .join(" ");
    const compactPressClass = [
      isTasksOnlyCompactShell
        ? "select-none touch-manipulation [-webkit-touch-callout:none] [-webkit-user-select:none]"
        : "",
      longPressEditClass,
    ]
      .filter(Boolean)
      .join(" ");
    const displayEmoji =
      typeof (goal.emoji ?? goal.monumentEmoji) === "string" &&
      (goal.emoji ?? goal.monumentEmoji)?.trim().length
        ? (goal.emoji ?? goal.monumentEmoji)?.trim()
        : goal.title.slice(0, 2).toUpperCase();
    const flameLevel = (goal.energyCode ? goal.energyCode : goal.energy ?? "No")
      .toString()
      .toUpperCase() as FlameLevel;

    if (showEnergyInCompact) {
      return (
        <>
          <div
            className={containerClass}
            data-variant="compact"
            data-build-tag="gc-test-01"
          >
            <div className="relative z-0 flex h-full min-w-0 flex-col items-stretch">
              <motion.button
                type="button"
                onClick={handleShellClick}
                aria-expanded={onCardClick ? undefined : open}
                aria-controls={onCardClick ? undefined : `goal-${goal.id}`}
                onPointerDown={handleShellPointerDown}
                onPointerUp={handleShellPointerUp}
                onPointerCancel={handleShellPointerCancel}
                onPointerLeave={handleShellPointerCancel}
                onContextMenu={handleShellContextMenu}
                className={`flex w-full items-center justify-between text-left text-sm select-none ${compactPressClass}`}
                {...shellMotionProps}
              >
                <div className="flex items-center gap-2">
                  <div className={
                    areaLibraryTile
                      ? "flex h-[22px] w-[22px] items-center justify-center rounded-[7px] border border-white/[0.08] bg-white/[0.035] text-[11px] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
                      : "flex h-7 w-7 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm font-semibold shadow-[inset_0_-1px_0_rgba(255,255,255,0.05)]"
                  }>
                    {displayEmoji}
                  </div>
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="font-semibold leading-tight truncate text-sm">
                      {goal.title}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] text-white/60">
                      <FlameEmber level={flameLevel} size="xs" />
                      <span className="uppercase tracking-[0.2em]">
                        {goal.energy}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <p className="text-[11px] text-white/70">{goal.progress}%</p>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform text-white/60 ${
                      open ? "rotate-180" : ""
                    }`}
                  />
                </div>
              </motion.button>

              <AnimatePresence initial={false}>
                {open ? (
                  <CompactProjectsOverlay
                    goal={goal}
                    loading={loading}
                    onClose={toggle}
                    onProjectLongPress={handleProjectLongPress}
                    onProjectUpdated={onProjectUpdated}
                    projectDropdownMode={projectDropdownMode}
                    onAddProject={handleAddProject}
                    addingProject={addingProject}
                    onEdit={onEdit}
                    onTaskEditOpen={onTaskEditOpen}
                    onTaskToggleCompletion={onTaskToggleCompletion}
                  />
                ) : null}
              </AnimatePresence>
            </div>
          </div>
          {!onProjectEditOpen ? (
            <ProjectQuickEditDialog
              project={editingProject}
              goalId={goal.id}
              origin={editingProjectOrigin}
              onClose={closeProjectEditor}
              onUpdated={(projectId, updates) =>
                onProjectUpdated?.(projectId, updates)
              }
              onDeleted={(projectId) => onProjectDeleted?.(projectId)}
            />
          ) : null}
        </>
      );
    }

    return (
      <>
        <div
          className={containerClass}
          data-variant="compact"
          data-build-tag="gc-test-01"
        >
          <div className="relative z-0 flex h-full min-w-0 flex-col items-stretch">
            <motion.button
              type="button"
              onClick={handleShellClick}
              aria-expanded={onCardClick ? undefined : open}
              aria-controls={onCardClick ? undefined : `goal-${goal.id}`}
              onPointerDown={handleShellPointerDown}
              onPointerUp={handleShellPointerUp}
              onPointerCancel={handleShellPointerCancel}
              onPointerLeave={handleShellPointerCancel}
              onContextMenu={handleShellContextMenu}
              className={`flex flex-1 flex-col items-center gap-1 min-w-0 text-center ${compactPressClass}`}
              {...shellMotionProps}
            >
              <div
                className={
                  areaLibraryLarge
                    ? `flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-base font-semibold shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_6px_12px_rgba(0,0,0,0.35)] ${completedIconClass}`
                    : `flex h-7 w-7 items-center justify-center rounded-[10px] border border-white/10 text-sm font-semibold shadow-[inset_0_-1px_0_rgba(255,255,255,0.06),_0_5px_10px_rgba(0,0,0,0.32)] sm:h-9 sm:w-9 sm:rounded-xl sm:text-base ${completedIconClass}`
                }
              >
                {goal.emoji ?? goal.monumentEmoji ?? goal.title.slice(0, 2)}
              </div>
              <h3
                id={`goal-${goal.id}-label`}
                className={
                  areaLibraryTile
                    ? "max-w-full px-0 text-center text-[6.75px] font-semibold leading-[0.95] line-clamp-3 break-normal [overflow-wrap:normal] [word-break:normal] min-h-[2.75em] sm:text-[7px]"
                    : areaLibraryLarge
                      ? "max-w-full px-1 text-center text-[8px] leading-snug font-semibold line-clamp-2 break-words min-h-[2.4em]"
                      : "max-w-full px-0.5 text-center text-[9px] leading-[1.05] font-semibold line-clamp-3 break-words min-h-[2.9em] sm:px-1 sm:text-[8px] sm:leading-snug sm:line-clamp-2 sm:min-h-[2.4em]"
                }
                title={goal.title}
                style={{ hyphens: areaLibraryTile ? "none" : "auto" }}
              >
                {showEmojiPrefix && (goal.emoji ?? goal.monumentEmoji)
                  ? `${goal.emoji ?? goal.monumentEmoji} `
                  : ""}
                {goal.title}
              </h3>
              <div
                className={
                  areaLibraryLarge
                    ? "mt-1 h-[14px] w-full overflow-hidden rounded-[999px] border-2 border-[#0f1115] bg-[#1b1e24]"
                    : "mt-auto h-1 w-full overflow-hidden rounded-[999px] border border-[#0f1115] bg-[#1b1e24] sm:mt-1 sm:h-[14px] sm:border-2"
                }
                style={{
                  boxShadow:
                    "inset 0 2px 3px rgba(0,0,0,0.6), 0 1px 2px rgba(255,255,255,0.08)",
                }}
              >
                <div
                  className="h-full rounded-[999px]"
                  style={progressBarStyle}
                />
              </div>
            </motion.button>

            <AnimatePresence initial={false}>
              {open ? (
                <CompactProjectsOverlay
                  goal={goal}
                  loading={loading}
                  onClose={toggle}
                  onProjectLongPress={handleProjectLongPress}
                  onProjectUpdated={onProjectUpdated}
                  projectDropdownMode={projectDropdownMode}
                  onAddProject={handleAddProject}
                  addingProject={addingProject}
                  onEdit={onEdit}
                  onToggleActive={onToggleActive}
                  onTaskEditOpen={onTaskEditOpen}
                  onTaskToggleCompletion={onTaskToggleCompletion}
                />
              ) : null}
            </AnimatePresence>
          </div>
        </div>
        {!onProjectEditOpen ? (
          <ProjectQuickEditDialog
            project={editingProject}
            goalId={goal.id}
            origin={editingProjectOrigin}
            onClose={closeProjectEditor}
            onUpdated={(projectId, updates) =>
              onProjectUpdated?.(projectId, updates)
            }
            onDeleted={(projectId) => onProjectDeleted?.(projectId)}
          />
        ) : null}
      </>
    );
  }

  const defaultContainerClass = [
    isDrawerCompactDefault
      ? "group relative mb-1 h-full overflow-hidden rounded-lg goal-card p-1.5 text-white transition-[background-color,border-color,box-shadow] duration-200 sm:rounded-xl sm:p-2"
      : isOpenWorkspacePresentation
        ? "group relative mb-2 overflow-hidden rounded-xl goal-card p-3 text-white transition-[background-color,border-color,box-shadow] duration-200 sm:mb-3 sm:p-4"
        : "group relative mb-2.5 h-full overflow-hidden rounded-xl goal-card p-2.5 text-white transition-[background-color,border-color,box-shadow] duration-200 sm:mb-3 sm:p-3",
    completedClass,
  ]
    .filter(Boolean)
    .join(" ");
  const shellStateClass = open
    ? isCompleted && !isBorderOnlyCompleted
      ? isDrawerCompactDefault
        ? "border border-emerald-300/50 bg-emerald-950/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
        : "border border-emerald-300/55 shadow-[0_24px_44px_-28px_rgba(16,185,129,0.48),inset_0_1px_0_rgba(255,255,255,0.07)]"
      : isDrawerCompactDefault
        ? "border border-white/10 bg-[linear-gradient(180deg,rgba(66,66,66,0.16)_0%,rgba(28,28,28,0.72)_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
        : "border border-white/16 bg-white/[0.04] shadow-[0_24px_44px_-28px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.06)]"
    : isCompleted && !isBorderOnlyCompleted
      ? "border border-emerald-400/28 shadow-[0_16px_28px_-24px_rgba(16,185,129,0.32),inset_0_1px_0_rgba(255,255,255,0.04)]"
      : "border border-transparent shadow-[0_12px_24px_-24px_rgba(0,0,0,0.7)]";

  return (
    <>
      <div className="relative">
        <motion.div
          ref={defaultCardRef}
          layout={!prefersReducedMotion}
          transition={
            prefersReducedMotion
              ? { duration: 0.12 }
              : isDrawerCompactDefault
                ? { layout: projectDropdownTransition }
                : shellSpringTransition
          }
          className={`${defaultContainerClass} ${shellStateClass}`}
        >
        <div
          className={`relative flex flex-col ${
            isOpenWorkspacePresentation ? "" : "h-full"
          } ${
            isDrawerCompactDefault
              ? "gap-1"
              : isOpenWorkspacePresentation
                ? "gap-2.5 sm:gap-3"
                : "gap-1.5 sm:gap-2"
          }`}
        >
          <div
            className={`flex justify-between ${
              isDrawerCompactDefault
                ? "items-center gap-1.5"
                : "items-start gap-2"
            }`}
          >
            <motion.button
              onClick={handleShellClick}
              aria-expanded={onCardClick ? undefined : open}
              aria-controls={onCardClick ? undefined : `goal-${goal.id}`}
              onPointerDown={handleShellPointerDown}
              onPointerUp={handleShellPointerUp}
              onPointerCancel={handleShellPointerCancel}
              onPointerLeave={handleShellPointerCancel}
              onContextMenu={handleShellContextMenu}
              className={`relative flex flex-1 flex-col text-left overflow-hidden ${
                  isDrawerCompactDefault
                    ? "gap-0.5"
                    : isOpenWorkspacePresentation
                      ? "gap-1.5"
                      : "gap-1 sm:gap-1.5"
              } ${defaultLongPressEditClass}`}
              {...shellMotionProps}
            >
              <div
                className={`relative z-10 flex ${
                  isDrawerCompactDefault
                    ? "w-full items-center gap-2"
                    : isOpenWorkspacePresentation
                      ? "items-center gap-2.5"
                      : "items-start gap-2"
                }`}
              >
                <div
                  className={`flex items-center justify-center border border-white/10 font-semibold ${
                    isDrawerCompactDefault
                      ? "h-7 w-7 shrink-0 rounded-lg text-[10px] sm:h-8 sm:w-8 sm:text-[11px]"
                      : isOpenWorkspacePresentation
                        ? "h-10 w-10 shrink-0 rounded-xl text-xl sm:h-12 sm:w-12 sm:text-2xl"
                      : "h-9 w-9 rounded-xl text-lg sm:h-10 sm:w-10 sm:rounded-2xl sm:text-xl"
                  } ${completedIconClass}`}
                >
                  {goal.emoji ?? goal.monumentEmoji ?? goal.title.slice(0, 2)}
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className={`flex flex-wrap items-center gap-1 text-[9px] uppercase tracking-[0.14em] ${
                      isDrawerCompactDefault
                        ? "hidden"
                        : "sm:gap-1.5 sm:text-[10px] sm:tracking-[0.18em]"
                    }`}
                  >
                    {hideEnergyPill ? null : (
                      <span className="flex items-center gap-1 rounded-full border border-white/10 px-1.5 py-0.5 text-white/80">
                        <FlameEmber
                          level={goal.energy.toUpperCase() as FlameLevel}
                          size="xs"
                        />
                        <span className="text-[9px] uppercase tracking-[0.14em] sm:text-[10px] sm:tracking-[0.2em]">
                          {goal.energy}
                        </span>
                      </span>
                    )}
                    {showWeight ? (
                      <span className="rounded-full border border-white/20 px-1.5 py-0.5 text-[9px] text-white/70 sm:text-[10px]">
                        wt {goal.weight ?? 0}
                      </span>
                    ) : null}
                  </div>
                  <h3
                    id={`goal-${goal.id}-label`}
                    className={
                      isDrawerCompactDefault
                        ? "truncate text-[12px] font-medium leading-tight text-white/84 sm:text-[13px]"
                        : isOpenWorkspacePresentation
                          ? "mt-0 text-[25px] font-semibold leading-tight sm:text-[30px]"
                        : "mt-0.5 text-[17px] font-semibold leading-tight sm:mt-1 sm:text-lg"
                    }
                    title={goal.title}
                  >
                    {showEmojiPrefix && (goal.emoji ?? goal.monumentEmoji) ? (
                      <span className="mr-2 inline" aria-hidden>
                        {goal.emoji ?? goal.monumentEmoji}
                      </span>
                    ) : null}
                    {goal.title}
                  </h3>
                  {goal.why &&
                    !isDrawerCompactDefault &&
                    !isOpenWorkspacePresentation && (
                    <p className="mt-0.5 line-clamp-1 text-[13px] leading-4 text-white/65 sm:line-clamp-2 sm:text-sm sm:leading-5">
                      {goal.why}
                    </p>
                  )}
                </div>
                <ChevronDown
                  className={`shrink-0 text-white/60 ${
                    isDrawerCompactDefault
                      ? "h-4 w-4"
                      : "mt-0.5 h-4 w-4 sm:mt-1 sm:h-5 sm:w-5"
                  } ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </div>
              {!isDrawerCompactDefault ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[9px] text-white/60 sm:gap-2 sm:text-[10px]">
                  {!open && (
                    <div className="flex items-center gap-1.5 rounded-full border border-white/10 px-1.5 py-0.5 text-[9px] sm:gap-2 sm:px-2 sm:text-[10px]">
                      <span
                        className={`h-1 w-1 rounded-full sm:h-1.5 sm:w-1.5 ${energy.dot}`}
                        aria-hidden="true"
                      />
                      <span>{goal.projects.length} projects</span>
                    </div>
                  )}
                  {goal.dueDate && (
                    <span className="rounded-full border border-white/10 px-1.5 py-0.5 text-[9px] sm:px-2 sm:text-[10px]">
                      Due {new Date(goal.dueDate).toLocaleDateString()}
                    </span>
                  )}
                  {etaDisplay && (
                    <span className="relative flex items-center gap-1.5 rounded-full border border-fuchsia-400/40 bg-gradient-to-r from-fuchsia-500/15 via-rose-500/10 to-amber-500/15 px-1.5 py-0.5 text-white shadow-[0_6px_18px_rgba(236,72,153,0.35)] sm:gap-2 sm:px-2">
                      <span className="flex items-center gap-1 rounded-full bg-white/10 px-1 py-0.5 text-[7px] font-semibold uppercase tracking-[0.22em] text-white/70 sm:px-1.25 sm:text-[8px] sm:tracking-[0.3em]">
                        <Sparkles
                          className="h-3 w-3 text-amber-100"
                          aria-hidden="true"
                        />
                        ETA
                      </span>
                      <span className="text-[13px] font-semibold tracking-tight text-white sm:text-sm">
                        {etaDisplay}
                      </span>
                    </span>
                  )}
                  {createdAt && showCreatedAt && (
                    <span className="rounded-full border border-white/10 px-1.5 py-0.5 text-[9px] text-white/60 sm:px-2 sm:text-[10px]">
                      Created {createdAt}
                    </span>
                  )}
                </div>
              ) : null}
              {!open && !isDrawerCompactDefault && (
                <div className="flex flex-col gap-0.5 sm:gap-1">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-white/50 sm:text-[11px] sm:tracking-[0.25em]">
                    <span>Progress</span>
                    <span>{goal.progress}%</span>
                  </div>
                  <div
                    className="h-[10px] overflow-hidden rounded-[999px] border border-[#0f1115] bg-[#1b1e24] sm:h-[12px]"
                    style={{
                      boxShadow:
                        "inset 0 2px 3px rgba(0,0,0,0.6), 0 1px 2px rgba(255,255,255,0.08)",
                    }}
                  >
                    <div
                      className="progress-fill h-full rounded-[999px]"
                      style={progressBarStyle}
                    />
                  </div>
                </div>
              )}
              {onBoost && (
                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onBoost();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-gradient-to-r from-red-600 to-rose-500 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-white shadow-[0_8px_20px_-10px_rgba(239,68,68,0.6)] sm:px-2 sm:text-[10px] sm:tracking-[0.25em]"
                  >
                    Boost +250
                  </button>
                </div>
              )}
            </motion.button>

            <div className="flex items-center gap-1">
              <div className="relative">
                <button
                  type="button"
                  aria-label="Goal actions"
                  className={
                    isDrawerCompactDefault
                      ? "rounded-full border border-white/10 bg-white/10 p-1 text-white/70 hover:bg-white/20"
                      : "rounded-full p-1.5 text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white/85"
                  }
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    console.log("🎯 Three dots clicked, onEdit:", !!onEdit);
                    // Simple custom dropdown toggle
                    const dropdown = document.getElementById(
                      `dropdown-${goal.id}`
                    );
                    if (dropdown) {
                      dropdown.classList.toggle("hidden");
                      console.log("🎯 Toggled dropdown visibility");
                    } else {
                      console.log("🎯 Dropdown element not found");
                    }
                  }}
                >
                  <MoreVertical
                    className={
                      isDrawerCompactDefault
                        ? "h-3.5 w-3.5"
                        : "h-3.5 w-3.5 sm:h-4 sm:w-4"
                    }
                  />
                </button>
                <div
                  id={`dropdown-${goal.id}`}
                  className="absolute right-0 top-full mt-1 hidden z-50 w-48 rounded-md border border-white/10 bg-black shadow-lg"
                >
                  <div className="py-1">
                    {canToggleGoalStatus ? (
                      <button
                        className="flex w-full items-center px-4 py-2 text-left text-sm text-white hover:bg-white/10"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          console.log("🎯 Toggle active button clicked");
                          document
                            .getElementById(`dropdown-${goal.id}`)
                            ?.classList.add("hidden");
                          onToggleActive?.();
                        }}
                      >
                        <GoalStatusActionIcon
                          aria-hidden="true"
                          className="mr-2 h-3.5 w-3.5 text-white/65"
                        />
                        {goalStatusActionLabel}
                      </button>
                    ) : null}
                    <button
                      className="flex w-full items-center px-4 py-2 text-left text-sm text-white hover:bg-white/10"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        console.log("🎯 Edit button clicked");
                        document
                          .getElementById(`dropdown-${goal.id}`)
                          ?.classList.add("hidden");
                        toggle();
                        window.requestAnimationFrame(() => {
                          onEdit?.();
                        });
                      }}
                    >
                      <PencilLine
                        aria-hidden="true"
                        className="mr-2 h-3.5 w-3.5 text-white/65"
                      />
                      Edit
                    </button>
                    <button
                      className="block w-full px-4 py-2 text-left text-sm text-rose-400 hover:bg-white/10"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        console.log("🎯 Delete button clicked");
                        document
                          .getElementById(`dropdown-${goal.id}`)
                          ?.classList.add("hidden");
                        onDelete?.();
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
              {open && canAddProjectFromHeader && isDrawerCompactDefault ? (
                <button
                  type="button"
                  aria-label="Add project"
                  disabled={addingProject}
                  className={
                    isDrawerCompactDefault
                      ? "rounded-full border border-white/10 bg-white/10 p-1 text-white/70 hover:bg-white/20 disabled:pointer-events-none disabled:opacity-35"
                      : "rounded-full p-1.5 text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white/85 disabled:pointer-events-none disabled:opacity-35"
                  }
                  onPointerDown={(event) => {
                    event.stopPropagation();
                  }}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void handleAddProject(
                      event.currentTarget.getBoundingClientRect()
                    );
                  }}
                >
                  <Plus
                    className={
                      isDrawerCompactDefault
                        ? "h-3.5 w-3.5"
                        : "h-3.5 w-3.5 sm:h-4 sm:w-4"
                    }
                  />
                </button>
              ) : null}
            </div>
          </div>

          <AnimatePresence initial={false} mode="sync">
            {open ? (
              <motion.div
                className={
                  isDrawerCompactDefault
                    ? "mt-0.5 origin-top overflow-hidden rounded-lg border border-white/8 bg-black/10 p-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]"
                    : "origin-top overflow-hidden rounded-2xl border border-white/10 bg-[#07080A]/92 shadow-[0_20px_36px_-24px_rgba(0,0,0,0.86),inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-sm"
                }
                layout={
                  !isDrawerCompactDefault && !prefersReducedMotion
                    ? "size"
                    : undefined
                }
                {...(isDrawerCompactDefault
                  ? drawerCompactMeasuredDetailMotionProps
                  : detailMotionProps)}
              >
                <motion.div
                  ref={
                    isDrawerCompactDefault
                      ? drawerCompactDropdownContentRef
                      : undefined
                  }
                  variants={
                    isDrawerCompactDefault || prefersReducedMotion
                      ? undefined
                      : detailContentVariant
                  }
                  initial={
                    isDrawerCompactDefault || prefersReducedMotion
                      ? undefined
                      : "hidden"
                  }
                  animate={
                    isDrawerCompactDefault || prefersReducedMotion
                      ? undefined
                      : "visible"
                  }
                  exit={
                    isDrawerCompactDefault || prefersReducedMotion
                      ? undefined
                      : "exit"
                  }
                  {...(isDrawerCompactDefault
                    ? drawerCompactMeasuredContentMotionProps
                    : {})}
                >
                  <GoalWorkspace
                    goal={goal}
                    loading={loading}
                    alwaysShowNotes
                    onProjectLongPress={handleProjectLongPress}
                    onProjectUpdated={onProjectUpdated}
                    projectDropdownMode={projectDropdownMode}
                    onAddProject={handleAddProject}
                    addingProject={addingProject}
                    onTaskEditOpen={onTaskEditOpen}
                    onTaskToggleCompletion={onTaskToggleCompletion}
                  />
                </motion.div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        </motion.div>
      </div>

      {!onProjectEditOpen ? (
        <ProjectQuickEditDialog
          project={editingProject}
          goalId={goal.id}
          origin={editingProjectOrigin}
          onClose={closeProjectEditor}
          onUpdated={(projectId, updates) => {
            onProjectUpdated?.(projectId, updates);
          }}
          onDeleted={(projectId) => onProjectDeleted?.(projectId)}
        />
      ) : null}
    </>
  );
}

type CompactProjectsOverlayProps = {
  goal: Goal;
  loading: boolean;
  onClose: () => void;
  onProjectLongPress: (
    project: Project,
    origin: ProjectCardMorphOrigin | null
  ) => void;
  onProjectUpdated?: (projectId: string, updates: Partial<Project>) => void;
  projectDropdownMode?: "default" | "tasks-only";
  onAddProject: (originRect?: DOMRect) => void;
  addingProject: boolean;
  onEdit?: () => void;
  onToggleActive?: () => void;
  onTaskEditOpen?: (
    task: Task,
    project: Project,
    origin: ProjectCardMorphOrigin | null
  ) => void;
  onTaskToggleCompletion?: (
    goalId: string,
    projectId: string,
    taskId: string,
    currentCompletedAt: string | null
  ) => void;
};

function CompactProjectsOverlay({
  goal,
  loading,
  onClose,
  onProjectLongPress,
  onProjectUpdated,
  projectDropdownMode = "default",
  onAddProject,
  addingProject,
  onEdit,
  onToggleActive,
  onTaskEditOpen,
  onTaskToggleCompletion,
}: CompactProjectsOverlayProps) {
  const [mounted, setMounted] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const normalizedStatus = normalizeGoalStatus(goal.status, goal.active);
  const showUnifiedGoalWorkspace = projectDropdownMode !== "tasks-only";
  const canToggleGoalStatus =
    Boolean(onToggleActive) && normalizedStatus !== "COMPLETED";
  const goalStatusActionLabel =
    normalizedStatus === "PAUSED" ? "Resume" : "Pause";
  const GoalStatusActionIcon = normalizedStatus === "PAUSED" ? Play : Pause;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const { body } = document;
    if (!body) return;
    const original = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = original;
    };
  }, []);

  if (typeof document === "undefined" || !mounted) return null;

  const regionId = `goal-${goal.id}`;
  const headingId = `${regionId}-overlay-title`;
  const isMobile =
    typeof window !== "undefined" ? window.innerWidth < 640 : true;
  const computedMaxWidth =
    typeof window !== "undefined"
      ? Math.min(window.innerWidth - (isMobile ? 32 : 48), isMobile ? 384 : 576)
      : isMobile
        ? 384
        : 576;
  const goalBadge =
    typeof goal.emoji === "string" && goal.emoji.trim().length
      ? goal.emoji.trim()
      : typeof goal.monumentEmoji === "string" &&
          goal.monumentEmoji.trim().length
        ? goal.monumentEmoji.trim()
        : goal.title.slice(0, 2).toUpperCase();

  const header = (
    <div className="flex items-center justify-between gap-2 px-5 py-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base font-semibold text-white sm:h-9 sm:w-9 sm:text-lg">
          {goalBadge}
        </div>
        <h4
          id={headingId}
          className="min-w-0 truncate text-xs font-semibold uppercase tracking-[0.28em] text-white/70"
        >
          {goal.title}
        </h4>
      </div>
      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Goal actions"
              className="rounded-full p-1.5 text-white/55 transition hover:bg-white/[0.06] hover:text-white/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="z-[80] min-w-36 rounded-xl border border-white/10 bg-[#090A0C] p-1.5 text-white shadow-[0_18px_44px_rgba(0,0,0,0.5)]"
          >
            {projectDropdownMode === "tasks-only" ? (
              <>
                <DropdownMenuItem
                  className="rounded-lg px-2.5 py-2 text-[12px] font-medium text-white/82 outline-none transition focus:bg-white/[0.07] focus:text-white data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white"
                  onSelect={() => {
                    const firstProject = goal.projects[0];
                    if (firstProject) {
                      onProjectLongPress(firstProject, null);
                    }
                  }}
                >
                  Edit Project
                </DropdownMenuItem>
                {canToggleGoalStatus ? (
                  <DropdownMenuItem
                    className="rounded-lg px-2.5 py-2 text-[12px] font-medium text-white/82 outline-none transition focus:bg-white/[0.07] focus:text-white data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white"
                    onSelect={() => {
                      onToggleActive?.();
                    }}
                  >
                    <GoalStatusActionIcon
                      aria-hidden="true"
                      className="mr-2 h-3.5 w-3.5 text-white/65"
                    />
                    {goalStatusActionLabel}
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : (
              <>
                {canToggleGoalStatus ? (
                  <DropdownMenuItem
                    className="rounded-lg px-2.5 py-2 text-[12px] font-medium text-white/82 outline-none transition focus:bg-white/[0.07] focus:text-white data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white"
                    onSelect={() => {
                      onToggleActive?.();
                    }}
                  >
                    <GoalStatusActionIcon
                      aria-hidden="true"
                      className="mr-2 h-3.5 w-3.5 text-white/65"
                    />
                    {goalStatusActionLabel}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  className="rounded-lg px-2.5 py-2 text-[12px] font-medium text-white/82 outline-none transition focus:bg-white/[0.07] focus:text-white data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white"
                  onSelect={() => {
                    onEdit?.();
                  }}
                >
                  <PencilLine
                    aria-hidden="true"
                    className="mr-2 h-3.5 w-3.5 text-white/65"
                  />
                  Edit
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  const listContent = (
    <div className="overflow-visible px-3 pb-4 sm:px-5">
      <GoalWorkspace
        goal={goal}
        loading={loading}
        alwaysShowNotes={showUnifiedGoalWorkspace}
        onProjectLongPress={onProjectLongPress}
        onProjectUpdated={onProjectUpdated}
        projectDropdownMode={projectDropdownMode}
        onAddProject={onAddProject}
        addingProject={addingProject}
        onTaskEditOpen={onTaskEditOpen}
        onTaskToggleCompletion={onTaskToggleCompletion}
      />
    </div>
  );

  const basePanelClass =
    "relative isolate overflow-visible rounded-[24px] border border-white/[0.075] bg-[linear-gradient(180deg,#17191D_0%,#0D0E11_44%,#07080A_100%)] text-white/90 shadow-[0_24px_54px_-28px_rgba(0,0,0,0.9),0_12px_28px_-24px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.065)] sm:rounded-[22px]";

  return createPortal(
    <>
      <motion.button
        type="button"
        className={`fixed inset-0 z-[60] ${
          isMobile ? "bg-black/60" : "bg-black/45"
        }`}
        aria-label="Close projects overlay"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.14 }}
      />

      <div
        className={`fixed inset-0 z-[70] flex items-center justify-center ${
          isMobile ? "px-4 py-10" : "px-6 py-12"
        }`}
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          onClick={(event) => event.stopPropagation()}
          className={`w-full ${isMobile ? "max-w-sm" : "max-w-xl"} ${basePanelClass}`}
          style={
            computedMaxWidth
              ? { maxWidth: computedMaxWidth }
              : undefined
          }
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{
            duration: prefersReducedMotion ? 0.1 : 0.14,
            ease: "easeOut",
          }}
        >
          <motion.div initial={false}>
            {header}
            {listContent}
          </motion.div>
        </motion.div>
      </div>
    </>,
    document.body
  );
}

export const GoalCard = memo(GoalCardImpl, (prev, next) => {
  const a = prev.goal;
  const b = next.goal;
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.progress === b.progress &&
    a.active === b.active &&
    a.status === b.status &&
    (a.weight ?? 0) === (b.weight ?? 0) &&
    areMemoizedProjectsEqual(a.projects, b.projects) &&
    prev.showWeight === next.showWeight &&
    prev.showCreatedAt === next.showCreatedAt &&
    prev.showEmojiPrefix === next.showEmojiPrefix &&
    prev.hideEnergyPill === next.hideEnergyPill &&
    prev.variant === next.variant &&
    prev.areaLibraryTile === next.areaLibraryTile &&
    prev.areaLibraryLarge === next.areaLibraryLarge &&
    prev.selected === next.selected &&
    prev.open === next.open &&
    prev.onGoalLongPressEdit === next.onGoalLongPressEdit &&
    prev.completeWhenProjectsDone === next.completeWhenProjectsDone &&
    prev.completionTheme === next.completionTheme &&
    prev.onManualComplete === next.onManualComplete &&
    prev.onManualUndo === next.onManualUndo &&
    prev.sourceCampaignId === next.sourceCampaignId
  );
});

export default GoalCard;
