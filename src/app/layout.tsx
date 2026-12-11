import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "HDC 43 Files Dashboard",
  description: "Phitsanulok Provincial Public Health Office",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      {/* suppressHydrationWarning: browser extension บางตัวแก้ attribute ของ <body> (เช่น style) ก่อน React โหลด */}
      <body className={inter.className} suppressHydrationWarning>
        {children}
        <Script src="https://unpkg.com/@phosphor-icons/web" strategy="lazyOnload" />
      </body>
    </html>
  );
}
