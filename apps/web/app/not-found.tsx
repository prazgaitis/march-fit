import type { Metadata } from "next";
import Link from "next/link";

import { MissPage, missActionStyle } from "@/components/site/miss-page";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <MissPage title="Page not found" message="This page doesn’t exist, or it has moved.">
      <Link href="/" style={missActionStyle}>
        Go home
      </Link>
    </MissPage>
  );
}
