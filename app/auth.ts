import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { timingSafeEqual } from "crypto";
import { decrypt } from "./../lib/encryption";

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
        const emailPrefix = profile.email
          ? profile.email.split("@")[0]
          : "google";

        return {
          id: profile.sub,
          username: emailPrefix,
          nama: profile.name || emailPrefix,
          email: profile.email,
          imgProfile: profile.picture,
          emailVerified: new Date(),
        };
      },
    }),
    Credentials({
      credentials: { email: {}, password: {}, otp: {} },
      async authorize(credentials) {
        const email =
          typeof credentials?.email === "string"
            ? credentials.email.trim().toLowerCase()
            : "";
        const password =
          typeof credentials?.password === "string" ? credentials.password : "";
        const otp =
          typeof credentials?.otp === "string" ? credentials.otp.trim() : "";

        if (!email || !password || !/^\d{6}$/.test(otp)) {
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

        if (!isAdminPortalLogin) {
          if (user.loginLockedUntil && user.loginLockedUntil > new Date()) {
            return null;
          }

          const validPassword = await bcrypt.compare(password, user.password);
          if (!validPassword) {
            return null;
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

        if (!isAdminPortalLogin) {
          await prisma.user.update({
            where: { id: user.id },
            data: { failedLoginAttempts: 0, loginLockedUntil: null },
          });
        }

        return {
          id: user.id,
          email: decryptedEmail,
          name: decryptedUsername || safeDecrypt(user.nama) || "",
          image: user.imgProfile,
          role: user.role,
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
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id;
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
          },
        });
        if (dbUser) {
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
      }

      if (trigger === "update" && session) {
        if (typeof session.name === "string") {
          token.name = session.name;
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.name = token.name as string;
        session.user.image = token.picture as string;
        session.user.role = token.role as "USER" | "ADMIN" | "SUPER_ADMIN";
        (session.user as { isOtpVerified?: boolean }).isOtpVerified = Boolean(
          token.isOtpVerified,
        );
      }

      return session;
    },
    async signIn({ user }) {
      if (!user) return false;
      return true;
    },
  },
});
