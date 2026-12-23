import type { ReactNode } from "react";

import { RibbonMark } from "@/components/brand/ribbon-mark";

/**
 * Full-page message for errors and missing pages. Styled inline because the
 * root error page replaces the layout and can't count on its stylesheet.
 */
export function MissPage({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children: ReactNode;
}) {
  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "7rem 1.25rem 3rem",
        textAlign: "center",
        backgroundColor: "#141A27",
        color: "#F7F4F0",
        fontFamily: "var(--font-geist-sans, system-ui), system-ui, sans-serif",
      }}
    >
      <div style={{ width: 144 }}>
        <RibbonMark mode="miss" />
      </div>
      <h1 style={{ margin: "2rem 0 0", fontSize: "1.5rem", fontWeight: 600 }}>{title}</h1>
      <p style={{ margin: "0.5rem 0 1.5rem", color: "#9BA7BE" }}>{message}</p>
      {children}
    </main>
  );
}

export const missActionStyle = {
  display: "inline-block",
  padding: "0.75rem 1.5rem",
  border: "none",
  borderRadius: 999,
  backgroundColor: "#F7F4F0",
  color: "#141A27",
  font: "inherit",
  fontWeight: 600,
  textDecoration: "none",
  cursor: "pointer",
} as const;
