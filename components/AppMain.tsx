"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  isIndividualInboxThreadRoute,
  shouldHideBottomChrome,
  shouldUseFocusedEditorSpacing,
  shouldUseCompactTopSpacing,
} from "@/components/appChromeVisibility";
import MainTabSwipeNavigator from "@/components/MainTabSwipeNavigator";
import { attachPageBounce } from "@/lib/pageBounce";

export default function AppMain({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const pageRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (pageRef.current) return attachPageBounce(pageRef.current);
  }, [pathname]);

  const shouldHideBottomNav = shouldHideBottomChrome(pathname);
  const isFocusedEditor = shouldUseFocusedEditorSpacing(pathname);
  const isCompactTop = shouldUseCompactTopSpacing(pathname);
  const isDashboardRoute = pathname === "/dashboard";
  const hideDesktopShell = isIndividualInboxThreadRoute(pathname);

  return (
    <main
      ref={pageRef}
      data-page-bounce
      className={`relative app-bg ${isDashboardRoute ? "app-dashboard-bg" : ""} flex-1 ${
        shouldHideBottomNav || isFocusedEditor
          ? "pb-[env(safe-area-inset-bottom)]"
          : "pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))]"
      } ${isCompactTop ? "pt-0" : ""} ${
        hideDesktopShell ? "" : "lg:pt-0"
      } ${isDashboardRoute ? "lg:pr-[360px]" : ""} lg:pb-0`}
    >
      <MainTabSwipeNavigator>{children}</MainTabSwipeNavigator>
    </main>
  );
}
