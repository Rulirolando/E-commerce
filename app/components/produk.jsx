"use client";
import Image from "next/image";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";

export default function ShowProduk({ produkSelected }) {
  // console.log("produkSelected:", produkSelected);
  const router = useRouter();
  const { data: session } = useSession();
  const currentUser = session;
  const [selectedImage, setSelectedImage] = useState("");
  const [mounted, setMounted] = useState(false);

  const targetProductId = produkSelected?.id;

  function capitalizeFirst(text) {
    if (!text) return "";
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function handleDetailNavigation() {
    if (
      currentUser?.user?.id &&
      currentUser.user.id === produkSelected?.ownerId
    ) {
      alert("Anda adalah pemilik produk ini.");
    }

    if (targetProductId) {
      router.push(`/produk/${targetProductId}`);
    }
  }

  useEffect(() => {
    try {
      if (produkSelected && produkSelected.variations?.length > 0) {
        setSelectedImage(produkSelected.variations[0]?.images?.[0]?.img || "");
      }
    } catch {
      setSelectedImage("");
    } finally {
      setMounted(true);
    }
  }, [produkSelected]);

  if (!mounted) {
    return (
      <div className="p-6 dark:bg-slate-900 h-screen transition-colors">
        <h1 className="text-2xl font-bold mb-4 dark:text-white">
          🛒 Detail Produk
        </h1>
        <p className="text-gray-600 dark:text-gray-400">Memuat...</p>
      </div>
    );
  }

  const idImg =
    produkSelected && selectedImage
      ? produkSelected.variations?.find((p) =>
          p.images?.[0]?.img?.includes(selectedImage),
        )
      : null;

  return (
    <div
      className={`max-md:hidden bg-blue-100 rounded-2xl p-4 transition-all duration-500 ease-in-out transform ${
        produkSelected
          ? "translate-x-0 opacity-100 col-span-1"
          : "translate-x-full opacity-0"
      } flex flex-col w-full h-screen overflow-auto items-center shadow-md sticky top-0 dark:bg-slate-900`}
    >
      {produkSelected ? (
        <>
          <div className="relative aspect-4/3 w-full">
            <Image
              src={
                selectedImage ||
                produkSelected.variations?.[0]?.images?.[0]?.img ||
                ""
              }
              alt={produkSelected.nama || "Produk"}
              fill
              loading="eager"
              sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
              className="object-contain rounded-2xl"
            />
          </div>

          {/* Gambar kecil variasi */}
          <div className="flex justify-start gap-2 mt-2">
            {produkSelected.variations?.map((p, index) => (
              <Image
                key={p.id || index}
                src={p.images?.[0]?.img || ""}
                alt={produkSelected.nama || "Variasi"}
                width={50}
                height={50}
                loading="eager"
                onClick={() => setSelectedImage(p.images?.[0]?.img)}
                className={`object-contain rounded-2xl cursor-pointer w-16 h-16 border-2 ${
                  selectedImage === p.images?.[0]?.img
                    ? "border-blue-500"
                    : "border-transparent dark:border-slate-700"
                }`}
              />
            ))}
          </div>

          {/* Ukuran */}
          <div className="flex justify-start items-center w-full mt-4 flex-wrap">
            <span className="font-semibold text-sm mr-2 dark:text-white">
              Ukuran:
              <span className="bg-blue-300 text-blue-900 px-3 mx-1 rounded-full text-sm font-medium dark:bg-blue-900 dark:text-blue-100">
                {idImg
                  ? idImg.sizes?.flatMap((p) => p.size).join(" | ")
                  : produkSelected.variations?.[0]?.sizes
                      ?.flatMap((p) => p.size)
                      .join(" | ") || "-"}
              </span>
            </span>
          </div>

          {/* Warna */}
          <div className="flex justify-start items-center w-full mt-4 flex-wrap">
            <span className="font-semibold text-sm mr-2 dark:text-white">
              Warna:
              <span className="bg-blue-300 text-blue-900 px-3 mx-1 rounded-full text-sm font-medium dark:bg-blue-900 dark:text-blue-100">
                {idImg
                  ? idImg.warna
                  : produkSelected.variations?.[0]?.warna || "-"}
              </span>
            </span>
          </div>

          {/* Stok */}
          <div className="flex justify-start items-center w-full mt-4 flex-wrap">
            <span className="font-semibold text-sm mr-2 dark:text-white">
              Stok:
              <span className="bg-blue-300 text-blue-900 px-3 mx-1 rounded-full text-sm font-medium dark:bg-blue-900 dark:text-blue-100">
                {idImg
                  ? idImg.stok
                  : (produkSelected.variations?.[0]?.stok ?? 0)}
              </span>
            </span>
          </div>

          <h2 className="text-lg font-semibold mt-2 dark:text-white">
            {capitalizeFirst(produkSelected.nama)}
          </h2>

          <div className="flex justify-between w-full items-center mt-2 mb-4">
            <p className="text-blue-800 font-bold dark:text-blue-400">
              Rp{" "}
              {idImg
                ? idImg.harga?.toLocaleString("id-ID")
                : produkSelected.variations?.[0]?.harga?.toLocaleString(
                    "id-ID",
                  ) || 0}
            </p>

            <button
              onClick={handleDetailNavigation}
              className="bg-blue-900 text-white p-2 rounded-lg hover:bg-blue-700 transition-all duration-200 cursor-pointer dark:bg-blue-700 dark:hover:bg-blue-600"
            >
              Lihat detail
            </button>
          </div>

          <p className="mt-4 text-justify text-gray-500 dark:text-gray-300">
            {produkSelected.deskripsi}
          </p>
        </>
      ) : (
        <p className="text-gray-500 dark:text-gray-400">
          Pilih produk untuk melihat detail
        </p>
      )}
    </div>
  );
}
