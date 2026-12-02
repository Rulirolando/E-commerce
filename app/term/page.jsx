import Link from "next/link";

export const metadata = {
  title: "Terms of Service - Rulshop",
  description: "Syarat dan Ketentuan Penggunaan Layanan Rulshop",
};

export default function TermPage() {
  return (
    <div className="min-h-screen bg-blue-50 py-10 px-4">
      <div className="max-w-3xl mx-auto bg-white rounded-xl shadow-md p-6 sm:p-8 space-y-6 text-gray-700">
        <div className="border-b pb-4">
          <p className="text-sm font-semibold text-blue-500">Rulshop</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mt-1">
            Terms of Service (Syarat dan Ketentuan)
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Terakhir diperbarui: Desember 2026
          </p>
        </div>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            1. Penerimaan Ketentuan
          </h2>
          <p>
            Dengan mendaftar, mengakses, atau menggunakan layanan Rulshop, Anda
            menyatakan telah membaca, memahami, dan menyetujui seluruh Syarat
            dan Ketentuan ini. Jika Anda tidak menyetujui bagian mana pun dari
            ketentuan ini, mohon untuk tidak melanjutkan pendaftaran atau
            penggunaan layanan.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            2. Pendaftaran dan Keamanan Akun
          </h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              Anda wajib memberikan informasi yang akurat, benar, dan terbaru
              saat membuat akun (termasuk username, email, dan password yang
              memenuhi standar keamanan).
            </li>
            <li>
              Anda bertanggung jawab penuh atas kerahasiaan password, kode OTP
              (One-Time Password), serta seluruh aktivitas yang terjadi pada
              akun Anda.
            </li>
            <li>
              Jika Anda menerima notifikasi atau email OTP atas upaya login yang
              tidak Anda lakukan, segera gunakan opsi pelaporan{" "}
              <strong>&ldquo;Bukan Saya&rdquo;</strong> dan ganti password Anda.
            </li>
            <li>
              Demi keamanan, sistem dapat membatasi atau mengunci sementara
              percobaan login maupun memblokir kode OTP jika terdeteksi
              percobaan gagal berulang atau aktivitas mencurigakan.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            3. Penggunaan Layanan &amp; Single Sign-On (SSO)
          </h2>
          <p>
            Akun Rulshop dapat digunakan untuk mengakses fitur platform maupun
            layanan atau aplikasi mitra yang terhubung melalui mekanisme
            otorisasi/SSO resmi. Anda setuju untuk tidak menyalahgunakan
            layanan, tidak melakukan manipulasi token/sesi, tidak mencoba
            mengakses data pengguna lain tanpa hak, serta tidak mengganggu
            kestabilan sistem.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            4. Transaksi, Pembayaran, dan Pesanan
          </h2>
          <p>
            Untuk transaksi produk atau layanan yang tersedia di Rulshop, harga,
            ketersediaan stok, dan proses pembayaran mengikuti ketentuan yang
            berlaku pada sistem saat transaksi dilakukan. Pengguna wajib
            menyelesaikan kewajiban pembayaran sesuai metode resmi yang
            disediakan.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            5. Perlindungan Data dan Privasi
          </h2>
          <p>
            Data akun Anda diproses untuk keperluan autentikasi, keamanan
            sistem, dan operasional layanan. Kami menerapkan langkah pengamanan
            teknis yang wajar untuk melindungi informasi pengguna, namun tidak
            ada sistem transmisi atau penyimpanan data elektronik yang
            sepenuhnya bebas risiko.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            6. Pembatasan atau Penghentian Akun
          </h2>
          <p>
            Rulshop berhak menangguhkan atau membatasi akses akun apabila
            ditemukan pelanggaran terhadap Syarat dan Ketentuan ini, indikasi
            penipuan, atau ancaman keamanan terhadap platform dan pengguna lain.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="text-base font-bold text-gray-900">
            7. Perubahan Ketentuan
          </h2>
          <p>
            Syarat dan Ketentuan ini dapat diperbarui sewaktu-waktu sesuai
            kebutuhan operasional dan keamanan layanan. Perubahan akan berlaku
            sejak ditampilkan pada halaman ini.
          </p>
        </section>

        <div className="pt-4 border-t flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link
            href="/auth/daftar"
            className="text-blue-600 font-semibold hover:underline"
          >
            ← Kembali ke Halaman Daftar
          </Link>
          <Link href="/auth/login" className="text-gray-600 hover:underline">
            Halaman Masuk
          </Link>
        </div>
      </div>
    </div>
  );
}
