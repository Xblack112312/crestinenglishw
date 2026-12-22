
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

function configuredKeyVersion(): number {
  const raw = process.env.PAYMOB_TOKEN_ENCRYPTION_KEY_VERSION?.trim() || "1";

  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error("PAYMOB_TOKEN_ENCRYPTION_KEY_VERSION must be a positive integer.");
  }

  const version = Number(raw);

  if (!Number.isSafeInteger(version)) {
    throw new Error("PAYMOB_TOKEN_ENCRYPTION_KEY_VERSION is invalid.");
  }

  return version;
}

/**
 * Returns the active encryption key version.
 * Persist this number alongside the encrypted token.
 */
export function getPaymobTokenEncryptionKeyVersion(): number {
  return configuredKeyVersion();
}

function decodeBase64(value: string, fieldName: string): Buffer {
  if (
    !value ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      value,
    )
  ) {
    throw new Error(`${fieldName} is not valid base64.`);
  }

  const decoded = Buffer.from(value, "base64");

  // Buffer.from() is permissive, so verify canonical encoding.
  if (decoded.toString("base64") !== value) {
    throw new Error(`${fieldName} is not valid canonical base64.`);
  }

  return decoded;
}

function encryptionKey(version: number): Buffer {
  const versionedVariable = `PAYMOB_TOKEN_ENCRYPTION_KEY_V${version}`;

  // Keep the original variable as the version-one fallback.
  // This preserves compatibility with tokens already encrypted as v1.
  const raw =
    process.env[versionedVariable]?.trim() ||
    (version === 1
      ? process.env.PAYMOB_TOKEN_ENCRYPTION_KEY?.trim()
      : undefined);

  if (!raw) {
    throw new Error(
      `Encryption key for Paymob token version ${version} is not configured.`,
    );
  }

  const key = decodeBase64(raw, versionedVariable);

  if (key.length !== KEY_LENGTH) {
    throw new Error(
      `Encryption key for Paymob token version ${version} must be 32 bytes.`,
    );
  }

  return key;
}

/** Encrypts a provider token with AES-256-GCM. */
export function encryptPaymobToken(token: string): string {
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("Cannot encrypt an empty Paymob token.");
  }

  const version = configuredKeyVersion();
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(
    "aes-256-gcm",
    encryptionKey(version),
    iv,
  );

  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);

  return [
    `v${version}`,
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

/**
 * Decrypts a stored token.
 * Pass the model's encryptionKeyVersion to verify the metadata
 * agrees with the version embedded in the ciphertext.
 */
export function decryptPaymobToken(
  value: string,
  expectedKeyVersion?: number,
): string {
  if (typeof value !== "string" || !value) {
    throw new Error("Stored Paymob token ciphertext is missing.");
  }

  const parts = value.split(".");

  if (parts.length !== 4) {
    throw new Error("Stored Paymob token ciphertext is invalid.");
  }

  const [versionLabel, encodedIv, encodedTag, encodedCiphertext] = parts;

  const versionMatch = /^v([1-9]\d*)$/.exec(versionLabel);

  if (!versionMatch) {
    throw new Error("Stored Paymob token version is invalid.");
  }

  const version = Number(versionMatch[1]);

  if (!Number.isSafeInteger(version)) {
    throw new Error("Stored Paymob token version is invalid.");
  }

  if (
    expectedKeyVersion !== undefined &&
    expectedKeyVersion !== version
  ) {
    throw new Error(
      "Stored Paymob token encryption version does not match its metadata.",
    );
  }

  const iv = decodeBase64(encodedIv, "Paymob token IV");
  const authTag = decodeBase64(encodedTag, "Paymob token authentication tag");
  const ciphertext = decodeBase64(
    encodedCiphertext,
    "Paymob token ciphertext",
  );

  if (iv.length !== IV_LENGTH) {
    throw new Error("Stored Paymob token IV has an invalid length.");
  }

  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Stored Paymob token authentication tag has an invalid length.");
  }

  if (ciphertext.length === 0) {
    throw new Error("Stored Paymob token ciphertext is empty.");
  }

  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(version),
      iv,
    );

    decipher.setAuthTag(authTag);

    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error(
      "Unable to decrypt the stored Paymob token. Check the encryption key and ciphertext integrity.",
    );
  }
}
