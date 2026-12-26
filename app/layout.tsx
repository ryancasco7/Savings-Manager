import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Asset Manager",
  description: "A private place to manage your banks, e-wallets, assets and loans."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}