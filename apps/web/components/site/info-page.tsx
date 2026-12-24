import Link from "next/link";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site/site-header";

export const supportEmail = "support@march.fit";

const linkClass =
  "text-[#ECD078] underline decoration-[#ECD078]/40 underline-offset-4 hover:decoration-[#ECD078]";

export function InfoLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={linkClass}>
      {children}
    </Link>
  );
}

export function SupportEmail() {
  return (
    <a href={`mailto:${supportEmail}`} className={linkClass}>
      {supportEmail}
    </a>
  );
}

/** Plain text page anyone can open, signed in or not. */
export function InfoPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#141A27] text-[#F7F4F0]">
      <SiteHeader user={null} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 pb-16 pt-10 sm:pt-14">
        <h1 className="font-display text-4xl tracking-[-0.02em] sm:text-5xl">{title}</h1>
        <div className="mt-8 space-y-10">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}

export function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-[#C3CBDA] [&_li]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="flex justify-center gap-6 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-[#9BA7BE]">
      <Link href="/privacy" className="hover:text-[#F7F4F0]">
        Privacy
      </Link>
      <Link href="/support" className="hover:text-[#F7F4F0]">
        Support
      </Link>
    </footer>
  );
}
