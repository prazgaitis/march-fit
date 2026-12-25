"use client";

import { ReactNode } from "react";
import { Plus } from "lucide-react";
import type { Doc } from "@repo/backend/_generated/dataModel";

import { ActivityLogDialogLazy as ActivityLogDialog } from "./activity-log-dialog-lazy";
import { AnnouncementBanner } from "./announcement-banner";
import { WrappedBanner } from "../wrapped/wrapped-banner";
import { PaymentRequiredBanner } from "./payment-required-banner";
import { DashboardNav } from "./dashboard-nav";
import { DashboardUserMenu } from "./dashboard-user-menu";
import { UserSearch } from "./user-search";
import { ChallengeSwitcher } from "./challenge-switcher";
import { ChallengeSidebar } from "./challenge-sidebar";
import { MobileNav } from "./mobile-nav";

interface DashboardLayoutProps {
  challenge: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
  };
  currentUserId: string;
  currentUser: Doc<"users">;
  children: ReactNode;
  hideRightSidebar?: boolean;
}

export function DashboardLayout({
  challenge,
  currentUserId,
  currentUser,
  children,
  hideRightSidebar = false,
}: DashboardLayoutProps) {
  return (
    <div className="flex min-h-dvh bg-[#141A27] text-[#F7F4F0] lg:fixed lg:inset-0 lg:overflow-hidden">
      {/* Left Sidebar - Collapsed (lg) */}
      <aside className="hidden w-[68px] flex-shrink-0 flex-col overflow-hidden border-r border-[#F7F4F0]/[0.08] bg-[#141A27] lg:flex xl:hidden">
        <div className="flex h-full flex-col items-center py-3.5">
          <div className="mb-3">
            <ChallengeSwitcher challenge={challenge} currentUserId={currentUserId} collapsed />
          </div>

          {/* Navigation */}
          <div className="flex flex-1 flex-col items-center">
            {/* Log Activity Button */}
            <div className="mb-3">
              <ActivityLogDialog
                challengeId={challenge.id}
                challengeStartDate={challenge.startDate}
                trigger={
                  <button
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] transition-all hover:bg-[#EBB0BF] active:scale-[0.98]"
                    title="Log activity"
                  >
                    <Plus className="h-[18px] w-[18px]" strokeWidth={2.25} />
                  </button>
                }
              />
            </div>

            <DashboardNav
              challengeId={challenge.id}
              currentUserId={currentUserId}
              collapsed
            />
          </div>

          {/* User Menu - Bottom */}
          <div className="pt-3">
            <DashboardUserMenu
              challengeId={challenge.id}
              currentUserId={currentUserId}
              currentUser={currentUser}
              collapsed
            />
          </div>
        </div>
      </aside>

      {/* Left Sidebar - Full (xl) */}
      <aside className="hidden w-64 flex-shrink-0 flex-col overflow-hidden border-r border-[#F7F4F0]/[0.08] bg-[#141A27] xl:flex">
        <div className="flex h-full flex-col">
          {/* Challenge Header */}
          <div className="p-4 pb-3">
            <ChallengeSwitcher challenge={challenge} currentUserId={currentUserId} />
          </div>

          {/* Navigation */}
          <div className="flex-1 px-4">
            {/* Log Activity Button */}
            <div className="mb-4">
              <ActivityLogDialog
                challengeId={challenge.id}
                challengeStartDate={challenge.startDate}
                trigger={
                  <button className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] transition-all hover:bg-[#EBB0BF] active:scale-[0.99]">
                    <Plus className="h-4 w-4" strokeWidth={2.25} />
                    Log activity
                  </button>
                }
              />
            </div>

            <DashboardNav challengeId={challenge.id} currentUserId={currentUserId} />
          </div>

          {/* User Menu - Bottom */}
          <div className="border-t border-[#F7F4F0]/[0.08] p-4">
            <DashboardUserMenu
              challengeId={challenge.id}
              currentUserId={currentUserId}
              currentUser={currentUser}
            />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main
        className="min-h-0 min-w-0 flex-1 overflow-x-hidden scrollbar-hide pt-[env(safe-area-inset-top)] pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:overflow-y-auto lg:overscroll-contain lg:pt-0 lg:pb-0"
      >
        <PaymentRequiredBanner challengeId={challenge.id} />
        <WrappedBanner challengeId={challenge.id} />
        <AnnouncementBanner challengeId={challenge.id} />
        {children}
      </main>

      {/* Right Sidebar - Fixed (lg+) */}
      {!hideRightSidebar && (
        <aside className="hidden min-h-0 w-96 flex-shrink-0 flex-col border-l border-[#F7F4F0]/[0.08] bg-[#141A27] lg:flex">
          <div className="p-4">
            <UserSearch challengeId={challenge.id} />
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain scrollbar-hide p-4">
            <ChallengeSidebar challengeId={challenge.id} currentUserId={currentUserId} challengeStartDate={challenge.startDate} />
          </div>
        </aside>
      )}

      {/* Mobile Bottom Nav */}
      <MobileNav challengeId={challenge.id} challengeName={challenge.name} currentUserId={currentUserId} challengeStartDate={challenge.startDate} />
    </div>
  );
}
