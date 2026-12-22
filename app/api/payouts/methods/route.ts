import { Types } from "mongoose";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import {
  getPayoutDestinationEncryptionKeyVersion,
  encryptPayoutDestinationSecret,
  payoutDestinationFingerprint,
} from "@/lib/payout-destination-crypto";
import { sendPayoutDestinationEmails } from "@/lib/payout-emails";
import {
  maskEgyptianMobilePhone,
  normalizeEgyptianMobilePhone,
  payoutDestinationCreateSchema,
} from "@/lib/validation/payouts";
import {
  detectPayoutCardBrand,
  maskPayoutCard,
  normalizeCardDigits,
  parsePayoutCardExpiry,
} from "@/lib/payouts/card-validation";
import type { PayoutDestinationDto } from "@/lib/payouts/types";
import PayoutDestination, { type IPayoutDestination } from "@/models/PayoutDestination";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";

const noStoreHeaders = { "Cache-Control": "private, no-store" };

type DestinationWithId = Pick<
  IPayoutDestination,
  | "type"
  | "provider"
  | "walletProvider"
  | "bankCode"
  | "bankName"
  | "accountHolderName"
  | "cardBrand"
  | "expiryMonth"
  | "expiryYear"
  | "maskedValue"
  | "label"
  | "status"
  | "createdAt"
> & { _id: Types.ObjectId };

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

function toDto(destination: DestinationWithId): PayoutDestinationDto {
  return {
    id: destination._id.toString(),
    type: destination.type,
    provider: destination.provider,
    walletProvider: destination.walletProvider ?? null,
    bankCode: destination.bankCode ?? null,
    bankName: destination.bankName ?? null,
    accountHolderName: destination.accountHolderName ?? null,
    cardBrand: destination.cardBrand ?? null,
    expiryMonth: destination.expiryMonth ?? null,
    expiryYear: destination.expiryYear ?? null,
    maskedValue: destination.maskedValue,
    label: destination.label,
    status: destination.status,
    createdAt: destination.createdAt?.toISOString() ?? new Date().toISOString(),
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const ipLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutMethodsRead,
    );
    if (ipLimit) {
      return ipLimit;
    }

    const admin = await requireAdmin();
    const userLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutMethodsRead,
      `user:${admin._id.toString()}`,
    );
    if (userLimit) {
      return userLimit;
    }

    await connectToDatabase();
    const destinations = await PayoutDestination.find({
      userId: admin._id,
      status: "active",
    })
      .select(
        "type provider walletProvider bankCode bankName accountHolderName cardBrand expiryMonth expiryYear maskedValue label status createdAt",
      )
      .sort({ createdAt: -1 })
      .lean();

    return json({ success: true, methods: destinations.map(toDto) });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json({ success: false, error: error.message }, error.status);
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "methods-read" },
    });
    console.error("[payout methods] GET failed", error);
    return json(
      { success: false, error: "Unable to load payout methods." },
      500,
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const ipLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutMethodCreate,
    );
    if (ipLimit) {
      return ipLimit;
    }

    const admin = await requireAdmin();
    const userLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutMethodCreate,
      `user:${admin._id.toString()}`,
    );
    if (userLimit) {
      return userLimit;
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ success: false, error: "Invalid JSON request body." }, 400);
    }

    const parsed = payoutDestinationCreateSchema.safeParse(body);
    if (!parsed.success) {
      return json(
        { success: false, error: "Invalid payout method data." },
        400,
      );
    }

    const userId = new Types.ObjectId(admin._id.toString());
    let destinationInput: Record<string, unknown>;
    let fingerprint: string;
    let secret: string;

    if (parsed.data.type === "wallet") {
      const normalizedPhone = normalizeEgyptianMobilePhone(parsed.data.phone);
      fingerprint = payoutDestinationFingerprint(
        `${userId.toString()}:wallet:${parsed.data.provider}:${normalizedPhone}`,
      );
      secret = JSON.stringify({ type: "wallet", phone: normalizedPhone });
      destinationInput = {
        type: "wallet",
        provider: "paymob",
        walletProvider: parsed.data.provider,
        maskedValue: maskEgyptianMobilePhone(normalizedPhone),
        label: parsed.data.label || `${parsed.data.provider} wallet`,
        metadata: { country: "EG", purpose: "payout" },
      };
    } else {
      const cardDigits = normalizeCardDigits(parsed.data.cardNumber);
      const expiry = parsePayoutCardExpiry(parsed.data.expiry);
      if (!expiry) {
        return json({ success: false, error: "Invalid card expiry." }, 400);
      }

      fingerprint = payoutDestinationFingerprint(
        `${userId.toString()}:bank_card:${parsed.data.bankCode}:${cardDigits}`,
      );
      secret = JSON.stringify({
        type: "bank_card",
        cardNumber: cardDigits,
        expiryMonth: expiry.month,
        expiryYear: expiry.year,
      });
      destinationInput = {
        type: "bank_card",
        provider: "paymob",
        bankCode: parsed.data.bankCode,
        bankName: parsed.data.bankName,
        accountHolderName: parsed.data.accountHolderName,
        cardBrand: detectPayoutCardBrand(cardDigits),
        expiryMonth: expiry.month,
        expiryYear: expiry.year,
        maskedValue: maskPayoutCard(cardDigits),
        label: parsed.data.label || `${parsed.data.bankName} bank card`,
        metadata: { country: "EG", purpose: "payout" },
      };
    }

    await connectToDatabase();
    const existing = await PayoutDestination.findOne({
      userId,
      fingerprint,
    })
      .select(
        "type provider walletProvider bankCode bankName accountHolderName cardBrand expiryMonth expiryYear maskedValue label status createdAt",
      )
      .lean();

    if (existing?.status === "active") {
      return json({
        success: true,
        alreadyExisted: true,
        method: toDto(existing),
      });
    }

    const destination = await PayoutDestination.create({
      userId,
      ...destinationInput,
      secretCiphertext: encryptPayoutDestinationSecret(secret),
      secretKeyVersion: getPayoutDestinationEncryptionKeyVersion(),
      fingerprint,
      status: "active",
    });

    const dto = toDto(destination);
    let emailStatus = { userSent: false, adminSent: false };

    try {
      emailStatus = await sendPayoutDestinationEmails({
        user: { name: admin.name, email: admin.email },
        destination: dto,
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: { operation: "payout-destination-email" },
      });
    }

    return json({ success: true, method: dto, emailStatus }, 201);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json({ success: false, error: error.message }, error.status);
    }

    if (isDuplicateKeyError(error)) {
      return json(
        {
          success: false,
          code: "DUPLICATE_PAYOUT_METHOD",
          error: "This payout method is already saved.",
        },
        409,
      );
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "method-create" },
    });
    console.error("[payout methods] POST failed", error);
    return json(
      { success: false, error: "Unable to save payout method." },
      500,
    );
  }
}
