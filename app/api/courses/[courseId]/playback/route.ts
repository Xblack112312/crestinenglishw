import { NextResponse } from "next/server";
import { z } from "zod";

import {
  AuthorizationError,
  CourseAccessError,
  requireCourseAccess,
} from "@/lib/server";
import { isObjectId } from "@/lib/content";
import { getMux } from "@/lib/mux";

type Context = { params: Promise<{ courseId: string }> };
const requestSchema = z.object({ moduleId: z.string().regex(/^[a-f\d]{24}$/i), lessonId: z.string().regex(/^[a-f\d]{24}$/i) }).strict();
const privateNoStoreHeaders = { "Cache-Control": "private, no-store" };

export async function POST(request: Request, context: Context) {
  try {
    const { courseId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!isObjectId(courseId) || !parsed.success) return NextResponse.json({ error: "Invalid playback request." }, { status: 400, headers: privateNoStoreHeaders });
    const { release } = await requireCourseAccess(courseId);
    const courseModule = release?.modules.find((item: { _id: { toString(): string } }) => item._id.toString() === parsed.data.moduleId);
    const lesson = courseModule?.lessons.find((item: { _id: { toString(): string }; type: string }) => item._id.toString() === parsed.data.lessonId && item.type === "video");
    const video = lesson?.content?.video as { status?: string; muxPlaybackId?: string } | undefined;
    if (!video || video.status !== "ready" || !video.muxPlaybackId) return NextResponse.json({ error: "Video is unavailable." }, { status: 404, headers: privateNoStoreHeaders });
    const playbackToken = await getMux().jwt.signPlaybackId(video.muxPlaybackId, { expiration: "15m" });
    return NextResponse.json({ playbackId: video.muxPlaybackId, playbackToken, expiresInSeconds: 900 }, { headers: privateNoStoreHeaders });
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status, headers: privateNoStoreHeaders });
    if (error instanceof CourseAccessError) return NextResponse.json({ error: error.message }, { status: error.status, headers: privateNoStoreHeaders });
    console.error("Mux playback token error:", error);
    return NextResponse.json({ error: "Unable to authorize playback." }, { status: 500, headers: privateNoStoreHeaders });
  }
}
