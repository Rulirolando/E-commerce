import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { timingSafeEqual, randomUUID } from "crypto";
import { encrypt, decrypt } from "./../lib/encryption";
import { verifyLoginProof } from "@/lib/pending-auth";

function isEncryptedValue(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[0-9a-f]+:[0-9a-f]+$/i.test(value.trim());
}

function safeEncrypt(value: string | null | undefined): string {
  const plain = (value || "").trim();
  if (!plain) return "";
  if (isEncryptedValue(plain)) return plain;
  try {
    return encrypt(plain);
  } catch {
    return plain;
  }
}

function safeDecrypt(value: string | null | undefined): string {
  if (!value) return "";
  try {
    return decrypt(value);
  } catch {
    return value;
  }
}

async function findUserByPlainEmail(plainEmail: string) {
  const target = plainEmail.trim().toLowerCase();
  const users = await prisma.user.findMany();
  return (
    users.find((u) => safeDecrypt(u.email).trim().toLowerCase() === target) ||
    null
  );
}

async function findOtpByPlainEmail(
  plainEmail: string,
  type?: "LOGIN" | "REGISTER",
) {
  const target = plainEmail.trim().toLowerCase();
  const otps = await prisma.otp.findMany({
    where: type ? { type } : undefined,
  });
  return (
    otps.find((o) => safeDecrypt(o.email).trim().toLowerCase() === target) ||
    null
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      allowDangerousEmailAccountLinking: true,
      profile(profile) {
        const plainEmail = (profile.email || "").trim().toLowerCase();
        const emailPrefix = plainEmail ? plainEmail.split("@")[0] : "google";
        const plainName = (profile.name || emailPrefix).trim();

        return {
          id: profile.sub,
          username: emailPrefix,
          nama: plainName,
          email: plainEmail,
          imgProfile: profile.picture,
          emailVerified: new Date(),
        };
      },
    }),
    Credentials({
      credentials: { email: {}, password: {}, otp: {}, loginProof: {} },
      async authorize(credentials) {
        const email =
          typeof credentials?.email === "string"
            ? credentials.email.trim().toLowerCase()
            : "";
        const password =
          typeof credentials?.password === "string" ? credentials.password : "";
        const otp =
          typeof credentials?.otp === "string" ? credentials.otp.trim() : "";
        const loginProof =
          typeof credentials?.loginProof === "string"
            ? credentials.loginProof.trim()
            : "";

        if (!email || (!password && !loginProof) || !/^\d{6}$/.test(otp)) {
          return null;
        }

        const user = await findUserByPlainEmail(email);
        if (!user || !user.password || !user.emailVerified) {
          return null;
        }

        const decryptedEmail = safeDecrypt(user.email);
        const decryptedUsername = safeDecrypt(user.username);

        // Login khusus Admin via /accessadmin/login (kode akses Super Admin + OTP)
        const isAdminPortalLogin =
          user.role === "ADMIN" && password === "ADMIN_BYPASS_PASS";

        const hasValidServerProof =
          Boolean(loginProof) && verifyLoginProof(email, user.id, loginProof);

        if (!isAdminPortalLogin) {
          if (user.loginLockedUntil && user.loginLockedUntil > new Date()) {
            return null;
          }

          if (!hasValidServerProof) {
            if (!password) {
              return null;
            }
            const validPassword = await bcrypt.compare(password, user.password);
            if (!validPassword) {
              return null;
            }
          }
        }

        const rec = await findOtpByPlainEmail(email, "LOGIN");

        if (
          !rec ||
          rec.type !== "LOGIN" ||
          rec.blocked ||
          rec.attempts >= 3 ||
          rec.expiresAt <= new Date()
        ) {
          return null;
        }

        const a = Buffer.from(String(rec.code).trim());
        const b = Buffer.from(otp);
        const otpMatch = a.length === b.length && timingSafeEqual(a, b);

        if (!otpMatch) {
          const attempts = rec.attempts + 1;
          await prisma.otp.update({
            where: { id: rec.id },
            data: { attempts, blocked: attempts >= 3 },
          });
          return null;
        }

        await prisma.otp.delete({ where: { id: rec.id } }).catch(() => {});

        const newSessionId = randomUUID();

        await prisma.user.update({
          where: { id: user.id },
          data: {
            activeSessionId: newSessionId,
            ...(!isAdminPortalLogin
              ? { failedLoginAttempts: 0, loginLockedUntil: null }
              : {}),
          },
        });

        return {
          id: user.id,
          email: decryptedEmail,
          name: decryptedUsername || safeDecrypt(user.nama) || "",
          image: user.imgProfile,
          role: user.role,
          sessionId: newSessionId,
          isOtpVerified: isAdminPortalLogin || user.role === "SUPER_ADMIN",
        };
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: {
    signIn: "/auth/login",
    error: "/auth/login",
  },
  events: {
    async createUser({ user }) {
      if (!user?.id) return;

      const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { id: true, email: true, username: true, nama: true },
      });
      if (!dbUser) return;

      const plainEmail = safeDecrypt(dbUser.email || user.email)
        .trim()
        .toLowerCase();
      const fallbackPrefix = plainEmail ? plainEmail.split("@")[0] : "google";
      const plainUsername =
        safeDecrypt(dbUser.username || user.name).trim() || fallbackPrefix;
      const plainNama =
        safeDecrypt(dbUser.nama || user.name).trim() || plainUsername;

      const dataToUpdate: {
        email?: string;
        username?: string;
        nama?: string;
      } = {};

      if (plainEmail && !isEncryptedValue(dbUser.email)) {
        dataToUpdate.email = safeEncrypt(plainEmail);
      }

      if (plainUsername && !isEncryptedValue(dbUser.username)) {
        dataToUpdate.username = safeEncrypt(plainUsername);
      }

      if (plainNama && !isEncryptedValue(dbUser.nama)) {
        dataToUpdate.nama = safeEncrypt(plainNama);
      }

      if (Object.keys(dataToUpdate).length > 0) {
        await prisma.user.update({
          where: { id: dbUser.id },
          data: dataToUpdate,
        });
      }
    },
  },
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id;
        token.sessionId =
          (user as { sessionId?: string }).sessionId || randomUUID();
        token.isOtpVerified = Boolean(
          (user as { isOtpVerified?: boolean }).isOtpVerified,
        );
        token.adminLoginAt = (user as { isOtpVerified?: boolean }).isOtpVerified
          ? Date.now()
          : null;
      }

      if (token.id) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: {
            id: true,
            username: true,
            nama: true,
            imgProfile: true,
            role: true,
            email: true,
            activeSessionId: true,
          },
        });

        if (!dbUser) {
          return {};
        }

        let currentSessionId = dbUser.activeSessionId;
        if (!currentSessionId && token.sessionId) {
          currentSessionId = String(token.sessionId);
          await prisma.user.update({
            where: { id: dbUser.id },
            data: { activeSessionId: currentSessionId },
          });
        }

        if (
          !currentSessionId ||
          !token.sessionId ||
          token.sessionId !== currentSessionId
        ) {
          return {};
        }

        token.id = dbUser.id;
        token.email = safeDecrypt(dbUser.email);
        token.name =
          safeDecrypt(dbUser.username) || safeDecrypt(dbUser.nama) || "";
        token.picture = dbUser.imgProfile || "";
        token.role = dbUser.role;

        if (dbUser.role !== "ADMIN" && dbUser.role !== "SUPER_ADMIN") {
          token.isOtpVerified = false;
          token.adminLoginAt = null;
        }
      }

      if (trigger === "update" && session) {
        if (typeof session.name === "string") {
          token.name = session.name;
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (!("user" in session) || !session.user) {
        return session;
      }

      if (!token?.id || !token?.sessionId) {
        return {
          ...session,
          user: {
            ...session.user,
            id: "",
            email: "",
            name: "",
            image: null,
            role: undefined,
            sessionId: undefined,
            isOtpVerified: false,
          },
        };
      }

      return {
        ...session,
        user: {
          ...session.user,
          id: String(token.id),
          email: (token.email as string) || session.user.email || "",
          name: (token.name as string) || "",
          image: (token.picture as string) || null,
          role: token.role,
          sessionId: String(token.sessionId),
          isOtpVerified: Boolean(token.isOtpVerified),
        },
      };
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith("/") && !url.startsWith("//")) {
        return `${baseUrl}${url}`;
      }
      try {
        const parsed = new URL(url);
        if (parsed.origin === baseUrl) {
          return url;
        }
      } catch {
        // Abaikan jika URL tidak valid
      }
      return baseUrl;
    },
    async signIn({ user }) {
      if (!user) return false;
      return true;
    },
  },
});
