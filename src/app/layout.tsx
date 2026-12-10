import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai, Poppins } from "next/font/google";
import "./globals.css";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

const notoSansThai = Noto_Sans_Thai({
  subsets: ["thai"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-thai",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BahtFlow — Pay Thai PromptPay QRs with Crypto",
  description:
    "Mobile-first payment app for scanning and paying Thailand PromptPay QR codes with crypto and instant THB settlement.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "BahtFlow",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FAF9F2",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`scroll-smooth ${poppins.variable} ${notoSansThai.variable}`}
    >
      <body
        style={{
          fontFamily:
            "var(--font-poppins), var(--font-noto-thai), ui-sans-serif, system-ui, sans-serif",
        }}
        className="min-h-screen bg-[#FAF9F2] text-[#111111] antialiased selection:bg-[#FFDD00]/40 selection:text-[#111111]"
      >
        {children}
      </body>
    </html>
  );
}
