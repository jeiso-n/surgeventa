import { connection } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/server/auth/session";
import { getUserMediaBinary } from "@/server/services/media-service";

const idSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid media ID.", code: "INVALID_ID" }, { status: 400 });
  }

  const fileResult = await getUserMediaBinary(authResult.context.user.id, id);
  if (!fileResult.ok) {
    return Response.json(
      { error: fileResult.message, code: fileResult.code },
      { status: fileResult.status },
    );
  }

  const safeDispositionName = fileResult.filename.replace(/["\r\n]/g, "_");
  return new Response(new Uint8Array(fileResult.body), {
    status: 200,
    headers: {
      "Content-Type": fileResult.mimeType,
      "Content-Length": String(fileResult.sizeBytes),
      "Content-Disposition": `inline; filename="${safeDispositionName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
