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
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 pb-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <BrandMark />
      {user ? (
        <nav className="flex items-center gap-5">
          <Link
            href="/challenges"
            className="flex min-h-11 items-center text-sm font-medium text-zinc-300 hover:text-white"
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
          className="flex min-h-11 items-center text-sm font-medium text-zinc-300 hover:text-white"
        >
          Sign in
        </Link>
      )}
    </header>
  );
}
