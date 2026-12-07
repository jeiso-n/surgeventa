import { connection } from "next/server";
import { saveDraftSchema } from "@/domain/composer";
import { requireApiSession } from "@/server/auth/session";
import {
  createUserDraft,
  listUserDrafts,
} from "@/server/services/draft-service";

export async function GET(request: Request) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const drafts = await listUserDrafts(authResult.context.user.id);
  return Response.json({ drafts });
}

export async function POST(request: Request) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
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

  const result = await createUserDraft(authResult.context.user.id, parsed.data);
  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json({ draft: result.data }, { status: 201 });
}
