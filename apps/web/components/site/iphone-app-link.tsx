"use client";

import { useEffect, useState } from "react";

const APP_URL = process.env.NEXT_PUBLIC_IOS_APP_URL;

/** The iPhone app address, or null when there isn't one or this is an Android device. */
export function useIphoneAppUrl(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (APP_URL && !/Android/i.test(navigator.userAgent)) setUrl(APP_URL);
  }, []);
  return url;
}

export function IphoneAppLink({ className }: { className?: string }) {
  const url = useIphoneAppUrl();
  if (!url) return null;
  return (
    <a href={url} className={className}>
      Get the iPhone app
    </a>
  );
}
