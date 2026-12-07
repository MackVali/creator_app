"use client";

import type React from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "framer-motion";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import type { Project, Task } from "../types";
import FlameEmber, { type FlameLevel } from "@/components/FlameEmber";
import { useFabCreation } from "@/components/ui/FabCreationContext";
import { useToastHelpers } from "@/components/ui/toast";
import { getSupabaseBrowser } from "@/lib/supabase";
import { recordProjectCompletion } from "@/lib/projects/projectCompletion";
import {
  CREATOR_MATRIX_XP_DEBUG_STORAGE_KEY,
  type CreatorXpBurstRect,
} from "@/lib/effects/creatorXpBurstBus";
import {
  hapticErrorPattern,
  hapticLongPress,
} from "@/lib/haptics/creatorHaptics";
import {
  campaignDrawerTaskLayoutId,
  campaignDrawerRowOverrideCompleted,
  campaignDrawerTaskRowKey,
  type CampaignDrawerRowLifecycleById,
} from "./campaignDrawerRowState";

export type ProjectCardMorphOrigin = {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: string;
  backgroundColor?: string;
  boxShadow?: string;
  emoji?: string | null;
};

interface ProjectRowProps {
  project: Project;
  projectOrder?: number;
  variant?: "default" | "compactNested";
  goalId?: string;
  onLongPress?: (project: Project, origin: ProjectCardMorphOrigin | null) => void;
  onUpdated?: (projectId: string, updates: Partial<Project>) => void;
  onTaskEditOpen?: (
    task: Task,
    project: Project,
    origin: ProjectCardMorphOrigin | null
  ) => void;
  onTaskToggleCompletion?: (
    goalId: string,
    projectId: string,
    taskId: string,
    currentCompletedAt: string | null,
    sourceRect?: DOMRect | null
  ) => boolean | void | Promise<boolean | void>;
  campaignDrawerXpSource?: boolean;
  completionOverride?: boolean;
  taskCompletionOverrides?: CampaignDrawerRowLifecycleById;
}

export const MAX_VISIBLE_PROJECT_TASKS = 12;
const LONG_PRESS_MS = 650;
const DOUBLE_TAP_MS = 325;
const SINGLE_TAP_DELAY_MS = 160;

function reportCampaignDrawerXpTiming(
  label: string,
  detail: Record<string, unknown>
) {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") {
    return;
  }
  if (window.localStorage.getItem(CREATOR_MATRIX_XP_DEBUG_STORAGE_KEY) !== "1") {
    return;
  }
  console.info(`Campaign drawer XP timing: ${label}`, detail);
}

const compactNestedTaskPanelMotion = {
  hidden: { opacity: 0, height: 0, y: -3 },
  visible: {
    opacity: 1,
    height: "auto",
    y: 0,
    transition: {
      duration: 0.48,
      ease: [0.16, 1, 0.3, 1],
    },
  },
  exit: {
    opacity: 0,
    height: 0,
    y: -2,
    transition: {
      duration: 0.38,
      ease: [0.4, 0, 0.2, 1],
    },
  },
} as const;

const campaignDrawerTaskLayoutTransition = {
  duration: 0.34,
  ease: [0.22, 1, 0.36, 1],
} as const;

type ProjectRowTaskInteractions = Pick<
  ProjectRowProps,
  "goalId" | "onTaskEditOpen" | "onTaskToggleCompletion"
>;

const ProjectRowTaskInteractionsContext =
  createContext<ProjectRowTaskInteractions>({});

export const ProjectRowTaskInteractionsProvider =
  ProjectRowTaskInteractionsContext.Provider;

export function useProjectRowTaskInteractions() {
  return useContext(ProjectRowTaskInteractionsContext);
}

export function getProjectTasksListClasses(isCompleted: boolean) {
  return {
    tertiaryTextClass: isCompleted ? "text-emerald-100/65" : "text-white/50",
    tasksPanelClass: isCompleted
      ? "border-emerald-100/24 bg-emerald-950/35 ring-emerald-200/20 text-emerald-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-12px_18px_rgba(2,44,34,0.22)]"
      : "border-white/10 bg-[#030407] ring-white/10 text-white/72 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_-12px_18px_rgba(0,0,0,0.18)]",
    completedTaskRowClass:
      "shimmer-border-complete focus-pomo-start-glint relative isolate z-0 overflow-hidden border-green-900/45 bg-[linear-gradient(155deg,rgba(34,197,94,0.94)_0%,rgba(22,163,74,0.97)_48%,rgba(21,128,61,0.98)_100%)] text-white ring-1 ring-green-900/45 shadow-[0_22px_38px_rgba(0,0,0,0.34),0_9px_18px_rgba(3,83,45,0.22),inset_0_1px_0_rgba(255,255,255,0.045),inset_0_-2px_8px_rgba(0,0,0,0.11),inset_0_0_0_1px_rgba(0,0,0,0.08)]",
    incompleteTaskRowClass:
      "border-white/8 bg-[linear-gradient(180deg,rgba(66,66,66,0.22)_0%,rgba(46,46,46,0.34)_24%,rgba(24,24,24,0.92)_100%)] text-white/78 shadow-[inset_2px_0_0_rgba(255,255,255,0.08),inset_0_1px_0_rgba(255,255,255,0.03)]",
    completedTaskMarkerClass:
      "isolate overflow-visible border-slate-200/18 bg-[linear-gradient(180deg,rgba(148,163,184,0.28)_0%,rgba(71,85,105,0.32)_42%,rgba(30,41,59,0.46)_100%)] text-slate-50/92 shadow-[0_8px_16px_rgba(2,6,23,0.22),inset_0_1px_0_rgba(255,255,255,0.16),inset_0_0_0_1px_rgba(255,255,255,0.04)] backdrop-blur-sm",
    incompleteTaskMarkerClass:
      "isolate overflow-visible border-slate-200/16 bg-[linear-gradient(180deg,rgba(148,163,184,0.24)_0%,rgba(71,85,105,0.28)_45%,rgba(30,41,59,0.42)_100%)] text-slate-100/88 shadow-[0_8px_16px_rgba(2,6,23,0.2),inset_0_1px_0_rgba(255,255,255,0.14),inset_0_0_0_1px_rgba(255,255,255,0.035)] backdrop-blur-sm",
  };
}

const focusPomoCompleteSurfaceClass =
  "shimmer-border-complete focus-pomo-start-glint relative isolate z-0 overflow-hidden border-green-900/45 bg-[linear-gradient(155deg,rgba(34,197,94,0.94)_0%,rgba(22,163,74,0.97)_48%,rgba(21,128,61,0.98)_100%)] text-white ring-1 ring-green-900/45 shadow-[0_22px_38px_rgba(0,0,0,0.34),0_9px_18px_rgba(3,83,45,0.22),inset_0_1px_0_rgba(255,255,255,0.045),inset_0_-2px_8px_rgba(0,0,0,0.11),inset_0_0_0_1px_rgba(0,0,0,0.08)]";

const energyCodeToFlameLevel = (value?: string | null): FlameLevel => {
  switch (value?.toUpperCase()) {
    case "LOW":
      return "LOW";
    case "MEDIUM":
      return "MEDIUM";
    case "HIGH":
      return "HIGH";
    case "ULTRA":
      return "ULTRA";
    case "EXTREME":
      return "EXTREME";
    default:
      return "NO";
  }
};

const projectStageToStatus = (stage: string): Project["status"] => {
  switch (stage) {
    case "RESEARCH":
      return "Todo";
    case "RELEASE":
      return "Done";
    default:
      return "In-Progress";
  }
};

function getIncompleteProjectProgress(project: Project) {
  if (project.tasks.length === 0) return 0;

  const completedCount = project.tasks.filter((task) =>
    Boolean(task.completedAt)
  ).length;
  const progress = Math.round((completedCount / project.tasks.length) * 100);

  return Math.min(progress, 99);
}

function buildProjectOrigin(
  element: HTMLElement | null,
  project: Project
): ProjectCardMorphOrigin | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const computed = window.getComputedStyle(element);
  const radius =
    computed.borderRadius && computed.borderRadius.trim().length > 0
      ? computed.borderRadius
      : [
          computed.borderTopLeftRadius,
          computed.borderTopRightRadius,
          computed.borderBottomRightRadius,
          computed.borderBottomLeftRadius,
        ]
          .filter(Boolean)
          .join(" ") || "0px";
  const backgroundColor =
    computed.backgroundColor &&
    computed.backgroundColor !== "rgba(0, 0, 0, 0)" &&
    computed.backgroundColor.toLowerCase() !== "transparent"
      ? computed.backgroundColor
      : undefined;
  const boxShadow =
    computed.boxShadow && computed.boxShadow !== "none"
      ? computed.boxShadow
      : undefined;

  return {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    borderRadius: radius,
    backgroundColor,
    boxShadow,
    emoji: project.emoji,
  };
}

export function ProjectRow({
  project,
  projectOrder,
  variant = "default",
  goalId: goalIdProp,
  onLongPress,
  onUpdated,
  onTaskEditOpen: onTaskEditOpenProp,
  onTaskToggleCompletion: onTaskToggleCompletionProp,
  campaignDrawerXpSource = false,
  completionOverride,
  taskCompletionOverrides,
}: ProjectRowProps) {
  const taskInteractionContext = useContext(ProjectRowTaskInteractionsContext);
  const goalId = goalIdProp ?? taskInteractionContext.goalId;
  const onTaskEditOpen =
    onTaskEditOpenProp ?? taskInteractionContext.onTaskEditOpen;
  const onTaskToggleCompletion =
    onTaskToggleCompletionProp ??
    taskInteractionContext.onTaskToggleCompletion;
  const toast = useToastHelpers();
  const fabCreation = useFabCreation();
  const prefersReducedMotion = useReducedMotion();
  const isCompactNested = variant === "compactNested";
  const hasTasks = project.tasks.length > 0;
  const canExpandTasks = hasTasks || isCompactNested;
  const [open, setOpen] = useState(() => (isCompactNested ? false : hasTasks));
  const toggle = useCallback(() => {
    if (!canExpandTasks) return;
    setOpen((o) => !o);
  }, [canExpandTasks]);
  const [isBouncing, setIsBouncing] = useState(false);
  const [completionRejected, setCompletionRejected] = useState(false);
  const [completionPending, setCompletionPending] = useState(false);
  const [localStatus, setLocalStatus] = useState<Project["status"]>(project.status);
  const [localStage, setLocalStage] = useState(project.stage ?? "BUILD");
  const [lastActiveStage, setLastActiveStage] = useState(
    project.stage && project.stage !== "RELEASE" ? project.stage : "BUILD"
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const originElementRef = useRef<HTMLButtonElement | null>(null);
  const cardElementRef = useRef<HTMLDivElement | null>(null);
  const skipClickRef = useRef(false);
  const singleTapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taskSingleTapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastTapTimeRef = useRef(0);
  const tapSequenceRef = useRef(0);
  const completionTapStartedAtRef = useRef<number | null>(null);
  const lastTaskTapRef = useRef<{ taskId: string; time: number } | null>(null);
  const projectCheckboxPendingRef = useRef(false);
  const lastActiveProgressRef = useRef(project.progress);
  const completionRejectedTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);

  useEffect(() => {
    setLocalStatus(project.status);
  }, [project.status]);

  useEffect(() => {
    if (project.stage) {
      setLocalStage(project.stage);
      if (project.stage !== "RELEASE") {
        setLastActiveStage(project.stage);
      }
    }
  }, [project.stage]);

  useEffect(() => {
    if (project.status !== "Done" && project.stage !== "RELEASE") {
      lastActiveProgressRef.current = project.progress;
    }
  }, [project.progress, project.stage, project.status]);

  useEffect(
    () => () => {
      if (singleTapTimeoutRef.current) {
        clearTimeout(singleTapTimeoutRef.current);
      }
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      if (taskSingleTapTimeoutRef.current) {
        clearTimeout(taskSingleTapTimeoutRef.current);
      }
      if (completionRejectedTimerRef.current) {
        clearTimeout(completionRejectedTimerRef.current);
      }
    },
    []
  );

  const [visibleTasks, hiddenCount] = useMemo(() => {
    const slice = project.tasks.slice(0, MAX_VISIBLE_PROJECT_TASKS);
    return [slice, project.tasks.length - slice.length] as const;
  }, [project.tasks]);
  const completedTaskCount = useMemo(
    () =>
      project.tasks.reduce((count, task) => {
        const overrideCompleted = campaignDrawerRowOverrideCompleted(
          taskCompletionOverrides?.[campaignDrawerTaskRowKey(task.id)]
        );
        const taskCompleted = overrideCompleted ?? isTaskComplete(task);
        return count + (taskCompleted ? 1 : 0);
      }, 0),
    [project.tasks, taskCompletionOverrides]
  );

  const triggerBounce = useCallback(() => {
    setIsBouncing(true);
    const timeout = setTimeout(() => setIsBouncing(false), 450);
    return () => clearTimeout(timeout);
  }, []);

  const cancelPendingPress = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cancelSingleTap = useCallback(() => {
    if (singleTapTimeoutRef.current) {
      clearTimeout(singleTapTimeoutRef.current);
      singleTapTimeoutRef.current = null;
    }
  }, []);

  const cancelTaskSingleTap = useCallback(() => {
    if (taskSingleTapTimeoutRef.current) {
      clearTimeout(taskSingleTapTimeoutRef.current);
      taskSingleTapTimeoutRef.current = null;
    }
  }, []);

  const rejectProjectCompletion = useCallback(() => {
    setCompletionRejected(true);
    if (completionRejectedTimerRef.current) {
      clearTimeout(completionRejectedTimerRef.current);
    }
    completionRejectedTimerRef.current = setTimeout(() => {
      completionRejectedTimerRef.current = null;
      setCompletionRejected(false);
    }, 460);
    void hapticErrorPattern();
    toast.error("Complete all tasks first");
  }, [toast]);

  const buildTaskOrigin = useCallback(
    (element: HTMLElement | null): ProjectCardMorphOrigin | null => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const computed = window.getComputedStyle(element);
      const radius =
        computed.borderRadius && computed.borderRadius.trim().length > 0
          ? computed.borderRadius
          : [
              computed.borderTopLeftRadius,
              computed.borderTopRightRadius,
              computed.borderBottomRightRadius,
              computed.borderBottomLeftRadius,
            ]
              .filter(Boolean)
              .join(" ") || "0px";
      const backgroundColor =
        computed.backgroundColor &&
        computed.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        computed.backgroundColor.toLowerCase() !== "transparent"
          ? computed.backgroundColor
          : undefined;
      const boxShadow =
        computed.boxShadow && computed.boxShadow !== "none"
          ? computed.boxShadow
          : undefined;

      return {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        borderRadius: radius,
        backgroundColor,
        boxShadow,
        emoji: project.emoji,
      };
    },
    [project.emoji]
  );

  const openTaskEditor = useCallback(
    (task: Task, element: HTMLElement | null) => {
      onTaskEditOpen?.(task, project, buildTaskOrigin(element));
    },
    [buildTaskOrigin, onTaskEditOpen, project]
  );

  const handleTaskPointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      cancelPendingPress();
      cancelSingleTap();
      cancelTaskSingleTap();
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
    },
    [cancelPendingPress, cancelSingleTap, cancelTaskSingleTap]
  );

  const handleTaskPointerUp = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, task: Task) => {
      event.stopPropagation();
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }

      const now = Date.now();
      const lastTaskTap = lastTaskTapRef.current;
      if (
        lastTaskTap?.taskId === task.id &&
        now - lastTaskTap.time <= DOUBLE_TAP_MS
      ) {
        lastTaskTapRef.current = null;
        cancelTaskSingleTap();
        event.preventDefault();
        if (goalId && onTaskToggleCompletion) {
          onTaskToggleCompletion(
            goalId,
            project.id,
            task.id,
            task.completedAt ?? null,
            campaignDrawerXpSource
              ? event.currentTarget.getBoundingClientRect()
              : null
          );
        }
        return;
      }

      lastTaskTapRef.current = { taskId: task.id, time: now };
      cancelTaskSingleTap();
      const element = event.currentTarget;
      taskSingleTapTimeoutRef.current = setTimeout(() => {
        if (lastTaskTapRef.current?.taskId !== task.id) {
          taskSingleTapTimeoutRef.current = null;
          return;
        }
        lastTaskTapRef.current = null;
        openTaskEditor(task, element);
        taskSingleTapTimeoutRef.current = null;
      }, DOUBLE_TAP_MS);
    },
    [
      cancelTaskSingleTap,
      campaignDrawerXpSource,
      goalId,
      onTaskToggleCompletion,
      openTaskEditor,
      project.id,
    ]
  );

  const handleTaskPointerCancel = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
    },
    []
  );

  const handleTaskClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>, task: Task) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.detail === 0) {
        cancelTaskSingleTap();
        lastTaskTapRef.current = null;
        openTaskEditor(task, event.currentTarget);
      }
    },
    [cancelTaskSingleTap, openTaskEditor]
  );

  const openProjectEditor = useCallback(() => {
    if (!onLongPress) {
      toggle();
      return;
    }

    const origin = buildProjectOrigin(originElementRef.current, project);
    onLongPress(project, origin);
    originElementRef.current = null;
  }, [onLongPress, project, toggle]);

  const toggleCompletion = useCallback(async (xpSourceRect?: CreatorXpBurstRect | null) => {
    if (completionPending) return;
    const supabase = getSupabaseBrowser();
    if (!supabase) {
      console.warn("Supabase client not available for project completion");
      return;
    }

    const projectWithCompletion = project as Project & {
      completedAt?: string | null;
      completed_at?: string | null;
    };
    const isProjectAlreadyCompleted =
      completionOverride ??
      (localStatus === "Done" ||
        localStage === "RELEASE" ||
        Number(project.progress ?? 0) >= 100 ||
        Boolean(projectWithCompletion.completedAt) ||
        Boolean(projectWithCompletion.completed_at));
    const shouldComplete = !isProjectAlreadyCompleted;
    const tapStartedAt = completionTapStartedAtRef.current ?? performance.now();
    reportCampaignDrawerXpTiming("project tap", {
      projectId: project.id,
      action: shouldComplete ? "complete" : "undo",
      tapTime: tapStartedAt,
    });
    reportCampaignDrawerXpTiming("project source rect captured", {
      projectId: project.id,
      capturedAt: performance.now(),
      elapsedMs: performance.now() - tapStartedAt,
      hasRect: Boolean(xpSourceRect),
    });
    if (
      shouldComplete &&
      project.tasks.length > 0 &&
      project.tasks.some((task) => !isTaskComplete(task))
    ) {
      rejectProjectCompletion();
      return;
    }

    const fallbackStage = localStage && localStage !== "RELEASE" ? localStage : lastActiveStage;
    const nextStage = shouldComplete ? "RELEASE" : fallbackStage || "BUILD";
    const completedAt = shouldComplete ? new Date().toISOString() : null;
    const nextProgress = shouldComplete
      ? 100
      : Math.min(lastActiveProgressRef.current, getIncompleteProjectProgress(project));
    const previousStatus = localStatus;
    const previousStage = localStage;
    const previousCompletedAt =
      projectWithCompletion.completedAt ??
      projectWithCompletion.completed_at ??
      null;

    const nextStatus = projectStageToStatus(nextStage);
    const completionUpdates: Partial<Project> & {
      completedAt?: string | null;
      completed_at?: string | null;
    } = {
      status: nextStatus,
      stage: nextStage,
      progress: nextProgress,
      completedAt,
      completed_at: completedAt,
    };

    const rollbackUpdates: Partial<Project> & {
      completedAt?: string | null;
      completed_at?: string | null;
    } = {
      status: previousStatus,
      stage: previousStage,
      progress: project.progress,
      completedAt: previousCompletedAt,
      completed_at: previousCompletedAt,
    };

    setCompletionPending(true);
    setLocalStatus(nextStatus);
    setLocalStage(nextStage);

    // Completion should feel instant. The Goal receives the optimistic
    // completed Project immediately instead of waiting for scheduler/XP work.
    if (shouldComplete) {
      onUpdated?.(project.id, completionUpdates);
    }
    // Completion is persisted through completed_at.
    //
    // Do not write stage=RELEASE here. Changing project.stage fires the
    // global-rank trigger, which browser-authenticated users cannot execute.
    // The Goal hydration mapper already treats completed_at as completed and
    // derives RELEASE/Done for display.
    const projectCompletionPayload = {
      completed_at: completedAt,
    };
    const { error } = await supabase
      .from("projects")
      .update(projectCompletionPayload as never)
      .eq("id", project.id);
    if (error) {
      console.error("Failed to toggle project completion", error);
      setLocalStatus(previousStatus);
      setLocalStage(previousStage);

      if (shouldComplete) {
        onUpdated?.(project.id, rollbackUpdates);
      }

      setCompletionPending(false);
      return;
    }
    reportCampaignDrawerXpTiming("project persistence complete", {
      projectId: project.id,
      completedAt: performance.now(),
      elapsedMs: performance.now() - tapStartedAt,
    });

    if (shouldComplete && localStage && localStage !== "RELEASE") {
      setLastActiveStage(localStage);
      lastActiveProgressRef.current = project.progress;
    } else if (!shouldComplete && nextStage && nextStage !== "RELEASE") {
      setLastActiveStage(nextStage);
    }
    if (!shouldComplete) {
      onUpdated?.(project.id, completionUpdates);
    }
    if (shouldComplete) {
      // completed_at is already safely persisted. Scheduler sync, XP,
      // duration lookup, skill lookup, etc. are secondary side effects and
      // must not block the completion UI.
      setCompletionPending(false);
      completionTapStartedAtRef.current = null;

      void recordProjectCompletion(
        {
          projectId: project.id,
          projectSkillIds: project.skillIds,
          taskSkillIds: (project.tasks ?? []).map((task) => task.skillId),
          xpSurge: {
            sourceTitle: project.name,
            sourceIcon: project.emoji ?? null,
          },
          xpSourceRect,
          xpSourceOrigin: xpSourceRect ? "card" : undefined,
        },
        "complete"
      )
        .then((result) => {
          reportCampaignDrawerXpTiming("project xp response", {
            projectId: project.id,
            responseAt: performance.now(),
            elapsedMs: performance.now() - tapStartedAt,
            inserted: result.inserted,
            didDispatchVisual: result.didDispatchVisual,
          });
        })
        .catch((error) => {
          // The Project itself is already completed successfully. Failure of
          // secondary XP/scheduler bookkeeping should not visually undo it.
          console.error(
            "Project completed, but completion side effects failed",
            error
          );
        });

      return;
    } else {
      const result = await recordProjectCompletion(
        {
          projectId: project.id,
          projectSkillIds: project.skillIds,
          taskSkillIds: (project.tasks ?? []).map((task) => task.skillId),
          xpSurge: {
            sourceTitle: project.name,
            sourceIcon: project.emoji ?? null,
          },
        },
        "undo"
      );
      reportCampaignDrawerXpTiming("project xp reverse response", {
        projectId: project.id,
        responseAt: performance.now(),
        elapsedMs: performance.now() - tapStartedAt,
        ok: result.ok,
      });
      if (!result.ok) {
        const rollbackCompletedAt = new Date().toISOString();
        const rollbackPersistencePayload = {
          stage: "RELEASE",
          completed_at: rollbackCompletedAt,
        };
        const { error: rollbackError } = await supabase
          .from("projects")
          .update(rollbackPersistencePayload as never)
          .eq("id", project.id);
        if (rollbackError) {
          console.error("Failed to rollback project undo", rollbackError);
        }
        setLocalStatus(previousStatus);
        setLocalStage(previousStage);
        const rollbackUpdates: Partial<Project> & {
          completedAt?: string | null;
          completed_at?: string | null;
        } = {
          status: previousStatus,
          stage: previousStage,
          completedAt:
            previousStage === "RELEASE"
              ? rollbackCompletedAt
              : null,
          completed_at:
            previousStage === "RELEASE"
              ? rollbackCompletedAt
              : null,
        };
        onUpdated?.(project.id, rollbackUpdates);
        setCompletionPending(false);
        return;
      }
    }
    setCompletionPending(false);
    completionTapStartedAtRef.current = null;
  }, [
    completionPending,
    completionOverride,
    lastActiveStage,
    localStage,
    localStatus,
    onUpdated,
    project,
    rejectProjectCompletion,
  ]);

  const projectWithCompletion = project as Project & {
    completedAt?: string | null;
    completed_at?: string | null;
  };
  const isCompleted =
    completionOverride ??
    (localStatus === "Done" ||
      localStage === "RELEASE" ||
      Number(project.progress ?? 0) >= 100 ||
      Boolean(projectWithCompletion.completedAt) ||
      Boolean(projectWithCompletion.completed_at));

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!onLongPress || completionPending) return;
      originElementRef.current = event.currentTarget;
      cancelSingleTap();
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      longPressTriggeredRef.current = false;
      skipClickRef.current = false;
      cancelPendingPress();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        longPressTriggeredRef.current = true;
        skipClickRef.current = true;
        void hapticLongPress();
        triggerBounce();
        openProjectEditor();
      }, LONG_PRESS_MS);
    },
    [
      cancelPendingPress,
      cancelSingleTap,
      completionPending,
      onLongPress,
      openProjectEditor,
      triggerBounce,
    ]
  );

  const handlePointerEnd = useCallback(
    (event?: React.PointerEvent<HTMLButtonElement>) => {
      if (longPressTriggeredRef.current) {
        event?.preventDefault();
      }
      originElementRef.current = null;
      cancelPendingPress();

      if (completionPending || longPressTriggeredRef.current) {
        return;
      }

      const now = Date.now();
      if (now - lastTapTimeRef.current <= DOUBLE_TAP_MS) {
        lastTapTimeRef.current = 0;
        tapSequenceRef.current += 1;
        cancelSingleTap();
        skipClickRef.current = true;
        event?.preventDefault();
        completionTapStartedAtRef.current = performance.now();
        const xpSourceRect = cardElementRef.current?.getBoundingClientRect() ?? null;
        void toggleCompletion(xpSourceRect);
        return;
      }

      lastTapTimeRef.current = now;
      tapSequenceRef.current += 1;
    },
    [cancelPendingPress, cancelSingleTap, completionPending, toggleCompletion]
  );

  const displayEmoji =
    typeof project.emoji === "string" && project.emoji.trim().length > 0
      ? project.emoji.trim()
      : "✦";
  const flameLevel = (
    project.energyCode ? project.energyCode : project.energy ?? "No"
  )
    .toString()
    .toUpperCase() as FlameLevel;

  const cardAnimationStyle = isBouncing
    ? ({ animation: "project-bounce 0.45s ease" } satisfies React.CSSProperties)
    : undefined;

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (skipClickRef.current) {
        event.preventDefault();
        longPressTriggeredRef.current = false;
        skipClickRef.current = false;
        return;
      }
      if (completionPending) {
        event.preventDefault();
        return;
      }
      originElementRef.current = event.currentTarget;
      cancelSingleTap();
      const tapSequence = tapSequenceRef.current;
      singleTapTimeoutRef.current = setTimeout(() => {
        if (tapSequenceRef.current !== tapSequence) {
          singleTapTimeoutRef.current = null;
          return;
        }
        openProjectEditor();
        singleTapTimeoutRef.current = null;
      }, SINGLE_TAP_DELAY_MS);
    },
    [cancelSingleTap, completionPending, openProjectEditor]
  );

  const handleChevronPointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      cancelPendingPress();
      cancelSingleTap();
    },
    [cancelPendingPress, cancelSingleTap]
  );

  const handleChevronClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      toggle();
    },
    [toggle]
  );

  const handleAddTaskClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      fabCreation?.requestTaskCreation(
        project.id,
        goalId ?? null,
        event.currentTarget.getBoundingClientRect()
      );
    },
    [fabCreation, goalId, project.id]
  );

  const projectStatusLabel = isCompleted ? "Done" : localStatus;
  const projectEnergyLabel =
    project.energyCode?.toString().trim() || project.energy;
  const primaryTextClass = isCompleted
    ? "text-emerald-50"
    : isCompactNested
      ? "text-white/84"
      : "text-white";
  const chevronColorClass = isCompactNested
    ? isCompleted
      ? "text-emerald-100/70"
      : "text-white/45"
    : isCompleted
      ? "text-emerald-100/70"
      : "text-white/60";
  const overlayGlowClass = isCompleted
    ? "bg-[radial-gradient(120%_70%_at_50%_0%,rgba(52,211,153,0.35),transparent_55%)]"
    : "bg-[radial-gradient(120%_70%_at_50%_0%,rgba(255,255,255,0.10),transparent_60%)]";
  const cardSurfaceClass = isCompleted
    ? focusPomoCompleteSurfaceClass
    : isCompactNested
      ? "border-white/8 bg-[linear-gradient(180deg,rgba(66,66,66,0.18)_0%,rgba(28,28,28,0.74)_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-white/18 hover:bg-white/[0.04]"
      : "border-white/8 bg-[linear-gradient(180deg,rgba(66,66,66,0.22)_0%,rgba(46,46,46,0.4)_22%,rgba(28,28,28,0.92)_100%)] ring-1 ring-white/8 shadow-[inset_2px_0_0_rgba(255,255,255,0.08),inset_0_1px_0_rgba(255,255,255,0.03),inset_0_-10px_16px_rgba(0,0,0,0.14)]";
  const metaPillClass = isCompleted
    ? isCompactNested
      ? "border-emerald-50/20 bg-emerald-950/18 text-emerald-50/86 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
      : "border-emerald-50/24 bg-emerald-950/14 text-emerald-50/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
    : isCompactNested
      ? "border-white/8 bg-white/[0.03] text-white/42"
      : "border-white/8 bg-white/[0.03] text-white/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";
  const identityClass = isCompleted
    ? isCompactNested
      ? "rounded-lg border-emerald-50/24 bg-emerald-950/18 text-emerald-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
      : "rounded-md border-emerald-50/28 bg-emerald-950/18 text-emerald-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] sm:rounded-lg"
    : isCompactNested
      ? "rounded-md border-white/10 bg-white/[0.04] text-white/80 shadow-[inset_0_-1px_0_rgba(255,255,255,0.05)]"
      : "rounded-md border-white/12 bg-black/25 text-white/82 shadow-[inset_0_-1px_0_rgba(255,255,255,0.03)] sm:rounded-lg";
  const {
    tertiaryTextClass,
    tasksPanelClass,
    completedTaskRowClass,
    incompleteTaskRowClass,
    completedTaskMarkerClass,
    incompleteTaskMarkerClass,
  } = getProjectTasksListClasses(isCompleted);

  return (
    <>
      <div
        ref={cardElementRef}
        data-creator-xp-source={
          campaignDrawerXpSource ? "campaign-drawer-card" : undefined
        }
        data-creator-xp-kind={campaignDrawerXpSource ? "project" : undefined}
        className={`relative border transition-transform select-none ${
          isCompactNested
            ? "min-h-[34px] rounded-md px-1.5 py-1 sm:min-h-[36px] sm:px-2"
            : "rounded-lg px-1.5 py-1.5 sm:px-2.5 sm:py-2"
        } ${cardSurfaceClass} ${primaryTextClass} ${
          completionPending ? "opacity-70" : ""
        } ${
          completionRejected
            ? "goal-manual-complete-reject !border-red-400/80 shadow-[0_0_0_1px_rgba(248,113,113,0.65),0_12px_28px_-22px_rgba(248,113,113,0.65)]"
            : ""
        }`}
        style={cardAnimationStyle}
      >
        {!isCompactNested && (
          <div
            className={`pointer-events-none absolute inset-0 rounded-lg [mask-image:linear-gradient(to_bottom,black,transparent_75%)] ${overlayGlowClass}`}
          />
        )}
        <div
          className={`relative z-0 flex w-full items-center text-sm select-none ${
            isCompactNested ? "gap-1.5 sm:gap-2" : "gap-1 sm:gap-2"
          } ${primaryTextClass}`}
        >
          <button
            onClick={handleClick}
            type="button"
            className={`flex min-w-0 flex-1 text-left select-none ${
              isCompactNested
                ? "items-center gap-2"
                : "flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
            } ${primaryTextClass}`}
            aria-disabled={completionPending}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
          >
<div
              className={`flex min-w-0 items-center ${isCompactNested ? "gap-1.5" : "gap-2"} ${primaryTextClass} ${
                isCompactNested ? "flex-1" : ""
              }`}
            >
              <div
                className={`flex shrink-0 items-center justify-center border font-semibold leading-none ${
                  isCompactNested
                    ? "h-5 w-5 rounded-md text-[9px] sm:h-[22px] sm:w-[22px] sm:text-[10px]"
                    : "h-7 w-7 text-[10px] sm:h-8 sm:w-8 sm:text-[11px]"
                } ${identityClass}`}
              >
                {displayEmoji}
              </div>
              <div
                className={`flex min-w-0 ${
                  isCompactNested ? "flex-1" : "flex-col"
                }`}
              >
                <span
                  className={`${
                    isCompactNested
                      ? "text-[13px] font-semibold sm:text-[14px]"
                      : "text-[12px] font-medium sm:text-[13px]"
                  } ${
                    isCompactNested ? "min-w-0 flex-1 truncate" : "line-clamp-2 sm:truncate"
                  } ${isCompactNested ? `leading-tight ${primaryTextClass}` : "leading-snug"}`}
                >
                  {project.name}
                </span>
              </div>
            </div>
            {!isCompactNested && (
              <div className="flex w-full min-w-0 flex-wrap items-center gap-1 pl-9 sm:w-auto sm:shrink-0 sm:justify-end sm:pl-0">
                {typeof projectOrder === "number" && (
                  <span className={`rounded-full border px-1.5 py-0.5 text-[8px] font-medium uppercase tracking-[0.12em] sm:px-2 sm:py-1 sm:text-[9px] sm:tracking-[0.18em] ${metaPillClass}`}>
                    #{projectOrder}
                  </span>
                )}
                <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8px] font-medium uppercase tracking-[0.12em] sm:px-2 sm:py-1 sm:text-[9px] sm:tracking-[0.18em] ${metaPillClass}`}>
                  <FlameEmber level={flameLevel} size="xs" />
                  <span>{projectEnergyLabel}</span>
                </span>
                <span className={`rounded-full border px-1.5 py-0.5 text-[8px] font-medium uppercase tracking-[0.12em] sm:px-2 sm:py-1 sm:text-[9px] sm:tracking-[0.18em] ${metaPillClass}`}>
                  {projectStatusLabel}
                </span>
              </div>
            )}
          </button>
          <button
            type="button"
            role="checkbox"
            aria-checked={isCompleted}
            aria-label={`Mark project ${project.name} ${isCompleted ? "incomplete" : "complete"}`}
            disabled={completionPending}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (projectCheckboxPendingRef.current || completionPending) return;
              projectCheckboxPendingRef.current = true;
              completionTapStartedAtRef.current = performance.now();
              const clearPending = () => {
                projectCheckboxPendingRef.current = false;
              };
              void toggleCompletion(event.currentTarget.getBoundingClientRect()).then(
                clearPending,
                clearPending
              );
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.click();
            }}
            className={`order-first flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border transition hover:brightness-125 active:scale-95 disabled:cursor-wait ${isCompleted ? "border-emerald-200/45 bg-emerald-500 text-white" : "border-white/25 bg-black/20 text-transparent"}`}
          >
            {isCompleted ? <Check className="h-3.5 w-3.5 stroke-[2.6]" aria-hidden="true" /> : null}
          </button>
          {canExpandTasks && (
            <button
              type="button"
              className={`flex shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-white/35 focus-visible:outline-none ${
                isCompactNested
                  ? "h-6 w-6 sm:h-7 sm:w-7"
                  : "h-7 w-7 sm:h-8 sm:w-8 sm:rounded-lg"
              } ${chevronColorClass}`}
              aria-expanded={open}
              aria-controls={`project-${project.id}`}
              aria-label={open ? "Collapse project tasks" : "Expand project tasks"}
              onPointerDown={handleChevronPointerDown}
              onClick={handleChevronClick}
            >
              <ChevronDown
                className={`transition-transform ${
                  isCompactNested ? "h-4 w-4" : "h-4 w-4"
                } ${open ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
          )}
          {isCompactNested && (
            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none tabular-nums sm:text-[12px] ${metaPillClass}`}
            >
              {completedTaskCount}/{project.tasks.length}
            </span>
          )}
        </div>
        {isCompactNested && (
          <AnimatePresence initial={false}>
            {open ? (
              <motion.div
                id={`project-${project.id}`}
                className={`relative mt-1 overflow-hidden border-0 bg-black/[0.12] py-1 pl-2.5 pr-0 sm:mt-1.5 sm:py-1.5 sm:pl-3 ${
                  !hasTasks ? "min-h-[42px] pb-2 sm:min-h-[44px] sm:pb-2" : ""
                } ${
                  isCompleted
                    ? "text-emerald-50 shadow-[inset_1px_0_0_rgba(110,231,183,0.2)]"
                    : "text-white/72 shadow-[inset_1px_0_0_rgba(255,255,255,0.12)]"
                }`}
                variants={
                  prefersReducedMotion ? undefined : compactNestedTaskPanelMotion
                }
                initial={prefersReducedMotion ? { opacity: 0 } : "hidden"}
                animate={prefersReducedMotion ? { opacity: 1 } : "visible"}
                exit={prefersReducedMotion ? { opacity: 0 } : "exit"}
                transition={prefersReducedMotion ? { duration: 0.12 } : undefined}
              >
                <ProjectTasksList
                  visibleTasks={visibleTasks}
                  hiddenCount={hiddenCount}
                  tertiaryTextClass={tertiaryTextClass}
                  completedTaskRowClass={completedTaskRowClass}
                  incompleteTaskRowClass={incompleteTaskRowClass}
                  completedTaskMarkerClass={completedTaskMarkerClass}
                  incompleteTaskMarkerClass={incompleteTaskMarkerClass}
                  isTaskCompleted={(task) => {
                    const overrideCompleted = campaignDrawerRowOverrideCompleted(
                      taskCompletionOverrides?.[
                        campaignDrawerTaskRowKey(task.id)
                      ]
                    );
                    return overrideCompleted ?? isTaskComplete(task);
                  }}
                  onTaskPointerDown={handleTaskPointerDown}
                  onTaskPointerUp={handleTaskPointerUp}
                  onTaskPointerCancel={handleTaskPointerCancel}
                  onTaskClick={handleTaskClick}
                  onTaskCheckboxPointerDown={handleTaskPointerDown}
                  campaignDrawerXpSource={campaignDrawerXpSource}
                  compact
                  goalId={goalId}
                  projectId={project.id}
                  onTaskToggleCompletion={onTaskToggleCompletion}
                />
                <button
                  type="button"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                  }}
                  onClick={handleAddTaskClick}
                  disabled={!fabCreation}
                  className="relative z-10 mt-1.5 ml-auto flex min-h-6 w-fit items-center justify-end gap-2 rounded-md bg-transparent px-0 text-[12px] font-medium leading-none text-white/42 transition hover:text-white/68 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/18 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <span>Add task</span>
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/18 bg-transparent">
                    <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        )}
        {hasTasks && !isCompactNested && (
          <div
            id={`project-${project.id}`}
            className={`relative mt-1.5 overflow-hidden rounded-lg border ring-1 transition-all duration-200 sm:mt-2 ${
              open ? "max-h-72 p-2" : "max-h-0 border-transparent p-0"
            } ${tasksPanelClass}`}
          >
            {open && (
              <ProjectTasksList
                visibleTasks={visibleTasks}
                hiddenCount={hiddenCount}
                tertiaryTextClass={tertiaryTextClass}
                completedTaskRowClass={completedTaskRowClass}
                incompleteTaskRowClass={incompleteTaskRowClass}
                completedTaskMarkerClass={completedTaskMarkerClass}
                incompleteTaskMarkerClass={incompleteTaskMarkerClass}
                isTaskCompleted={(task) => {
                  const overrideCompleted = campaignDrawerRowOverrideCompleted(
                    taskCompletionOverrides?.[campaignDrawerTaskRowKey(task.id)]
                  );
                  return overrideCompleted ?? isTaskComplete(task);
                }}
                onTaskPointerDown={handleTaskPointerDown}
                onTaskPointerUp={handleTaskPointerUp}
                onTaskPointerCancel={handleTaskPointerCancel}
                onTaskClick={handleTaskClick}
                onTaskCheckboxPointerDown={handleTaskPointerDown}
                campaignDrawerXpSource={campaignDrawerXpSource}
                goalId={goalId}
                projectId={project.id}
                onTaskToggleCompletion={onTaskToggleCompletion}
              />
            )}
          </div>
        )}
      </div>
      <style jsx>{`
        @keyframes project-bounce {
          0% {
            transform: scale(1);
          }
          35% {
            transform: scale(0.96);
          }
          70% {
            transform: scale(1.02);
          }
          100% {
            transform: scale(1);
          }
        }
      `}</style>
    </>
  );
}

function isTaskComplete(task: Task) {
  return Boolean(task.completedAt) || task.stage === "PERFECT";
}

export interface ProjectTasksListProps {
  visibleTasks: Task[];
  hiddenCount: number;
  tertiaryTextClass: string;
  completedTaskRowClass: string;
  incompleteTaskRowClass: string;
  completedTaskMarkerClass: string;
  incompleteTaskMarkerClass: string;
  isTaskCompleted?: (task: Task) => boolean;
  onTaskPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onTaskPointerUp: (
    event: React.PointerEvent<HTMLButtonElement>,
    task: Task
  ) => void;
  onTaskPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onTaskPointerLeave?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onTaskClick: (
    event: React.MouseEvent<HTMLButtonElement>,
    task: Task
  ) => void;
  onTaskCheckboxPointerDown?: (
    event: React.PointerEvent<HTMLButtonElement>
  ) => void;
  goalId?: string;
  projectId: string;
  onTaskToggleCompletion?: ProjectRowProps["onTaskToggleCompletion"];
  campaignDrawerXpSource?: boolean;
  compact?: boolean;
}

export function ProjectTasksList({
  visibleTasks,
  hiddenCount,
  tertiaryTextClass,
  completedTaskRowClass,
  incompleteTaskRowClass,
  completedTaskMarkerClass,
  incompleteTaskMarkerClass,
  isTaskCompleted,
  onTaskPointerDown,
  onTaskPointerUp,
  onTaskPointerCancel,
  onTaskPointerLeave,
  onTaskClick,
  onTaskCheckboxPointerDown,
  goalId,
  projectId,
  onTaskToggleCompletion,
  campaignDrawerXpSource = false,
  compact = false,
}: ProjectTasksListProps) {
  const prefersReducedMotion = useReducedMotion();
  const checkboxPendingRef = useRef(new Set<string>());

  return (
    <>
      <div
        className={`pointer-events-none absolute left-2 w-px bg-white/10 ${
          compact ? "inset-y-1.5" : "inset-y-3"
        }`}
      />
      <div
        className={compact ? "relative space-y-0.5" : "relative space-y-1.5"}
        role="list"
      >
        {visibleTasks.map((task) => {
          const taskCompleted = isTaskCompleted
            ? isTaskCompleted(task)
            : Boolean(task.completedAt);
          const taskSkillIcon =
            typeof task.skillIcon === "string" &&
            task.skillIcon.trim().length > 0
              ? task.skillIcon.trim()
              : null;
          return (
            <motion.div
              key={
                campaignDrawerXpSource
                  ? campaignDrawerTaskRowKey(task.id)
                  : task.id
              }
              role="listitem"
              layout={
                campaignDrawerXpSource && !prefersReducedMotion
                  ? "position"
                  : undefined
              }
              layoutId={
                campaignDrawerXpSource && !prefersReducedMotion
                  ? campaignDrawerTaskLayoutId(task.id)
                  : undefined
              }
              transition={
                campaignDrawerXpSource && !prefersReducedMotion
                  ? { layout: campaignDrawerTaskLayoutTransition }
                  : undefined
              }
            >
              <button
                type="button"
                data-creator-xp-source={
                  campaignDrawerXpSource ? "campaign-drawer-card" : undefined
                }
                data-creator-xp-kind={
                  campaignDrawerXpSource ? "task" : undefined
                }
                className={`flex w-full min-w-0 items-center border text-left transition ${
                  compact
                    ? "min-h-[29px] gap-1.5 rounded-[5px] px-1.5 py-0.5 leading-none"
                    : "gap-1.5 rounded-lg px-1.5 py-1.5 leading-4 sm:gap-2 sm:px-2.5 sm:py-2"
                } ${
                  taskCompleted ? completedTaskRowClass : incompleteTaskRowClass
                }`}
                onPointerDown={onTaskPointerDown}
                onPointerUp={(event) => onTaskPointerUp(event, task)}
                onPointerCancel={onTaskPointerCancel}
                onPointerLeave={onTaskPointerLeave}
                onClick={(event) => onTaskClick(event, task)}
              >
                <span
                  role="checkbox"
                  aria-checked={taskCompleted}
                  aria-label={`Mark ${task.name} ${taskCompleted ? "incomplete" : "complete"}`}
                  tabIndex={0}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    onTaskCheckboxPointerDown?.(
                      event as unknown as React.PointerEvent<HTMLButtonElement>
                    );
                  }}
                  onPointerUp={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => event.stopPropagation()}
                  onClick={async (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (
                      !goalId ||
                      !onTaskToggleCompletion ||
                      checkboxPendingRef.current.has(task.id)
                    ) return;
                    checkboxPendingRef.current.add(task.id);
                    try {
                      await onTaskToggleCompletion(
                        goalId,
                        projectId,
                        task.id,
                        task.completedAt ?? null,
                        campaignDrawerXpSource
                          ? event.currentTarget.getBoundingClientRect()
                          : null
                      );
                    } finally {
                      checkboxPendingRef.current.delete(task.id);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.click();
                  }}
                  className={`flex shrink-0 items-center justify-center border font-semibold leading-none transition ${
                    compact
                      ? "h-[22px] w-[22px] rounded-full text-[8px]"
                      : "h-[1.625rem] w-[1.625rem] rounded-md text-[9px] sm:h-8 sm:w-8 sm:rounded-lg sm:text-[11px]"
                  } ${
                    compact
                      ? taskCompleted
                        ? "border-emerald-200/45 bg-emerald-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]"
                        : "border-white/35 bg-black/20 text-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                      : taskCompleted
                        ? completedTaskMarkerClass
                        : incompleteTaskMarkerClass
                  }`}
                >
                  {compact ? (
                    taskCompleted ? (
                      <Check className="h-4 w-4 stroke-[2.6]" />
                    ) : null
                  ) : taskSkillIcon ?? (
                    <span
                      className={`rounded-full bg-current ${
                        compact ? "h-1 w-1" : "h-1.5 w-1.5"
                      }`}
                    />
                  )}
                </span>
                {compact && taskSkillIcon ? (
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center text-[0.78rem] leading-none text-white/55"
                    aria-hidden="true"
                  >
                    {taskSkillIcon}
                  </span>
                ) : null}
                <span
                  className={`min-w-0 flex-1 truncate font-medium ${
                    taskCompleted ? "text-emerald-50/92" : "text-white/82"
                  } ${
                    compact
                      ? "text-[12px] leading-[15px]"
                      : "text-[11px] sm:text-[12px]"
                  }`}
                >
                  {task.name}
                </span>
                <FlameEmber
                  level={energyCodeToFlameLevel(task.energyCode)}
                  size={compact ? "xs" : "sm"}
                  className={`shrink-0 self-center ${compact ? "scale-[1.3]" : ""}`}
                />
              </button>
            </motion.div>
          );
        })}
        {hiddenCount > 0 && (
          <div
            className={`border border-white/8 bg-black/20 ${tertiaryTextClass} ${
              compact
                ? "rounded-md px-1 py-0.5 text-[9px] leading-[11px]"
                : "rounded-lg px-2 py-1.5 text-[11px]"
            }`}
            role="listitem"
          >
            +{hiddenCount} more tasks
          </div>
        )}
      </div>
    </>
  );
}
