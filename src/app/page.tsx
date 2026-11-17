import Link from "next/link";

export default function Home() {
  return (
    <main className="page">
      <p className="eyebrow">Testnet QoreChain · fUSD bernilai nol</p>
      <h1 className="title">Nirvia: dana ditahan sampai barang terbukti dikirim</h1>
      <p className="lede">
        Rekening bersama untuk belanja oleh AI agent. Pembeli menandatangani batas belanja, merchant menandatangani keranjang,
        dan dana tetap di escrow sampai kirim tercatat. Sengketa diputus oleh kontrak, bukan oleh AI.
      </p>

      <section className="card" aria-labelledby="flow">
        <h2 id="flow">Alurnya</h2>
        <ol className="steps">
          <li>
            <div>
              <strong>Pembeli menetapkan mandat</strong>
              <span className="lede">Plafon, merchant yang diizinkan, dan batas waktu. Ditandatangani ML-DSA-87 di browser.</span>
            </div>
          </li>
          <li>
            <div>
              <strong>Merchant menandatangani keranjang</strong>
              <span className="lede">Harga dan atribut barang. Pembeli memeriksa tanda tangannya sebelum menerima.</span>
            </div>
          </li>
          <li>
            <div>
              <strong>Escrow menahan dana</strong>
              <span className="lede">Dana cair ke merchant setelah kirim tercatat. Kalau tidak kirim, dana kembali ke pembeli.</span>
            </div>
          </li>
        </ol>
      </section>

      <nav className="links" aria-label="Pilih peran">
        <Link className="btn btn-primary" href="/mandate">Saya pembeli: buat mandat</Link>
        <Link className="btn" href="/dashboard">Saya merchant: buka dasbor</Link>
      </nav>

      <p className="notice">
        Ini versi testnet. Tidak ada uang sungguhan. Kunci privat disimpan di browser ini, bukan di server.
      </p>
    </main>
  );
}
