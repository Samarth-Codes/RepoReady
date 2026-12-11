import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const dynamic = "force-static";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default async function Icon() {
  const artwork = await readFile(join(process.cwd(), "public", "repoready.png"));
  return new ImageResponse(
    <div style={{ display: "flex", ...size, overflow: "hidden" }}>
      {/* The browser tab uses the symbol alone from the original artwork. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt="" src={`data:image/png;base64,${artwork.toString("base64")}`}
        width="240" height="240" style={{ position: "absolute", left: -88, top: -71 }} />
    </div>,
    size,
  );
}
