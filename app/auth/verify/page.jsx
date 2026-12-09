"use client";

import { useState, useTransition, Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  getPendingAuthInfoAction,
  verifyOtpAction,
  resendOtpAction,
  resendLoginOtpAction,
  loginWithOtpAction,
} from "../../action/register";
import { clearTabReplacedLock } from "../../hooks/useSingleActiveTab";

const OTP_DURATION = 120;
const RESEND_COOLDOWN = 30;

function getSafeCallbackUrl(raw, fallback = "/") {
  if (!raw || typeof window === "undefined") return fallback;

  const trimmed = String(raw).trim();
  if (!trimmed) return fallback;

  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsedFull = new URL(trimmed);
      if (parsedFull.origin === window.location.origin) {
        return (
          `${parsedFull.pathname}${parsedFull.search}${parsedFull.hash}` ||
          fallback
        );
      }
      return fallback;
    }

    if (trimmed.startsWith("/")) {
      if (trimmed.startsWith("//")) return fallback;
      const parsedRel = new URL(trimmed, window.location.origin);
      if (parsedRel.origin === window.location.origin) {
        return (
          `${parsedRel.pathname}${parsedRel.search}${parsedRel.hash}` ||
          fallback
        );
      }
    }
  } catch {
    // Abaikan jika format URL tidak valid
  }

  return fallback;
}

function resolveCallbackUrl(rawCallbackUrl) {
  const fromQuery = getSafeCallbackUrl(rawCallbackUrl, "");
  if (fromQuery) return fromQuery;

  if (typeof window !== "undefined") {
    const saved = sessionStorage.getItem("sso_callback_url") || "";
    const fromStorage = getSafeCallbackUrl(saved, "");
    if (fromStorage) return fromStorage;
  }

  return "/";
}

function VerifyContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const queryEmail = (searchParams.get("email") || "").trim().toLowerCase();
  const queryPurpose = searchParams.get("purpose") || "";
  const rawCallbackUrl = searchParams.get("callbackUrl") || "";
  const targetAfterLogin = resolveCallbackUrl(rawCallbackUrl);

  const [pendingInfo, setPendingInfo] = useState({
    email: queryEmail,
    purpose: queryPurpose || "register",
    loaded: Boolean(queryEmail),
  });

  useEffect(() => {
    let active = true;
    getPendingAuthInfoAction()
      .then((info) => {
        if (!active) return;
        setPendingInfo({
          email: info?.email || queryEmail,
          purpose: info?.purpose || queryPurpose || "register",
          loaded: true,
        });
      })
      .catch(() => {
        if (!active) return;
        setPendingInfo((prev) => ({ ...prev, loaded: true }));
      });
    return () => {
      active = false;
    };
  }, [queryEmail, queryPurpose]);

  const email = pendingInfo.email;
  const purpose = pendingInfo.purpose;

  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [remainingTime, setRemainingTime] = useState(OTP_DURATION);
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (remainingTime <= 0 || success) return;
    const timer = setTimeout(() => {
      setRemainingTime((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [remainingTime, success]);

  useEffect(() => {
    if (resendCooldown <= 0 || success) return;
    const cooldownTimer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(cooldownTimer);
  }, [resendCooldown, success]);

  const formatTime = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  function handleVerify(e) {
    e.preventDefault();
    setMessage("");

    if (!email) {
      setMessage("Email tidak ditemukan. Silakan ulangi proses sebelumnya.");
      return;
    }

    if (remainingTime <= 0) {
      setMessage("Waktu OTP habis. Silakan kirim ulang OTP.");
      return;
    }

    if (!/^\d{6}$/.test(code.trim())) {
      setMessage("Masukkan OTP yang terdiri dari 6 angka.");
      return;
    }

    startTransition(async () => {
      try {
        if (purpose === "login") {
          const loginResult = await loginWithOtpAction(code.trim());

          if (loginResult?.error) {
            setMessage(loginResult.error);
            return;
          }

          sessionStorage.removeItem("sso_callback_url");
          clearTabReplacedLock();
          setSuccess(true);
          setMessage("Login berhasil! Mengalihkan...");

          const finalUrl = new URL(
            targetAfterLogin,
            window.location.origin,
          ).toString();
          window.location.replace(finalUrl);
          return;
        }

        const result = await verifyOtpAction(code.trim(), email);

        if (result?.error) {
          setMessage(result.error);
          return;
        }

        if (!result?.success) {
          setMessage("Verifikasi gagal. Silakan coba lagi.");
          return;
        }

        setSuccess(true);
        setMessage(
          "Registrasi dan verifikasi berhasil! Silakan login dengan akun kamu.",
        );

        const loginAfterVerify =
          targetAfterLogin && targetAfterLogin !== "/"
            ? `/auth/login?verified=1&callbackUrl=${encodeURIComponent(targetAfterLogin)}`
            : "/auth/login?verified=1";
        router.replace(loginAfterVerify);
      } catch (error) {
        console.error("Verify OTP error:", error);
        setMessage(`Error: ${error?.message || error}`);
      }
    });
  }

  function handleResend() {
    if (resendCooldown > 0) return;
    setMessage("");

    if (!email) {
      setMessage("Email tidak ditemukan. Silakan ulangi proses sebelumnya.");
      return;
    }

    startTransition(async () => {
      try {
        const result =
          purpose === "login"
            ? await resendLoginOtpAction(email)
            : await resendOtpAction(email);

        if (result?.error) {
          setMessage(result.error);
          return;
        }

        setCode("");
        setRemainingTime(OTP_DURATION);
        setResendCooldown(RESEND_COOLDOWN);
        setMessage("OTP baru berhasil dikirim. Gunakan kode terbaru.");
      } catch (error) {
        console.error("Resend OTP error:", error);
        setMessage("Gagal mengirim ulang OTP. Silakan coba lagi.");
      }
    });
  }

  const backToLoginUrl =
    targetAfterLogin && targetAfterLogin !== "/"
      ? `/auth/login?callbackUrl=${encodeURIComponent(targetAfterLogin)}`
      : "/auth/login";

  return (
    <div className="flex min-h-screen items-center justify-center bg-blue-50 p-4">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-xl bg-white p-6 shadow-lg">
        <h1 className="text-center text-3xl font-bold text-blue-500">
          Rulshop
        </h1>

        <div className="text-center">
          {purpose === "login" && (
            <button
              type="button"
              onClick={() => router.replace(backToLoginUrl)}
              className="text-sm font-semibold text-blue-600 underline cursor-pointer"
            >
              Kembali ke halaman login
            </button>
          )}
        </div>

        <p className="text-center text-sm text-gray-600">
          Masukkan kode 6 angka yang dikirim ke email:
        </p>

        <p className="break-all text-center text-sm font-semibold text-blue-600">
          {!pendingInfo.loaded
            ? "Memuat..."
            : email || "Sesi verifikasi tidak ditemukan"}
        </p>

        <div className="rounded-lg bg-blue-50 p-4 text-center">
          <p className="mb-1 text-sm text-gray-600">
            {remainingTime > 0 ? "OTP berlaku selama" : "Waktu OTP telah habis"}
          </p>

          <p
            className={`text-3xl font-bold tabular-nums ${
              remainingTime <= 20 ? "text-red-600" : "text-blue-600"
            }`}
          >
            {formatTime(remainingTime)}
          </p>

          <p className="mt-1 text-xs text-gray-500">
            {remainingTime > 0
              ? "Masukkan kode sebelum waktu habis."
              : "Kirim ulang untuk mendapatkan kode baru."}
          </p>
        </div>

        <form onSubmit={handleVerify} className="flex flex-col gap-3">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            placeholder="Masukkan 6 angka OTP"
            required
            disabled={isPending || success || remainingTime <= 0}
            className="w-full rounded-md border-2 border-blue-400 p-3 text-center tracking-[0.4em] outline-none focus:border-blue-600 disabled:bg-gray-100"
          />

          <button
            type="submit"
            disabled={isPending || success || !email || remainingTime <= 0}
            className="rounded-md bg-blue-500 p-3 font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-gray-300 cursor-pointer"
          >
            {isPending ? "Memproses..." : "Verifikasi OTP"}
          </button>
        </form>

        {message && (
          <p
            role="status"
            className={`wrap-break-words rounded-md p-3 text-center text-sm ${
              success ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
            }`}
          >
            {message}
          </p>
        )}

        <div className="text-center mt-1">
          <button
            type="button"
            onClick={handleResend}
            disabled={isPending || success || !email || resendCooldown > 0}
            className="text-sm font-semibold text-blue-600 underline disabled:cursor-not-allowed disabled:text-gray-400 cursor-pointer"
          >
            {resendCooldown > 0
              ? `Kirim ulang OTP dalam ${resendCooldown} detik`
              : "Kirim ulang OTP"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center">Memuat halaman verifikasi...</div>
      }
    >
      <VerifyContent />
    </Suspense>
  );
}
