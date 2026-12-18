import { compare } from "bcryptjs";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { RoleCode } from "@prisma/client";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import EmailProvider from "next-auth/providers/email";
import { ensureDefaultAdminUser } from "@/lib/auth/ensure-default-admin";
import {
  getAuthRequestMetadata,
  getCredentialsLoginBlock,
  normalizeLoginIdentifier,
  recordFailedCredentialsLogin,
  resetCredentialsLoginLimit,
} from "@/lib/auth/hardening";
import { isCutByRestore } from "@/lib/auth/session-cut";
import { getSessionsValidAfter } from "@/lib/backup/platform-flags";
import { syncDemoShadowFromRequest } from "@/lib/demo-shadow-user";
import { env } from "@/lib/env";
import { sendVerificationEmailViaGateway } from "@/lib/auth/verification-email";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const headers = request.headers ?? {};
        const metadata = getAuthRequestMetadata(headers);
        const normalizedEmail = normalizeLoginIdentifier(credentials?.email);

        if (!normalizedEmail || !credentials?.password) {
          await recordFailedCredentialsLogin(headers, normalizedEmail, "missing_credentials");
          return null;
        }

        const blocked = await getCredentialsLoginBlock(headers, normalizedEmail);
        if (blocked) {
          logger.warn(
            {
              ip: metadata.ip,
              userAgent: metadata.userAgent,
              origin: metadata.origin,
              retryAfter: blocked.retryAfter,
            },
            "login_rate_limited_inside_authorize",
          );
          return null;
        }

        await ensureDefaultAdminUser(normalizedEmail);

        const user = await prisma.user.findUnique({
          where: { email: normalizedEmail },
        });

        if (!user) {
          await recordFailedCredentialsLogin(headers, normalizedEmail, "user_not_found");
          return null;
        }

        if (!user.passwordHash) {
          await recordFailedCredentialsLogin(headers, normalizedEmail, "no_password_hash");
          return null;
        }

        if (!user.isActive) {
          await recordFailedCredentialsLogin(headers, normalizedEmail, "inactive_user");
          return null;
        }

        const isValid = await compare(credentials.password, user.passwordHash);
        if (!isValid) {
          await recordFailedCredentialsLogin(headers, normalizedEmail, "invalid_password");
          return null;
        }

        await resetCredentialsLoginLimit(headers, normalizedEmail);

        logger.info(
          {
            ip: metadata.ip,
            userAgent: metadata.userAgent,
            origin: metadata.origin,
            userId: user.id,
          },
          "login_success",
        );

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          mustChangePassword: user.forcePasswordChange,
        };
      },
    }),
    EmailProvider({
      server: {},
      from: env.SMTP_FROM,
      async sendVerificationRequest({ identifier, url }) {
        await sendVerificationEmailViaGateway({ identifier, url });
      },
    }),
  ],
  callbacks: {
    // The demo instance never signs anyone in (credentials or email): it shares NEXTAUTH_SECRET with
    // production, so a session issued there would be accepted by production (spec §4).
    async signIn() {
      return !env.DEMO_MODE;
    },
    async jwt({ token, user }) {
      if (user?.id) {
        token.sub = user.id;
      }

      if (typeof user?.mustChangePassword === "boolean") {
        token.mustChangePassword = user.mustChangePassword;
      }

      // After a restore every session issued before the cut-off is dropped (same rule in proxy.ts).
      if (user) {
        token.authTime = Math.floor(Date.now() / 1000);
      } else if (await isCutByRestore(token, getSessionsValidAfter)) {
        return {};
      }

      return token;
    },
    async session({ session, token }) {
      const userId = token.sub;
      if (!userId) {
        // No subject (e.g. invalidated after a restore): no user, so guards send people to login.
        return { expires: session.expires } as unknown as typeof session;
      }

        if (session.user) {
          session.user.id = userId;
          // Demo instance: (re)create the shadow account of whoever is in demo mode (spec §4).
          if (env.DEMO_MODE) await syncDemoShadowFromRequest(token);
          const [dbUser, roles] = await prisma.$transaction([
            prisma.user.findUnique({
              where: { id: userId },
              select: { name: true, forcePasswordChange: true, language: true },
            }),
          prisma.userPlantRole.findMany({
            where: { userId },
            include: {
              role: true,
              plant: true,
            },
          }),
          ]);

          session.user.name = dbUser?.name ?? session.user.name;
          session.user.language = dbUser?.language ?? "en";
          session.user.plantRoles = roles
            .filter(
              (entry) =>
                entry.role.code === RoleCode.N0_ADMIN ||
                entry.role.code === RoleCode.N1_CORPORATE ||
                Boolean(entry.plant?.isActive),
            )
            .map((entry) => ({
              plantId: entry.plantId,
              plantCode: entry.plant?.code ?? null,
              role: entry.role.code,
              canSeeClinical:
                entry.role.code === RoleCode.N0_ADMIN ||
                entry.role.code === RoleCode.N1_CORPORATE ||
                entry.role.code === RoleCode.N2_PLANT_MANAGER ||
                entry.role.code === RoleCode.N3_SAFETY ||
                entry.role.code === RoleCode.N6_HR,
            }))
            .sort((left, right) => {
              if (left.plantCode && right.plantCode) return left.plantCode.localeCompare(right.plantCode);
              if (left.plantCode) return 1;
              if (right.plantCode) return -1;
              return left.role.localeCompare(right.role);
            });
        session.user.mustChangePassword = Boolean(dbUser?.forcePasswordChange ?? token.mustChangePassword);
      }

      return session;
    },
  },
  secret: env.NEXTAUTH_SECRET,
};
