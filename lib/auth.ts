import argon2 from "argon2";
import { Types } from "mongoose";
import type { AuthOptions, Profile } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";

import { getAvatarForUserId, isAvatar, type Avatar } from "@/lib/avatar";
import {
  getSessionCookieName,
  isSessionEpoch,
  isValidSessionSubject,
  parseSessionEpoch,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth-security";
import { connectToDatabase } from "@/lib/database";
import { signInSchema } from "@/lib/validation/auth";
import User from "@/models/User";

const INITIAL_SESSION_VERSION = 0;

const SESSION_EPOCH = parseSessionEpoch(process.env.AUTH_SESSION_EPOCH);
const secureCookies =
  process.env.NODE_ENV === "production" ||
  process.env.NEXTAUTH_URL?.startsWith("https://") === true;
const sessionCookieName = getSessionCookieName(secureCookies);

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
  throw new Error(
    "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be configured.",
  );
}

class SessionRevokedError extends Error {
  constructor() {
    super("Session revoked");
    this.name = "SessionRevokedError";
  }
}

export function isSessionRevokedError(metadata: unknown): boolean {
  const error =
    metadata instanceof Error
      ? metadata
      : typeof metadata === "object" &&
          metadata !== null &&
          "error" in metadata
        ? metadata.error
        : undefined;

  return error instanceof SessionRevokedError;
}

function isSessionVersion(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= INITIAL_SESSION_VERSION
  );
}

function isVerifiedGoogleProfile(
  profile: Profile | undefined,
): profile is Profile & { email: string; email_verified: true } {
  if (
    !profile ||
    typeof profile.email !== "string" ||
    !profile.email.trim()
  ) {
    return false;
  }

  return "email_verified" in profile && profile.email_verified === true;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

/**
 * Assigns a deterministic avatar only when the user's avatar is missing.
 *
 * Existing assignments, including legacy invalid values, are intentionally
 * preserved rather than overwritten.
 */
async function ensureAvatarAssigned(userId: string): Promise<void> {
  await User.updateOne(
    {
      _id: userId,
      $or: [
        { avatar: { $exists: false } },
        { avatar: { $in: [null, "" as Avatar] } },
      ],
    },
    {
      $set: {
        avatar: getAvatarForUserId(userId),
      },
    },
  );
}

async function getOrAssignAvatar(userId: string): Promise<Avatar | undefined> {
  await ensureAvatarAssigned(userId);

  const user = await User.findById(userId).select("avatar").lean();

  return isAvatar(user?.avatar) ? user.avatar : undefined;
}

/**
 * Legacy user documents may predate sessionVersion.
 *
 * Backfills only the authenticated user's missing value. Existing JWTs
 * without a valid numeric sessionVersion remain invalid.
 */
async function getSessionVersion(userId: string): Promise<number | null> {
  await User.updateOne(
    {
      _id: userId,
      sessionVersion: { $exists: false },
    },
    {
      $set: {
        sessionVersion: INITIAL_SESSION_VERSION,
      },
    },
  );

  const user = await User.findById(userId)
    .select("+sessionVersion")
    .lean();

  return user && isSessionVersion(user.sessionVersion)
    ? user.sessionVersion
    : null;
}

async function findOrCreateGoogleUser(email: string, name: string) {
  const userId = new Types.ObjectId();

  try {
    return await User.findOneAndUpdate(
      {
        email,
        provider: "google",
      },
      {
        $setOnInsert: {
          _id: userId,
          name,
          email,
          provider: "google",
          role: "student",
          onboardingComplete: false,
          avatar: getAvatarForUserId(userId.toString()),
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true,
      },
    ).lean();
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }

    // Another request may have created the account after the initial check.
    return User.findOne({
      email,
      provider: "google",
    }).lean();
  }
}

export const authOptions: AuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
    updateAge: 15 * 60,
  },

  jwt: {
    maxAge: SESSION_MAX_AGE_SECONDS,
  },

  secret: process.env.NEXTAUTH_SECRET!,

  cookies: {
    sessionToken: {
      name: sessionCookieName,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: secureCookies,
      },
    },
  },

  pages: {
    signIn: "/sign-in",
    error: "/sign-in",
  },

  providers: [
    CredentialsProvider({
      name: "Email and password",

      credentials: {
        email: {
          label: "Email",
          type: "email",
        },
        password: {
          label: "Password",
          type: "password",
        },
      },

      async authorize(credentials) {
        // NextAuth includes csrfToken, callbackUrl, and redirect in this body.
        // Validate only the actual credential fields.
        const parsed = signInSchema.safeParse({
          email: credentials?.email,
          password: credentials?.password,
        });

        if (!parsed.success) {
          return null;
        }

        await connectToDatabase();

        const user = await User.findOne({
          email: parsed.data.email,
          provider: "credentials",
        }).select("+password");

        if (!user?.password) {
          return null;
        }

        try {
          const passwordMatches = await argon2.verify(
            user.password,
            parsed.data.password,
          );

          if (!passwordMatches) {
            return null;
          }
        } catch {
          // Treat malformed legacy password hashes as invalid credentials.
          return null;
        }

        const sessionVersion = await getSessionVersion(user.id);

        if (sessionVersion === null) {
          return null;
        }

        const avatar = await getOrAssignAvatar(user.id);

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          grade: user.grade,
          educationSystem: user.educationSystem,
          provider: user.provider,
          onboardingComplete: user.onboardingComplete,
          sessionVersion,
          avatar,
        };
      },
    }),

    ...(googleClientId && googleClientSecret
      ? [
          GoogleProvider({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            allowDangerousEmailAccountLinking: false,
          }),
        ]
      : []),
  ],

  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") {
        return true;
      }

      // Only accept Google profiles with explicitly verified email addresses.
      if (!isVerifiedGoogleProfile(profile)) {
        return false;
      }

      await connectToDatabase();

      const email = profile.email.trim().toLowerCase();

      const existingUser = await User.findOne({ email })
        .select("provider")
        .lean();

      // Never silently link a credentials account to a Google identity.
      if (existingUser && existingUser.provider !== "google") {
        return false;
      }

      const normalizedName =
        (user.name ?? "").trim().slice(0, 32) || "Student";

      const databaseUser = await findOrCreateGoogleUser(
        email,
        normalizedName,
      );

      if (!databaseUser || databaseUser.provider !== "google") {
        return false;
      }

      const userId = databaseUser._id.toString();

      const sessionVersion = await getSessionVersion(userId);

      if (sessionVersion === null) {
        return false;
      }

      const avatar = await getOrAssignAvatar(userId);

      // Replace OAuth profile data with the authoritative database data.
      user.id = userId;
      user.name = databaseUser.name;
      user.email = databaseUser.email;
      user.role = databaseUser.role;
      user.grade = databaseUser.grade;
      user.educationSystem = databaseUser.educationSystem;
      user.provider = databaseUser.provider;
      user.onboardingComplete = databaseUser.onboardingComplete;
      user.sessionVersion = sessionVersion;
      user.avatar = avatar;

      return true;
    },

    async jwt({ token, user, trigger }) {
      // Refresh JWT profile fields from MongoDB when updateSession() is called.
      if (trigger === "update" && token.sub) {
        await connectToDatabase();

        const latestUser = await User.findById(token.sub)
          .select("name email avatar")
          .lean();

        if (latestUser) {
          token.name = latestUser.name;
          token.email = latestUser.email;
          token.avatar = isAvatar(latestUser.avatar)
            ? latestUser.avatar
            : undefined;
        }
      }

      if (user) {
        token.sub = user.id;
        token.sessionVersion = user.sessionVersion;
        token.sessionEpoch = SESSION_EPOCH;
        token.avatar = user.avatar;
      }

      return token;
    },

    async session({ session, token }) {
      // Reject malformed, missing, or invalidated JWT sessions.
      if (
        !token.sub ||
        !isValidSessionSubject(token.sub) ||
        !isSessionVersion(token.sessionVersion) ||
        !isSessionEpoch(token.sessionEpoch) ||
        token.sessionEpoch !== SESSION_EPOCH
      ) {
        throw new SessionRevokedError();
      }

      await connectToDatabase();

      // Backfill missing legacy avatars without doing an unnecessary extra read.
      await ensureAvatarAssigned(token.sub);

      const user = await User.findById(token.sub)
        .select(
          [
            "name",
            "email",
            "role",
            "grade",
            "educationSystem",
            "provider",
            "onboardingComplete",
            "avatar",
            "+sessionVersion",
          ].join(" "),
        )
        .lean();

      if (!user || !isSessionVersion(user.sessionVersion)) {
        throw new SessionRevokedError();
      }

      // Compare the JWT version with the current database version.
      // Incrementing the database version invalidates existing sessions.
      if (user.sessionVersion !== token.sessionVersion) {
        throw new SessionRevokedError();
      }

      // Always expose current database data, not stale JWT profile fields.
      session.user = {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        grade: user.grade,
        educationSystem: user.educationSystem,
        provider: user.provider,
        onboardingComplete: user.onboardingComplete,
        avatar: isAvatar(user.avatar) ? user.avatar : undefined,
      };

      return session;
    },

    async redirect({ url, baseUrl }) {
      if (url.startsWith("/")) {
        return `${baseUrl}${url}`;
      }

      try {
        return new URL(url).origin === baseUrl ? url : baseUrl;
      } catch {
        return baseUrl;
      }
    },
  },

  events: {
    /**
     * JWT sign-out normally only removes the browser cookie. Incrementing the
     * account version also invalidates copies of that JWT on every device.
     */
    async signOut({ token }) {
      const userId = token?.sub;
      if (!isValidSessionSubject(userId)) return;

      try {
        await connectToDatabase();
        await User.updateOne(
          { _id: userId },
          { $inc: { sessionVersion: 1 } },
        );
      } catch (error) {
        // Keep the sign-out request from exposing internals, but retain the
        // operational error so a failed revocation is observable.
        console.error("[auth] Failed to revoke JWT sessions on sign-out", error);
      }
    },
  },

  logger: {
    error(code, metadata) {
      // Session revocation is intentional. Suppress only that expected error.
      if (
        code === "JWT_SESSION_ERROR" &&
        isSessionRevokedError(metadata)
      ) {
        return;
      }

      console.error(`[next-auth][error][${code}]`, metadata);
    },
  },
};
