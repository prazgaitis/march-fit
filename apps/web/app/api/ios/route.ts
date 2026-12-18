import { api } from "@repo/backend";
import { getCurrentUser } from "@/lib/auth";
import { fetchAuthMutation } from "@/lib/server-auth";
import { mobileJson } from "@/lib/home/http";

export { GET } from "@/lib/home/http";

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 415 });
  }
  const viewer = await getCurrentUser(true).catch(() => undefined);
  if (viewer === undefined) return new Response(null, { status: 503 });
  if (!viewer) return new Response(null, { status: 401 });
  try {
    const result = await fetchAuthMutation(
      api.mutations.activities.importHealthWorkout,
      await request.json(),
    );
    return mobileJson({ result });
  } catch {
    return new Response(null, { status: 422 });
  }
}
