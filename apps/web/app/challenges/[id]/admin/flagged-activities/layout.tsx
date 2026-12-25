import type { ReactNode } from "react";
import { FlaggedActivitiesSidebar } from "./flagged-activities-sidebar";
import { KeyboardShortcutBar } from "./keyboard-shortcut-bar";
import { FlaggedListProvider } from "./flagged-list-context";

interface FlaggedActivitiesLayoutProps {
  children: ReactNode;
  params: Promise<{ id: string }>;
}

export default async function FlaggedActivitiesLayout({
  children,
  params,
}: FlaggedActivitiesLayoutProps) {
  const { id: challengeId } = await params;

  return (
    <FlaggedListProvider>
      <div className="-m-3 flex flex-col md:flex-row h-[calc(100dvh-6.5rem)] overflow-hidden">
        {/* Left panel — activity list */}
        <div className="h-2/5 flex-shrink-0 overflow-y-auto border-b border-zinc-800 md:h-auto md:w-80 md:border-b-0 md:border-r">
          <FlaggedActivitiesSidebar challengeId={challengeId} />
        </div>
        {/* Right panel — hint bar + detail */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <KeyboardShortcutBar />
          <div className="flex-1 overflow-y-auto p-4">
            {children}
          </div>
        </div>
      </div>
    </FlaggedListProvider>
  );
}
