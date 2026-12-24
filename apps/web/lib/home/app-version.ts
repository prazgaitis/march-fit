/**
 * The oldest iPhone build the server still supports. Raise `build` only when
 * older apps can't work: people on them must update before using the app.
 */
export const minimumApp = {
  build: 7,
  /** Opens TestFlight. Change this to the App Store page once the app is there. */
  url: "itms-beta://",
};

/** Returns a refusal for an app that is too old, or null when it can continue. */
export function updateRequired(request: Request): Response | null {
  const build = Number(request.headers.get("x-march-build"));
  if (!build || build >= minimumApp.build) return null;
  return new Response(
    JSON.stringify({ code: "UPDATE_REQUIRED", url: minimumApp.url }),
    {
      status: 426,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store",
      },
    },
  );
}
