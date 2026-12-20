"use client";

import { useCallback, useRef } from "react";

import {
  CommandCirclesSection,
  type CommandCirclesSectionHandle,
} from "@/components/command/CommandCirclesSection";
import { waitForAll } from "@/lib/waitForAll";
import { AreasContainer, type AreasHandle } from "@/components/areas/AreasContainer";
import { CommandPullRefreshShell } from "@/components/command/CommandPullRefreshShell";
import { useAuth } from "@/components/auth/AuthProvider";
import { userHasAppManagerAccess } from "@/lib/auth/userRoles";
import { MatrixContent, type MatrixRefreshHandle } from "@/app/(app)/schedule/matrix/MatrixContent";

export default function CommandTabContent() {
  const { user } = useAuth();
  const canUseCommandManagement = userHasAppManagerAccess(user);
  const commandSectionRef = useRef<CommandCirclesSectionHandle | null>(null);
  const areasRef = useRef<AreasHandle>(null);
  const matrixRef = useRef<MatrixRefreshHandle>(null);
  const handleRefresh = useCallback(async () => {
    try {
      const [finishMatrixRefresh] = await waitForAll([
        matrixRef.current?.refresh(),
        areasRef.current?.refresh(),
        canUseCommandManagement ? commandSectionRef.current?.refresh() : undefined,
      ]);
      finishMatrixRefresh?.();
    } catch (error) {
      console.error("Dashboard refresh failed", error);
    }
  }, [canUseCommandManagement]);

  return (
    <CommandPullRefreshShell
      className="app-dashboard-bg"
      lockDocumentScroll={false}
      onRefresh={handleRefresh}
      refreshRef={commandSectionRef}
    >
      <main className="app-dashboard-bg flow-root pb-20 lg:ml-52 lg:w-[calc(100%-13rem)] lg:pb-10">

        <div className="lg:flex lg:w-full lg:items-start">

          <div data-command-center-panel className="min-w-0 flex-1">
            <AreasContainer refreshRef={areasRef} />

            {canUseCommandManagement ? (
              <div className="mx-auto w-full max-w-6xl">
                <CommandCirclesSection ref={commandSectionRef} />
              </div>
            ) : null}

            <div className="mx-auto w-full max-w-6xl px-3 pt-3 sm:px-4">
              <MatrixContent variant="dashboard" refreshRef={matrixRef} />
            </div>
          </div>
        </div>
      </main>
    </CommandPullRefreshShell>
  );
}
