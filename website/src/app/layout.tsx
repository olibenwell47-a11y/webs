import type { Metadata } from "next";
import {
  Bricolage_Grotesque,
  Cormorant_Garamond,
  Fraunces,
  JetBrains_Mono,
  Space_Grotesk,
  Syne,
} from "next/font/google";

import { AdConsentBanner, AdConsentProvider } from "@/components/ad-consent";

import "./globals.css";

const display = Space_Grotesk({
  variable: "--font-display",
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const syne = Syne({
  variable: "--font-syne",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Spotify Video Queue Sync",
  description:
    "Public-facing site for a Spotify and YouTube sync app, with the authenticated playback experience isolated behind login.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${display.variable} ${mono.variable} ${bricolage.variable} ${fraunces.variable} ${cormorant.variable} ${syne.variable} antialiased`}
      >
        <AdConsentProvider>
          {children}
          <AdConsentBanner />
        </AdConsentProvider>
      </body>
    </html>
  );
}
