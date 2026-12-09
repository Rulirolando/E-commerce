"use client";

//import { signIn } from "next-auth/react";
import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

const LOCK_STORAGE_PREFIX = "rulshop_login_lock_";

function parseSafePath(raw) {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      typeof window !== "undefined" &&
      parsed.origin === window.location.origin
    ) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
    }
  } catch {
    // Abaikan jika bukan URL valid
  }

  return "";
}

function getRemainingLockSeconds(email) {
  if (typeof window === "undefined") return 0;
  const key = `${LOCK_STORAGE_PREFIX}${(email || "default").trim().toLowerCase()}`;
  const savedUntil = Number(sessionStorage.getItem(key) || "0");
  if (savedUntil > Date.now()) {
    return Math.ceil((savedUntil - Date.now()) / 1000);
  }
  return 0;
}

function LoginFormContent() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);
  const [savedCallbackUrl, setSavedCallbackUrl] = useState("");

  const rawCallbackUrl = searchParams.get("callbackUrl") || "";
  const isTabReplaced = searchParams.get("reason") === "tab_replaced";
  const fromQuery = parseSafePath(rawCallbackUrl);

  const activeCallbackUrl =
    fromQuery && fromQuery !== "/"
      ? fromQuery
      : savedCallbackUrl && savedCallbackUrl !== "/"
        ? savedCallbackUrl
        : "/";

  const daftarHref =
    activeCallbackUrl && activeCallbackUrl !== "/"
      ? `/auth/daftar?callbackUrl=${encodeURIComponent(activeCallbackUrl)}`
      : "/auth/daftar";

  // Sinkronisasi callbackUrl ke sessionStorage (external system)
  useEffect(() => {
    if (fromQuery && fromQuery !== "/") {
      sessionStorage.setItem("sso_callback_url", fromQuery);
      return;
    }

    const fromStorage = parseSafePath(
      sessionStorage.getItem("sso_callback_url") || "",
    );
    if (
      fromStorage &&
      fromStorage !== "/" &&
      fromStorage !== savedCallbackUrl
    ) {
      const timer = setTimeout(() => {
        setSavedCallbackUrl(fromStorage);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [fromQuery, savedCallbackUrl]);

  // Countdown lockSeconds berjalan di dalam callback interval
  useEffect(() => {
    if (lockSeconds <= 0) return;

    const timer = setInterval(() => {
      setLockSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [lockSeconds]);

  const handleEmailChange = (e) => {
    const nextEmail = e.target.value;
    setEmailInput(nextEmail);
    setLockSeconds(getRemainingLockSeconds(nextEmail));
  };

  const handleCredentialsLogin = async (e) => {
    e.preventDefault();
    if (lockSeconds > 0) return;

    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const email = String(formData.get("email") || "")
      .trim()
      .toLowerCase();
    const password = String(formData.get("password") || "");

    const currentCallback =
      parseSafePath(rawCallbackUrl) ||
      parseSafePath(sessionStorage.getItem("sso_callback_url") || "") ||
      activeCallbackUrl ||
      "/";

    sessionStorage.setItem("temp_pass", password);
    if (currentCallback && currentCallback !== "/") {
      sessionStorage.setItem("sso_callback_url", currentCallback);
    }

    try {
      const res = await fetch("/api/auth/send-login-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Email atau password salah.");
        sessionStorage.removeItem("temp_pass");

        if (data.locked) {
          const seconds = Number(data.remainingSeconds) || 120;
          setLockSeconds(seconds);
          const key = `${LOCK_STORAGE_PREFIX}${email || "default"}`;
          sessionStorage.setItem(key, String(Date.now() + seconds * 1000));
        }
      } else {
        const key = `${LOCK_STORAGE_PREFIX}${email || "default"}`;
        sessionStorage.removeItem(key);

        const verifyParams = new URLSearchParams({
          email,
          purpose: "login",
        });
        if (currentCallback && currentCallback !== "/") {
          verifyParams.set("callbackUrl", currentCallback);
        }

        router.push(`/auth/verify?${verifyParams.toString()}`);
      }
    } catch {
      setError("Terjadi kesalahan sistem");
    } finally {
      setLoading(false);
    }
  };

  /*  const handleGoogleLogin = async () => {
    const currentCallback =
      parseSafePath(rawCallbackUrl) ||
      parseSafePath(sessionStorage.getItem("sso_callback_url") || "") ||
      activeCallbackUrl ||
      "/";

    if (currentCallback && currentCallback !== "/") {
      sessionStorage.setItem("sso_callback_url", currentCallback);
    }
    await signIn("google", { callbackUrl: currentCallback });
  }; */

  const formatCountdown = (secs) => {
    const minutes = Math.floor(secs / 60);
    const seconds = secs % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  };

  return (
    <div className="w-full h-screen flex justify-center items-center bg-blue-50">
      <div className="w-80 rounded-lg shadow-lg flex flex-col p-6 bg-white">
        <div className="flex justify-center">
          <p className="text-blue-400 text-3xl font-bold">Rulshop</p>
        </div>

        <p className="text-blue-400 text-xl font-bold mt-4">Masuk</p>

        {isTabReplaced && !error && (
          <div className="bg-amber-50 text-amber-700 text-xs p-3 rounded-lg my-2 border border-amber-200 text-center font-medium">
            Halaman yang sama dibuka di tab lain, sehingga tab ini dialihkan ke
            halaman login.
          </div>
        )}

        {error && (
          <div className="bg-red-50 text-red-500 text-xs p-3 rounded-lg my-2 border border-red-100 text-center font-medium">
            ⚠️ {error}
          </div>
        )}

        {lockSeconds > 0 && (
          <div className="bg-amber-50 text-amber-700 text-xs p-2.5 rounded-lg my-1 border border-amber-200 text-center font-semibold">
            ⏳ Percobaan login dibatasi. Tunggu {formatCountdown(lockSeconds)}{" "}
            sebelum mencoba lagi.
          </div>
        )}

        <form
          onSubmit={handleCredentialsLogin}
          className="flex flex-col gap-3 mt-4"
        >
          <input
            name="email"
            type="email"
            required
            value={emailInput}
            onChange={handleEmailChange}
            placeholder="Email"
            className="p-2 border-2 border-blue-400 rounded-md text-sm"
          />

          <div className="relative">
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              required
              placeholder="Password"
              className="p-2 border-2 border-blue-400 rounded-md w-full text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-2 top-2 text-xs text-blue-500 cursor-pointer"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>

          <div className="flex justify-end">
            <Link
              href="/auth/forgot-password"
              className="text-[11px] text-blue-500 hover:underline font-medium"
            >
              Lupa Password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={loading || lockSeconds > 0}
            className="p-2 bg-blue-400 text-white rounded-md hover:bg-blue-500 disabled:bg-gray-300 font-semibold cursor-pointer"
          >
            {loading
              ? "Mengirim OTP..."
              : lockSeconds > 0
                ? `Tunggu ${formatCountdown(lockSeconds)}`
                : "Masuk"}
          </button>
        </form>

        {/*  <div className="my-4 text-center text-sm text-gray-400">atau</div>

        <button
          onClick={handleGoogleLogin}
          type="button"
          className="p-2 border border-blue-400 rounded-md text-blue-500 hover:bg-blue-50 w-full text-sm font-semibold cursor-pointer"
        >
          Masuk dengan Google
        </button>
 */}
        <p className="text-blue-400 text-sm mt-4 text-center">
          Belum punya akun?{" "}
          <Link
            href={daftarHref}
            className="text-blue-500 font-semibold underline"
          >
            Daftar
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full h-screen flex justify-center items-center bg-blue-50">
          <p className="text-blue-500 font-medium">Memuat halaman login...</p>
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
