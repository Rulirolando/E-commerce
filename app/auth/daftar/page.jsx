"use client";

import { useState, useActionState, useEffect, Suspense } from "react";
import { useFormStatus } from "react-dom";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { registerUser /* googleSignIn */ } from "../../action/register";

function generateClientCsrfToken() {
  if (typeof window === "undefined" || !window.crypto?.getRandomValues) {
    return "";
  }
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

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

function SubmitButton({ disabled }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="p-2 bg-blue-400 text-white rounded-md hover:bg-blue-500 disabled:bg-gray-300 disabled:cursor-not-allowed cursor-pointer font-semibold"
    >
      {pending ? "Memproses..." : "Daftar"}
    </button>
  );
}

function DaftarContent() {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedTos, setAgreedTos] = useState(false);
  const [csrfToken] = useState(() => generateClientCsrfToken());
  const searchParams = useSearchParams();

  const rawCallbackUrl = searchParams.get("callbackUrl") || "";
  const fromQuery = parseSafePath(rawCallbackUrl);

  const [storedCallbackUrl] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      const saved = parseSafePath(
        sessionStorage.getItem("sso_callback_url") || "",
      );
      return saved && saved !== "/" ? saved : "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    if (fromQuery && fromQuery !== "/") {
      try {
        sessionStorage.setItem("sso_callback_url", fromQuery);
      } catch {
        // Abaikan error akses storage
      }
    }
  }, [fromQuery]);

  const activeCallbackUrl =
    fromQuery && fromQuery !== "/" ? fromQuery : storedCallbackUrl;

  const [state, formAction] = useActionState(registerUser, null);

  const loginHref = activeCallbackUrl
    ? `/auth/login?callbackUrl=${encodeURIComponent(activeCallbackUrl)}`
    : "/auth/login";

  return (
    <div className="w-full min-h-screen flex justify-center items-center bg-blue-50 p-4">
      <div className="w-80 rounded-lg shadow-lg flex flex-col p-5 bg-white">
        <div className="flex justify-center mb-3">
          <p className="text-blue-400 text-3xl font-bold">Rulshop</p>
        </div>

        {/* GOOGLE REGISTER */}
        {/*       <form action={googleSignIn}>
          {activeCallbackUrl && (
            <input type="hidden" name="callbackUrl" value={activeCallbackUrl} />
          )}
          <button
            type="submit"
            className="px-4 py-2 bg-blue-500 text-white rounded w-full text-sm font-semibold cursor-pointer hover:bg-blue-600"
          >
            Daftar dengan Google
          </button>
        </form> */}

        <p className="text-blue-400 text-xl font-bold mt-4 border-t pt-2 text-center">
          Daftar
        </p>

        {/* PESAN ERROR DARI SERVER */}
        {state?.error && (
          <p className="text-red-500 text-xs bg-red-50 p-2 rounded mt-2 border border-red-200 text-center">
            ⚠️ {state.error}
          </p>
        )}

        {/* REGISTER FORM */}
        <form action={formAction} className="flex flex-col gap-3 mt-4">
          {activeCallbackUrl && (
            <input type="hidden" name="callbackUrl" value={activeCallbackUrl} />
          )}
          <input type="hidden" name="csrfToken" value={csrfToken} />

          <input
            name="username"
            type="text"
            required
            placeholder="Username"
            className="p-2 border-2 border-blue-400 rounded-md text-sm"
          />

          <input
            name="email"
            type="email"
            required
            placeholder="Email"
            className="p-2 border-2 border-blue-400 rounded-md text-sm"
          />

          <div className="relative">
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              autoComplete="new-password"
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

          <div className="text-[11px] text-gray-500 -mt-2 space-y-1">
            <p>Password harus memenuhi ketentuan:</p>
            <ul className="list-disc pl-5">
              <li>Minimal 8 karakter</li>
              <li>Mengandung minimal 1 huruf kecil (a-z)</li>
              <li>Mengandung minimal 1 huruf besar (A-Z)</li>
              <li>Mengandung minimal 1 angka (0-9)</li>
              <li>Mengandung minimal 1 simbol (@, #, $, !, dan lainnya)</li>
            </ul>
          </div>

          <div className="relative">
            <input
              name="confirmPassword"
              type={showConfirmPassword ? "text" : "password"}
              required
              placeholder="Konfirmasi Password"
              className="p-2 border-2 border-blue-400 rounded-md w-full text-sm"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="absolute right-2 top-2 text-xs text-blue-500 cursor-pointer"
            >
              {showConfirmPassword ? "Hide" : "Show"}
            </button>
          </div>

          {/* CHECKBOX TERMS OF SERVICE */}
          <label className="flex items-start gap-2 text-[11px] text-gray-600 cursor-pointer select-none">
            <input
              type="checkbox"
              name="acceptTerms"
              value="true"
              checked={agreedTos}
              onChange={(e) => setAgreedTos(e.target.checked)}
              required
              className="mt-0.5 accent-blue-500 cursor-pointer"
            />
            <span>
              Saya menyetujui{" "}
              <Link
                href="/term"
                target="_blank"
                className="text-blue-500 font-semibold underline"
              >
                Terms of Service
              </Link>{" "}
              dan kebijakan penggunaan Rulshop.
            </span>
          </label>

          <SubmitButton disabled={!agreedTos} />
        </form>

        <p className="text-blue-400 text-sm mt-4 text-center">
          Sudah punya akun?{" "}
          <Link
            href={loginHref}
            className="text-blue-500 font-semibold underline"
          >
            Masuk
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function Daftar() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-h-screen flex justify-center items-center bg-blue-50">
          <p className="text-blue-500 font-medium">Memuat halaman daftar...</p>
        </div>
      }
    >
      <DaftarContent />
    </Suspense>
  );
}
