/** GET /api/spike/status?workspaceId=&postTargetId=: the target's publish state, for the spike page. */
import { workspaceDb } from "@vywal/db";
import { notFound, spikeEnabled } from "@/lib/spike";

export async function GET(request: Request) {
  // Read the request before anything else: with Cache Components a GET that doesn't touch the
  // request is prerendered at build time, which would freeze the 404 below into a static file.
  const params = new URL(request.url).searchParams;
  if (!spikeEnabled()) return notFound();
  const workspaceId = params.get("workspaceId");
  const postTargetId = params.get("postTargetId");
  if (!workspaceId || !postTargetId) return notFound();

  const target = await workspaceDb(workspaceId).postTarget.findFirst({
    where: { id: postTargetId },
    select: {
      status: true,
      attempts: true,
      errorType: true,
      errorMessage: true,
      externalPostUrl: true,
    },
  });
  return target ? Response.json(target) : notFound();
}
