import Link from "next/link";

import { cn } from "@/lib/utils";
import { RibbonMark, type RibbonMode } from "./ribbon-mark";

/** The Holding-Hands Ribbon M tile, as the logo icon. */
export function BrandTile({ className, motion }: { className?: string; motion?: RibbonMode }) {
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#F7F4F0]/10 bg-[#192030] p-1.5 shadow-sm",
        className,
      )}
    >
      <RibbonMark mode={motion} className="h-full w-full" />
    </span>
  );
}

export function BrandMark({
  className,
  showWordmark = true,
  motion,
}: {
  className?: string;
  showWordmark?: boolean;
  motion?: RibbonMode;
}) {
  return (
    <Link
      href="/"
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ECD078]",
        className,
      )}
    >
      <BrandTile
        motion={motion}
        className="transition-transform duration-200 group-hover:scale-[1.04]"
      />
      {showWordmark && (
        <span className="font-display text-[17px] leading-none tracking-[-0.015em] text-[#F7F4F0] transition-colors group-hover:text-white">
          March Fitness
        </span>
      )}
    </Link>
  );
}
