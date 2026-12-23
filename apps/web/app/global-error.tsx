"use client";

import { useEffect } from "react";
import { MissPage, missActionStyle } from "@/components/site/miss-page";
import { captureAppException } from "@/lib/sentry";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureAppException(error, {
      area: "global-error",
      extra: {
        digest: error.digest,
      },
    });
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <MissPage
          title="Something went wrong"
          message="An unexpected error occurred. Please try again."
        >
          <button type="button" onClick={() => reset()} style={missActionStyle}>
            Try again
          </button>
        </MissPage>
      </body>
    </html>
  );
}
