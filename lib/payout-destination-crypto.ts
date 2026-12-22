import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

function configuredKeyVersion(): number {
  const raw = process.env.PAYOUT_DESTINATION_ENCRYPTION_KEY_VERSION?.trim() || "1";
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || !Number.isSafeInteger(Number(raw))) {
    throw new Error("PAYOUT_DESTINATION_ENCRYPTION_KEY_VERSION is invalid.");
  }
  return Number(raw);
}

function encryptionKey(version: number): Buffer {
  const raw =
    process.env[`PAYOUT_DESTINATION_ENCRYPTION_KEY_V${version}`]?.trim() ||
    (version === 1
      ? process.env.PAYOUT_DESTINATION_ENCRYPTION_KEY?.trim() ||
        process.env.PAYMOB_TOKEN_ENCRYPTION_KEY?.trim()
      : undefined);

  if (!raw) {
    throw new Error("Payout destination encryption key is not configured.");
  }

  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_LENGTH) {
    throw new Error("Payout destination encryption key must be 32 bytes of base64.");
  }
  return key;
}

export function getPayoutDestinationEncryptionKeyVersion(): number {
  return configuredKeyVersion();
}

export function encryptPayoutDestinationSecret(secret: string): string {
  const version = configuredKeyVersion();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(version), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [
    `v${version}`,
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

export function decryptPayoutDestinationSecret(
  value: string,
  expectedKeyVersion?: number,
): string {
  const [versionLabel, encodedIv, encodedTag, encodedCiphertext] = value.split(".");
  const match = /^v([1-9]\d*)$/.exec(versionLabel ?? "");
  if (!match || !encodedIv || !encodedTag || !encodedCiphertext) {
    throw new Error("Stored payout destination ciphertext is invalid.");
  }
  const version = Number(match[1]);
  if (expectedKeyVersion !== undefined && version !== expectedKeyVersion) {
    throw new Error("Stored payout destination key version does not match metadata.");
  }

  const iv = Buffer.from(encodedIv, "base64");
  const tag = Buffer.from(encodedTag, "base64");
  const ciphertext = Buffer.from(encodedCiphertext, "base64");
  if (iv.length !== IV_LENGTH || tag.length !== AUTH_TAG_LENGTH || ciphertext.length === 0) {
    throw new Error("Stored payout destination ciphertext is invalid.");
  }

  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(version), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("Unable to decrypt the stored payout destination.");
  }
}

export function payoutDestinationFingerprint(value: string): string {
  const key = encryptionKey(configuredKeyVersion());
  return createHmac("sha256", key).update(value, "utf8").digest("hex");
}
