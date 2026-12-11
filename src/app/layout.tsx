// SPDX-License-Identifier: GPL-3.0-only

import type { Metadata } from "next";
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
  title: "Yeti's Playground",
  description: "Edit, build, and deploy Sui Move packages in the browser.",
};

const themeScript = `(function(){try{var t=localStorage.getItem('yeti-playground-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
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
