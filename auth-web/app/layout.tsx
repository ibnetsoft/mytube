import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "AIR STUDIO",
  description: "AI Automated Video Creation Platform - AIR STUDIO",
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon.png', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: '/img/air_logo.png',
  },
};

import { StdAiChatProvider } from "@/components/StdAiChat";

import { LanguageProvider } from "@/lib/LanguageContext";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={inter.className} suppressHydrationWarning>
        <LanguageProvider>
          <StdAiChatProvider>{children}</StdAiChatProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
