import type { Metadata, Viewport } from "next";
import { Jersey_10, Poppins, Syne } from "next/font/google";
import "./globals.css";

// Syne: headings and body. Jersey 10: secondary text and all green text. Poppins: large money figures.
const sans = Syne({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });
const mono = Jersey_10({ variable: "--font-mono", subsets: ["latin"], weight: ["400"] });
const figures = Poppins({ variable: "--font-figures", subsets: ["latin"], weight: ["600", "700"] });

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
    <html lang="en" className={`${sans.variable} ${mono.variable} ${figures.variable}`}>
      <body>{children}</body>
    </html>
  );
}
