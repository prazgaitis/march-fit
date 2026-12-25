import type { ReactNode } from "react";
import { FeedbackSidebar } from "./feedback-sidebar";
import { FeedbackKeyboardShortcutBar } from "./feedback-keyboard-shortcut-bar";
import { FeedbackListProvider } from "./feedback-list-context";
import { FeedbackDetailPanel } from "./feedback-detail-panel";

interface FeedbackLayoutProps {
  children: ReactNode;
  params: Promise<{ id: string }>;
}

export default async function FeedbackLayout({
  children,
  params,
}: FeedbackLayoutProps) {
  const { id: challengeId } = await params;

  return (
    <FeedbackListProvider>
      <div className="-m-3 flex flex-col md:flex-row h-full overflow-hidden">
        {/* Left panel — feedback list */}
        <div className="h-2/5 flex-shrink-0 overflow-y-auto border-b border-zinc-800 md:h-auto md:w-80 md:border-b-0 md:border-r">
          <FeedbackSidebar challengeId={challengeId} />
        </div>
        {/* Right panel — hint bar + detail */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <FeedbackKeyboardShortcutBar />
          <div className="flex-1 overflow-y-auto scrollbar-hide p-4">
            <FeedbackDetailPanel challengeId={challengeId} />
          </div>
        </div>
      </div>
    </FeedbackListProvider>
  );
}
