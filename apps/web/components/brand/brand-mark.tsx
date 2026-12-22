import Link from "next/link";

import { cn } from "@/lib/utils";
import { FlipBoard } from "./flip-board";

/** The iPhone app icon's flip tile, as the logo. */
export function BrandTile({ className }: { className?: string }) {
  return <FlipBoard rows={["M"]} label="March Fitness" still className={cn("w-7", className)} />;
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className="rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
    >
      <BrandTile className={className} />
    </Link>
  );
}
