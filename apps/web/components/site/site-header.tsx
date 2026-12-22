import Link from "next/link";
import type { Doc } from "@repo/backend/_generated/dataModel";

import { BrandMark } from "@/components/brand/brand-mark";
import { UserButton } from "@/components/auth/user-button";
import { authHref } from "@/lib/auth-links";

/** Header for pages outside a challenge dashboard. */
export function SiteHeader({
  user,
  returnPath,
}: {
  user: Doc<"users"> | null;
  returnPath?: string;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#F7F4F0]/[0.08] bg-[#141A27]/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5">
        <BrandMark />
        {user ? (
          <nav className="flex items-center gap-4">
            <Link
              href="/challenges"
              className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-[#9BA7BE] transition-colors hover:bg-[#F7F4F0]/[0.06] hover:text-[#F7F4F0]"
            >
              Challenges
            </Link>
            <UserButton
              user={{
                id: user._id,
                name: user.name ?? null,
                email: user.email ?? null,
                avatarUrl: user.avatarUrl ?? null,
              }}
            />
          </nav>
        ) : (
          <Link
            href={authHref("/sign-in", returnPath)}
            className="inline-flex h-9 items-center rounded-lg border border-[#F7F4F0]/14 bg-[#F7F4F0]/[0.05] px-3.5 text-sm font-medium text-[#F7F4F0] transition-colors hover:border-[#F7F4F0]/25 hover:bg-[#F7F4F0]/[0.09]"
          >
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
