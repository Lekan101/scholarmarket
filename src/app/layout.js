import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { QueryProvider } from "@/providers/QueryProvider";
import { WalletProvider } from "@/providers/WalletProvider";
import { ToastProvider } from "@/providers/ToastProvider";
import { CartProvider } from "@/providers/CartProvider";
import { ComparisonProvider } from "@/providers/ComparisonProvider";
import { TransactionProvider } from "@/providers/TransactionProvider";
import ReducedMotionProvider from "@/components/ReducedMotionProvider";
import MobileBottomNav from "@/components/ui/MobileBottomNav";
import CartDrawer from "@/components/CartDrawer";
import ComparisonMatrix from "@/components/ComparisonMatrix";
import CompareTray from "@/components/CompareTray";
import RouteFocusManager from "@/components/RouteFocusManager";
import SessionExpiredModal from "@/components/SessionExpiredModal";
import { headers } from "next/headers";
import { OfflineStatusBanner, ServiceWorkerRegistration } from "@/components/OfflineSupport";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "ScholarMarket - Decentralized Educational Materials Sharing",
  description: "Share and monetize your educational materials on the blockchain with ScholarMarket",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/logo.png", // general favicon
    shortcut: "/logo.png", // legacy shortcut icon
    apple: "/logo.png", // optional iOS icon (place in public/ if used)
  },
};

const themeInitScript = `
(() => {
  try {
    const storageKey = "scholarmarket-theme";
    const storedTheme = window.localStorage.getItem(storageKey);
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = storedTheme === "light" || storedTheme === "dark"
      ? storedTheme
      : (prefersDark ? "dark" : "light");

    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  } catch (error) {}
})();
`;

export default async function RootLayout({ children }) {
  const nonce = (await headers()).get("x-csp-nonce") || undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-slate-900 focus:shadow-lg"
        >
          Skip to main content
        </a>
        <OfflineStatusBanner />
        <ServiceWorkerRegistration />
        <RouteFocusManager />
        <ReducedMotionProvider>
          <QueryProvider>
            <WalletProvider>
              <ToastProvider>
                <SessionExpiredModal />
                <CartProvider>
                  <ComparisonProvider>
                    <TransactionProvider>
                      {children}
                      <MobileBottomNav />
                      <CartDrawer />
                      <CompareTray />
                      <ComparisonMatrix />
                    </TransactionProvider>
                  </ComparisonProvider>
                </CartProvider>
              </ToastProvider>
            </WalletProvider>
          </QueryProvider>
        </ReducedMotionProvider>
      </body>
    </html>
  );
}
