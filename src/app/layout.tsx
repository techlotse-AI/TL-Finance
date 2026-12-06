import type { Metadata } from "next";
import { connection } from "next/server";

import { AppShell } from "@/components/app-shell";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "TL Finance",
    template: "%s · TL Finance",
  },
  description: "Privacy-focused household finance planning.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page is rendered per request: the Content-Security-Policy nonce set
  // in `src/proxy.ts` can only be applied to scripts at request time.
  await connection();
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
