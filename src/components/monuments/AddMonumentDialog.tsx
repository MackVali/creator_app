"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { MonumentCreationForm } from "@/components/monuments/MonumentCreationForm";
import { PaywallModal } from "@/components/billing/PaywallModal";

export const OPEN_MONUMENT_DIALOG_EVENT = "premium-app.open-monument-dialog";

export function AddMonumentDialog({
  defaultAreaId = null,
  trigger,
}: {
  defaultAreaId?: string | null;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const handleExternalOpen = () => setOpen(true);
    window.addEventListener(OPEN_MONUMENT_DIALOG_EVENT, handleExternalOpen);

    return () => {
      window.removeEventListener(OPEN_MONUMENT_DIALOG_EVENT, handleExternalOpen);
    };
  }, []);

  const handleCreate = () => {
    setOpen(false);
    router.refresh();
  };

  const handleLimitReached = () => {
    setOpen(false);

    window.requestAnimationFrame(() => {
      setPaywallOpen(true);
    });
  };

  const handleUpgrade = () => {
    setPaywallOpen(false);
    router.push("/settings/billing");
  };

  return (
    <>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}

        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[210] bg-black/75 backdrop-blur-sm" />

          <Dialog.Content
            aria-describedby={undefined}
            className="app-surface-elevated fixed left-1/2 top-1/2 z-[220] max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-4 outline-none sm:p-5"
          >
            <Dialog.Title className="sr-only">Create a monument</Dialog.Title>
            <ProtectedRoute>
              <MonumentCreationForm
                onCreate={handleCreate}
                onCancel={() => setOpen(false)}
                onLimitReached={handleLimitReached}
                variant="dialog"
                defaultAreaId={defaultAreaId}
              />
            </ProtectedRoute>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <PaywallModal
        open={paywallOpen}
        onOpenChange={setPaywallOpen}
        title="This Area already has 4 Monuments"
        description="Free includes up to 4 Monuments per Area. CREATOR Pro removes the Monument limit."
        featureList={[
          "Unlimited Monuments.",
          "Source, Analytics, and ILAV included.",
        ]}
        ctaLabel="Upgrade to CREATOR Pro"
        onCta={handleUpgrade}
        secondaryLabel="Maybe later"
        onSecondary={() => setPaywallOpen(false)}
      />
    </>
  );
}

export default AddMonumentDialog;
