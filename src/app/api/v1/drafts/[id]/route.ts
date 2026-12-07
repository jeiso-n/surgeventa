import { connection } from "next/server";
import { z } from "zod";
import { saveDraftSchema } from "@/domain/composer";
import { requireApiSession } from "@/server/auth/session";
import {
  deleteUserDraft,
  getUserDraftById,
  updateUserDraft,
} from "@/server/services/draft-service";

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
    return Response.json({ error: "Invalid draft ID.", code: "INVALID_ID" }, { status: 400 });
  }

  const draft = await getUserDraftById(authResult.context.user.id, id);
  if (!draft) {
    return Response.json({ error: "Draft not found.", code: "DRAFT_NOT_FOUND" }, { status: 404 });
  }

  return Response.json({ draft });
}

export async function PATCH(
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
    return Response.json({ error: "Invalid draft ID.", code: "INVALID_ID" }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON request body.", code: "INVALID_JSON" },
      { status: 400 },
    );
  }

  const parsed = saveDraftSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid draft payload.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 },
    );
  }

  const result = await updateUserDraft(authResult.context.user.id, id, parsed.data);
  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json({ draft: result.data });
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
    return Response.json({ error: "Invalid draft ID.", code: "INVALID_ID" }, { status: 400 });
  }

  const result = await deleteUserDraft(authResult.context.user.id, id);
  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json({ ok: true, deletedId: result.data.deletedId });
}
