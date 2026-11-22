import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";

// Satu keluarga font untuk seluruh situs: Poppins (judul, isi, label, angka uang).
// --font-mono dan --font-figures di globals.css menunjuk ke font ini, jadi kode lama tidak perlu diubah.
const sans = Poppins({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: "Nirvia",
  description: "Joint account for shopping by AI agents. Funds are held until the goods are proven shipped.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
