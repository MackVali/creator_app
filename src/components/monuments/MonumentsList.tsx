"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowser } from "@/lib/supabase";
import { normalizeGoalStatus } from "@/lib/goals/status";
import { MonumentsEmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

export interface Monument {
  id: string;
  title: string;
  emoji: string | null;
  goalCount: number;
  priorityRank?: number | null;
}

type MonumentGoalCountRow = {
  monument_id: string | null;
  status: string | null;
  active: boolean | null;
};

type MonumentPriorityOrderRpcClient = {
  rpc: (
    fn: "save_monument_priority_order",
    args: { p_monument_ids: string[] }
  ) => Promise<{ error: unknown | null }>;
};

interface MonumentsListProps {
  limit?: number;
  areaId?: string;
  createHref?: string;
  renderEmptyChildren?: boolean;
  loadingChildren?: ReactNode;
  children: (
    monuments: Monument[],
    saveMonumentOrder: (monumentIds: string[]) => Promise<void>
  ) => ReactNode;
}

export type MonumentsListHandle = {
  refresh: () => Promise<void>;
};

export const MonumentsList = forwardRef<MonumentsListHandle, MonumentsListProps>(
  function MonumentsList(
    {
      limit,
      areaId,
      createHref = "/monuments/new",
      renderEmptyChildren = false,
      loadingChildren,
      children,
    },
    ref,
  ) {
    const [monuments, setMonuments] = useState<Monument[]>([]);
    const [loading, setLoading] = useState(true);
    const supabase = getSupabaseBrowser();
    const router = useRouter();

    const load = useCallback(
      async (isCancelled: () => boolean = () => false) => {
        if (!supabase) return;

        await supabase.auth.getSession();
        let query = supabase
          .from("monuments")
          .select("id,title,emoji,priority_rank")
          .order("priority_rank", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: true });

        if (areaId) {
          query = query.eq("area_id", areaId);
        }

        if (typeof limit === "number") {
          query = query.range(0, limit - 1);
        }
        const { data, error } = await query;
        if (isCancelled()) return;

        if (error) {
          throw error;
        }

        const monumentsData = (data ?? []) as {
          id: string;
          title: string;
          emoji: string | null;
          priority_rank: number | null;
        }[];

        // First paint: Monument cards should not wait for the secondary
        // Goal-count query. Preserve any counts we already have on refresh.
        setMonuments((current) => {
          const existingCounts = new Map(
            current.map((monument) => [monument.id, monument.goalCount])
          );

          return monumentsData.map((monument) => ({
            ...monument,
            goalCount: existingCounts.get(monument.id) ?? 0,
            priorityRank: monument.priority_rank,
          }));
        });
        setLoading(false);

        if (monumentsData.length === 0) {
          return;
        }

        // Secondary hydration: Goal counts update after the cards are usable.
        const monumentIds = monumentsData.map((monument) => monument.id);
        const monumentIdSet = new Set(monumentIds);

        const { data: goalsData, error: goalsError } = await supabase
          .from("goals")
          .select("monument_id,status,active")
          .in("monument_id", monumentIds);

        if (isCancelled()) return;

        if (goalsError) {
          throw goalsError;
        }

        const goalCounts = ((goalsData ?? []) as MonumentGoalCountRow[]).reduce<
          Record<string, number>
        >(
          (acc, goal) => {
            const monumentId = goal.monument_id;

            if (
              monumentId &&
              normalizeGoalStatus(goal.status, goal.active) !== "COMPLETED"
            ) {
              acc[monumentId] = (acc[monumentId] ?? 0) + 1;
            }

            return acc;
          },
          {}
        );

        setMonuments((current) =>
          current.map((monument) =>
            monumentIdSet.has(monument.id)
              ? {
                  ...monument,
                  goalCount: goalCounts[monument.id] ?? 0,
                }
              : monument
          )
        );
      },
      [areaId, limit, supabase],
    );

    const saveMonumentOrder = useCallback(
      async (monumentIds: string[]) => {
        if (!supabase) return;

        const previousMonuments = monuments;
        const monumentById = new Map(
          previousMonuments.map((monument) => [monument.id, monument])
        );
        const reorderedMonuments = monumentIds
          .map((monumentId) => monumentById.get(monumentId))
          .filter((monument): monument is Monument => Boolean(monument));

        if (reorderedMonuments.length !== previousMonuments.length) {
          return;
        }

        setMonuments(
          reorderedMonuments.map((monument, index) => ({
            ...monument,
            priorityRank: index + 1,
          }))
        );

        const { error } = await (
          supabase as unknown as MonumentPriorityOrderRpcClient
        ).rpc("save_monument_priority_order", {
          p_monument_ids: monumentIds,
        });

        if (error) {
          console.error("Failed to save Monument order", error);
          setMonuments(previousMonuments);
        }
      },
      [monuments, supabase]
    );

    useImperativeHandle(ref, () => ({ refresh: () => load() }), [load]);

    useEffect(() => {
      let cancelled = false;
      void load(() => cancelled).catch((error) => {
        console.error(error);
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }, [load]);

    if (loading) {
      if (loadingChildren) {
        return <>{loadingChildren}</>;
      }

      return (
        <div className="app-dashboard-monuments-panel px-4">
          <div className="grid grid-cols-4 gap-1">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton
                key={i}
                className="app-dashboard-monument-skeleton aspect-square w-full rounded-2xl bg-white/[0.06]"
              />
            ))}
          </div>
        </div>
      );
    }

    if (monuments.length === 0) {
      if (renderEmptyChildren) {
        return <>{children([], saveMonumentOrder)}</>;
      }

      return <MonumentsEmptyState onAction={() => router.push(createHref)} />;
    }

    return <>{children(monuments, saveMonumentOrder)}</>;
  },
);

export default MonumentsList;
