import type { Metadata } from "next";
import { Dela_Gothic_One, Zen_Kaku_Gothic_New } from "next/font/google";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import "./globals.css";

const display = Dela_Gothic_One({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-dela",
  display: "swap",
});

const body = Zen_Kaku_Gothic_New({
  weight: ["400", "500", "700", "900"],
  subsets: ["latin"],
  variable: "--font-zen",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:3000"),
  title: {
    default: "バクパク | 看板の注記を、停める前に。",
    template: "%s | バクパク",
  },
  description:
    "コインパーキングの看板注記を転記し、上限が適用されない条件を試算する情報提供サービスです。",
  applicationName: "バクパク",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
  openGraph: {
    title: "バクパク | 看板の注記を、停める前に。",
    description: "看板の注記を転記し、上限が適用されない条件を事前に試算します。",
    locale: "ja_JP",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className={`${display.variable} ${body.variable} h-full antialiased`}>
      <head>
        {/* 地図の背景タイルの配信元へ、先に接続を張っておく（初回表示の待ちを減らす）。 */}
        <link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />
      </head>
      <body className="flex min-h-full flex-col bg-asphalt font-sans text-paper">
        <div className="hazard-bar" aria-hidden="true" />
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
