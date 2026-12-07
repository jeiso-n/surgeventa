import { connection } from "next/server";
import { requireApiSession } from "@/server/auth/session";
import {
  listUserMediaAssets,
  uploadMediaAsset,
} from "@/server/services/media-service";

export async function GET(request: Request) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const assets = await listUserMediaAssets(authResult.context.user.id);
  return Response.json({ assets });
}

export async function POST(request: Request) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json(
      { error: "Expected multipart/form-data upload.", code: "INVALID_UPLOAD_BODY" },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json(
      { error: "Select a media file to upload.", code: "FILE_REQUIRED" },
      { status: 400 },
    );
  }

  const altTextRaw = formData.get("altText");
  const altText = typeof altTextRaw === "string" ? altTextRaw : null;

  const buffer = Buffer.from(await file.arrayBuffer());
  const result = await uploadMediaAsset(authResult.context.user.id, {
    filename: file.name || "upload",
    buffer,
    altText,
  });

  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json({ asset: result.data }, { status: 201 });
}
