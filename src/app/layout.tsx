import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { DemoBanner } from "@/components/demo-banner";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { StoreBot } from "@/components/store-bot";
import { CartProvider } from "@/lib/cart-context";
import { StoreProvider } from "@/lib/store-context";
import { site } from "@/lib/site";
import { siteUrl } from "@/lib/seo";
import "./globals.css";

const adresse = siteUrl();

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  ...(adresse ? { metadataBase: new URL(`${adresse}/`) } : {}),
  title: {
    default: `${site.name} — ${site.tagline}`,
    template: `%s · ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  authors: [{ name: "Mulume Izuba Oscar" }],
  openGraph: {
    title: `${site.name} — ${site.tagline}`,
    description: site.description,
    locale: "fr_CD",
    type: "website",
    siteName: site.name,
    ...(adresse ? { url: `${adresse}/` } : {}),
  },
  twitter: { card: "summary", title: `${site.name} — ${site.tagline}`, description: site.description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f7fb" },
    { media: "(prefers-color-scheme: dark)", color: "#070b14" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="fr"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh">
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-white"
        >
          Aller au contenu
        </a>
        <StoreProvider>
          <CartProvider>
            <div className="flex min-h-dvh flex-col">
              <SiteHeader />
              <DemoBanner />
              <main id="contenu" className="flex-1 animate-fade-in">
                {children}
              </main>
              <SiteFooter />
              <StoreBot />
            </div>
          </CartProvider>
        </StoreProvider>
      </body>
    </html>
  );
}
