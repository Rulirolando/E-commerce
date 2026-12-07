"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";

function buildSsoCallbackUrl(rawInput) {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) {
    throw new Error("Domain website wajib diisi.");
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^localhost(:\d+)?(\/|$)/i.test(trimmed) ||
        /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  const parsed = new URL(withProtocol);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Protokol harus http:// atau https://");
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (!/\/sso\/callback\.php$/i.test(cleanPath)) {
    parsed.pathname = `${cleanPath}/sso/callback.php`;
  } else {
    parsed.pathname = cleanPath;
  }

  return parsed.toString();
}

function getWebsiteTargetUrl(redirectUri) {
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    const cleanPath = parsed.pathname.replace(/\/sso\/callback\.php\/?$/i, "/");
    return `${parsed.origin}${cleanPath || "/"}`;
  } catch {
    return null;
  }
}

export default function SsoDashboardPage() {
  const [clients, setClients] = useState([]);
  const [isOwnerView, setIsOwnerView] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [search, setSearch] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  // Modal Buat SSO Client
  const [showAddModal, setShowAddModal] = useState(false);
  const [appName, setAppName] = useState("");
  const [domainInput, setDomainInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Modal Edit SSO Client
  const [editingClient, setEditingClient] = useState(null);
  const [editName, setEditName] = useState("");
  const [editDomainsText, setEditDomainsText] = useState("");

  // Secret mentah sekali tampil
  const [latestSecret, setLatestSecret] = useState(null);

  const fetchClientsData = useCallback(async (isCancelled = () => false) => {
    try {
      const res = await fetch("/api/oauth/clients", { cache: "no-store" });
      const data = await res.json();
      if (isCancelled()) return;

      if (!res.ok) {
        setErrorMsg(data.error || "Gagal memuat data website SSO.");
        setClients([]);
        return;
      }
      setClients(Array.isArray(data.clients) ? data.clients : []);
      setIsOwnerView(Boolean(data.isOwnerView));
      setAuthenticated(Boolean(data.authenticated));
    } catch {
      if (!isCancelled()) {
        setErrorMsg("Tidak dapat terhubung ke server.");
      }
    } finally {
      if (!isCancelled()) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      await fetchClientsData(() => cancelled);
    }

    void initLoad();

    return () => {
      cancelled = true;
    };
  }, [fetchClientsData]);

  const filteredClients = clients.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (item.name || "").toLowerCase().includes(q) ||
      (item.clientId || "").toLowerCase().includes(q) ||
      (item.redirectUris || []).some((u) => u.toLowerCase().includes(q))
    );
  });

  async function handleCopy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(""), 2000);
    } catch {
      setCopiedKey("");
    }
  }

  async function handleCreateClient(e) {
    e.preventDefault();
    setFormError("");
    setSubmitting(true);

    try {
      const finalCallbackUrl = buildSsoCallbackUrl(domainInput);

      const res = await fetch("/api/oauth/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: appName,
          redirectUri: finalCallbackUrl,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFormError(data.error || "Gagal membuat SSO Client.");
        return;
      }

      setClients((prev) => [{ ...data.client, canManage: true }, ...prev]);
      setLatestSecret({
        name: data.client.name,
        clientId: data.client.clientId,
        clientSecret: data.clientSecret,
      });
      setAppName("");
      setDomainInput("");
      setShowAddModal(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Format domain tidak valid.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function openEditModal(client) {
    if (!client.canManage) return;
    setEditingClient(client);
    setEditName(client.name || "");
    const plainDomains = (client.redirectUris || []).map(
      (uri) => getWebsiteTargetUrl(uri) || uri,
    );
    setEditDomainsText(plainDomains.join("\n"));
    setFormError("");
  }

  async function handleUpdateClient(e) {
    e.preventDefault();
    if (!editingClient || !editingClient.canManage) return;
    setFormError("");
    setSubmitting(true);

    try {
      const lines = editDomainsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);

      const uris = lines.map((line) => buildSsoCallbackUrl(line));

      const res = await fetch(`/api/oauth/clients/${editingClient.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          redirectUris: uris,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFormError(data.error || "Gagal mengedit SSO Client.");
        return;
      }

      setClients((prev) =>
        prev.map((c) =>
          c.id === editingClient.id
            ? { ...data.client, canManage: c.canManage }
            : c,
        ),
      );
      setEditingClient(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Format domain tidak valid.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRotateSecret(client) {
    if (!client.canManage) return;
    const ok = window.confirm(
      `Buat Client Secret baru untuk "${client.name}"? Secret lama akan langsung tidak berlaku.`,
    );
    if (!ok) return;

    try {
      const res = await fetch(`/api/oauth/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rotateSecret: true }),
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data.error || "Gagal mereset secret.");
        return;
      }

      setLatestSecret({
        name: client.name,
        clientId: client.clientId,
        clientSecret: data.clientSecret,
      });
    } catch {
      setErrorMsg("Terjadi kesalahan jaringan.");
    }
  }

  async function handleDeleteClient(client) {
    if (!client.canManage) return;
    const ok = window.confirm(
      `Hapus website "${client.name}" (${client.clientId})?`,
    );
    if (!ok) return;

    try {
      const res = await fetch(`/api/oauth/clients/${client.id}`, {
        method: "DELETE",
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data.error || "Gagal menghapus SSO Client.");
        return;
      }

      setClients((prev) => prev.filter((c) => c.id !== client.id));
    } catch {
      setErrorMsg("Terjadi kesalahan jaringan.");
    }
  }

  let previewCallback = "";
  try {
    if (domainInput.trim()) {
      previewCallback = buildSsoCallbackUrl(domainInput);
    }
  } catch {
    previewCallback = "";
  }

  return (
    <div className="min-h-screen bg-blue-50 text-slate-800">
      <header className="border-b border-blue-100 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600 font-bold text-white shadow-sm">
              RS
            </div>
            <div>
              <h1 className="text-lg font-bold text-blue-950">
                Rulshop SSO Dashboard
              </h1>
              <p className="text-xs text-slate-500">
                {isOwnerView
                  ? "Mode Pemilik Rulshop — bisa mengelola semua website SSO"
                  : "Semua website SSO ditampilkan; tombol edit hanya aktif untuk website milik sendiri"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {authenticated ? (
              <button
                type="button"
                onClick={() => {
                  setFormError("");
                  setShowAddModal(true);
                }}
                className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                + Buat SSO Client
              </button>
            ) : (
              <Link
                href="/auth/login?callbackUrl=%2Fsso-dashboard"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Masuk dengan Rulshop
              </Link>
            )}
            <Link
              href="/"
              className="rounded-lg border border-blue-200 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              Beranda Rulshop
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
            {errorMsg}
          </div>
        )}

        {latestSecret && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-amber-900">
                  Client Secret untuk &ldquo;{latestSecret.name}&rdquo;
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Salin nilai ini sekarang. Secret hanya ditampilkan sekali.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLatestSecret(null)}
                className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Tutup
              </button>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-white p-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-500">
                    Client ID:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(latestSecret.clientId, "Client ID")
                    }
                    className="cursor-pointer text-[11px] font-semibold text-blue-600 underline"
                  >
                    Salin
                  </button>
                </div>
                <p className="mt-1 break-all font-mono text-slate-900">
                  {latestSecret.clientId}
                </p>
              </div>

              <div className="rounded-lg bg-white p-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-500">
                    Client Secret:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(latestSecret.clientSecret, "Client Secret")
                    }
                    className="cursor-pointer text-[11px] font-semibold text-blue-600 underline"
                  >
                    Salin
                  </button>
                </div>
                <p className="mt-1 break-all font-mono text-slate-900">
                  {latestSecret.clientSecret}
                </p>
              </div>
            </div>
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-blue-100 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Semua Website Terdaftar
            </p>
            <p className="mt-2 text-3xl font-extrabold text-blue-600">
              {clients.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Sumber data: tabel OAuthClient
            </p>
          </div>

          <div className="rounded-xl border border-blue-100 bg-white p-5 shadow-sm sm:col-span-2">
            <label
              htmlFor="searchUri"
              className="block text-xs font-semibold text-slate-600"
            >
              Cari Website, Client ID, atau Direct URL
            </label>
            <input
              id="searchUri"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ketik nama website, cli_..., atau Direct URL..."
              className="mt-2 w-full rounded-lg border border-blue-200 px-3.5 py-2 text-sm outline-none focus:border-blue-500"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-blue-100 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-blue-100 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Website Terdaftar &amp; Direct URL
              </h2>
              <p className="text-xs text-slate-500">
                Semua website tampil; opsi edit/reset/hapus hanya muncul pada
                website milik sendiri.
              </p>
            </div>
            {copiedKey && (
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                Tersalin: {copiedKey}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-blue-50/70 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Website Terdaftar</th>
                  <th className="px-5 py-3">Client ID</th>
                  <th className="px-5 py-3">Direct URL</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-5 py-8 text-center text-sm text-slate-400"
                    >
                      Memuat data OAuthClient...
                    </td>
                  </tr>
                ) : filteredClients.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-5 py-8 text-center text-sm text-slate-400"
                    >
                      Belum ada website SSO yang terdaftar.
                    </td>
                  </tr>
                ) : (
                  filteredClients.map((client) => {
                    const uris = Array.isArray(client.redirectUris)
                      ? client.redirectUris
                      : [];
                    const targetUrl =
                      uris.map(getWebsiteTargetUrl).find(Boolean) || null;
                    const canManage = Boolean(client.canManage);

                    return (
                      <tr key={client.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-4 align-top">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-slate-900">
                              {client.name}
                            </p>
                            {canManage && (
                              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                                Milik Anda
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400">
                            {client.createdAt
                              ? new Date(client.createdAt).toLocaleDateString(
                                  "id-ID",
                                  {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  },
                                )
                              : "-"}
                          </p>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="flex items-center gap-2">
                            <code className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-800">
                              {client.clientId}
                            </code>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(client.clientId, client.name)
                              }
                              className="cursor-pointer rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                            >
                              Salin
                            </button>
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top">
                          {uris.length === 0 ? (
                            <span className="text-xs text-slate-400">-</span>
                          ) : (
                            <div className="space-y-1.5">
                              {uris.map((uri) => (
                                <div
                                  key={uri}
                                  className="flex flex-wrap items-center gap-2 text-xs"
                                >
                                  <span className="break-all font-mono text-blue-700">
                                    {uri}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopy(uri, "Direct URL")
                                    }
                                    className="cursor-pointer rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                                  >
                                    Salin URL
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-4 text-right align-top">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {targetUrl ? (
                              <a
                                href={targetUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                              >
                                Ke Website
                              </a>
                            ) : (
                              <span className="text-xs text-slate-400">
                                URL tidak tersedia
                              </span>
                            )}

                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(client)}
                                  className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRotateSecret(client)}
                                  className="cursor-pointer rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                                >
                                  Reset Secret
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteClient(client)}
                                  className="cursor-pointer rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                                >
                                  Hapus
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Modal Buat SSO Client */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">
              Buat SSO Client Baru
            </h3>
            <form onSubmit={handleCreateClient} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="appName"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Website
                </label>
                <input
                  id="appName"
                  type="text"
                  required
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="Contoh: Warung Sederhana"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="domainInput"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Domain Website (otomatis ditambah /sso/callback.php)
                </label>
                <input
                  id="domainInput"
                  type="text"
                  required
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="Contoh: http://localhost/warung-secure atau domainku.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                />
                {previewCallback && (
                  <p className="mt-1.5 break-all font-mono text-[11px] text-blue-700">
                    Hasil: {previewCallback}
                  </p>
                )}
              </div>

              {formError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-600">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowAddModal(false)}
                  className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                >
                  {submitting ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit SSO Client */}
      {editingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">
              Edit SSO Client
            </h3>
            <p className="mt-1 font-mono text-xs text-slate-500">
              {editingClient.clientId}
            </p>

            <form onSubmit={handleUpdateClient} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="editName"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Website
                </label>
                <input
                  id="editName"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="editDomains"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Domain Website (satu domain per baris, otomatis ditambah
                  /sso/callback.php)
                </label>
                <textarea
                  id="editDomains"
                  rows={4}
                  required
                  value={editDomainsText}
                  onChange={(e) => setEditDomainsText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-blue-500"
                />
              </div>

              {formError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-600">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setEditingClient(null)}
                  className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                >
                  {submitting ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
