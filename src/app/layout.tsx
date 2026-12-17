// SPDX-License-Identifier: GPL-3.0-only

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans, Geist_Mono, Inter_Tight } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import Providers from "@/components/Providers";
import "./globals.css";

const display = Inter_Tight({
  variable: "--font-display-family",
  subsets: ["latin"],
});

const sans = DM_Sans({
  variable: "--font-body-family",
  subsets: ["latin"],
});

const mono = Geist_Mono({
  variable: "--font-mono-family",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://yp.cybwithflourish.tech"),
  title: "Yeti's Playground",
  description: "Browser IDE for the Sui stack - Write, test, and ship Move contracts and Sui dApps straight from your browser.",
  openGraph: {
    title: "Yeti's Playground",
    description: "Browser IDE for the Sui stack - Write, test, and ship Move contracts and Sui dApps straight from your browser.",
    url: "https://yp.cybwithflourish.tech",
    siteName: "Yeti's Playground",
    type: "website",
    images: [
      {
        url: "/yetis-playground-horizontal-navy-text-3000w.png",
        alt: "Yeti's Playground",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Yeti's Playground",
    description: "Browser IDE for the Sui stack - Write, test, and ship Move contracts and Sui dApps straight from your browser.",
    images: ["/yetis-playground-horizontal-navy-text-3000w.png"],
  },
};

const themeScript = `(function(){try{var t=localStorage.getItem('yeti-playground-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
}
