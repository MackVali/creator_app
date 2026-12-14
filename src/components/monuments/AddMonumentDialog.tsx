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

          <Dialog.Content className="fixed left-1/2 top-1/2 z-[220] max-h-[calc(100dvh-24px)] w-[calc(100vw-24px)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#191919] text-white shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/35">

            <header className="flex items-center justify-between px-4 pt-3 pb-1">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-white/45">
                  Monument
                </p>

                <Dialog.Title className="sr-only">
                  Create a monument
                </Dialog.Title>

                <Dialog.Description className="sr-only">Create a monument.</Dialog.Description>
              </div>
            </header>

            <div className="max-h-[calc(100dvh-150px)] overflow-y-auto px-4 pt-2 pb-4">
              <ProtectedRoute>
                <MonumentCreationForm
                  onCreate={handleCreate}
                  onCancel={() => setOpen(false)}
                  onLimitReached={handleLimitReached}
                  variant="dialog"
                  defaultAreaId={defaultAreaId}
                />
              </ProtectedRoute>
            </div>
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
