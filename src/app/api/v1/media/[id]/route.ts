import { connection } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/server/auth/session";
import {
  deleteUserMediaAsset,
  getUserMediaAssetById,
} from "@/server/services/media-service";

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

  const asset = await getUserMediaAssetById(authResult.context.user.id, id);
  if (!asset) {
    return Response.json({ error: "Media asset not found.", code: "MEDIA_NOT_FOUND" }, { status: 404 });
  }

  return Response.json({ asset });
}

export async function DELETE(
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

  const result = await deleteUserMediaAsset(authResult.context.user.id, id);
  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json({ ok: true, deletedId: result.data.deletedId });
}
