import { cloudinary } from "@/lib/cloudinary";
import { AuthorizationError, requireAdmin } from "@/lib/server";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

export async function POST() {
  try {
    // Authorize from the database user resolved by the signed session subject.
    await requireAdmin();

    // 3. Read Cloudinary credentials.
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      console.error("Cloudinary environment variables are missing.");

      return NextResponse.json(
        { error: "Cloudinary is not configured." },
        { status: 500 },
      );
    }

    // 4. Define upload parameters on the server.
    const timestamp = Math.round(Date.now() / 1000);

    const paramsToSign = {
      timestamp,
      folder: "crestinenglish/course-thumbnails",
      public_id: `course-${randomUUID()}`,
      allowed_formats: "jpg,png,webp",
      overwrite: false,
    };

    // 5. Generate the signature.
    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      apiSecret,
    );

    // 6. Return only the information needed by the browser.
    return NextResponse.json({
      cloudName,
      apiKey,
      signature,
      ...paramsToSign,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }

    console.error("Cloudinary signature error:", error);

    return NextResponse.json(
      { error: "Could not authorize image upload." },
      { status: 500 },
    );
  }
}
