import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { rebuildResponse } from "@/lib/rebuild-response";

export const shareImageSize = { width: 1200, height: 630 };

/** The picture shown when a link is sent in Messages, WhatsApp and so on. */
export async function shareImage({
  title,
  above,
  below,
}: {
  title: string;
  above?: string;
  below: string;
}) {
  const [font, icon] = await Promise.all([
    readFile(join(process.cwd(), "assets/young-serif.ttf")),
    readFile(join(process.cwd(), "assets/app-icon.png"), "base64"),
  ]);
  const image = new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: 64,
          background: "#141A27",
          color: "#F7F4F0",
          textAlign: "center",
          fontFamily: "Young Serif",
        }}
      >
        <img
          alt=""
          src={`data:image/png;base64,${icon}`}
          width={176}
          height={176}
          style={{ borderRadius: 40 }}
        />
        {above && <div style={{ marginTop: 36, fontSize: 40, color: "#D889A2" }}>{above}</div>}
        <div
          style={{
            display: "block",
            marginTop: above ? 8 : 36,
            fontSize: title.length > 24 ? 64 : 88,
            lineHeight: 1.15,
            lineClamp: 2,
          }}
        >
          {title}
        </div>
        <div style={{ marginTop: 20, fontSize: 36, color: "#9BA7BE" }}>{below}</div>
      </div>
    ),
    { ...shareImageSize, fonts: [{ name: "Young Serif", data: font }] },
  );
  // Production builds reject ImageResponse itself.
  return rebuildResponse(image);
}
