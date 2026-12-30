import { FocusVisibility } from "@/components/FocusVisibility";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { ToasterProvider } from "@/components/ui/Toaster";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { GardenTime } from "@/components/GardenTime";
import { PullToRefresh } from "@/components/PullToRefresh";
import { isSingleUser } from "@/lib/mode";
import { AccountProvider } from "@/components/AppShell";
import { getOptionalUserId, getCurrentUser } from "@/lib/tenant";
import { getOrCreateUserSettings } from "@/lib/queries";

const dm = localFont({
  variable: "--dm",
  src: [
    { path: "./fonts/DMSans_400Regular.woff2", weight: "400" },
    { path: "./fonts/DMSans_700Bold.woff2", weight: "700" },
  ],
});
const fraunces = localFont({
  variable: "--fraunces",
  src: [
    { path: "./fonts/Fraunces_400Regular.woff2", weight: "400" },
    { path: "./fonts/Fraunces_400Regular_Italic.woff2", weight: "400", style: "italic" },
    { path: "./fonts/Fraunces_700Bold.woff2", weight: "700" },
  ],
});

// Garden pages read owner-scoped Postgres data at request time.
// Skip static prerendering globally — there's nothing to cache and it would
// fail at build time when no DB exists in the build container.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Sprig", template: "%s · Sprig" },
  description: "Track your plants, care schedules and garden history.",
  applicationName: "Sprig",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Sprig",
    startupImage: ["/apple-touch-icon.png"],
  },
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
    shortcut: ["/favicon-32.png"],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fcfcf8" },
    { media: "(prefers-color-scheme: dark)", color: "#131c17" },
  ],
  width: "device-width",
  initialScale: 1,
  // Pinch-zoom intentionally allowed — WCAG 1.4.4 requires that users be able
  // to zoom up to at least 200%. Locking maximumScale or userScalable is a
  // common accessibility violation.
  viewportFit: "cover",
};

// Explicit themes render on the server. System follows the CSS media query,
// including any OS changes while Sprig is open.
async function resolveThemeMode(userId: string | null): Promise<"system" | "light" | "dark"> {
  // Layout wraps every route, including unauthenticated auth pages — use the
  // optional helper so we never throw here. Default to "system".
  if (!userId) return "system";
  try {
    const s = await getOrCreateUserSettings(userId);
    return s.themeMode ?? "system";
  } catch {
    return "system";
  }
}

export default async function RootLayout({
  children,
  modal,
}: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  const single = isSingleUser();
  const user = single ? null : await getCurrentUser();
  const userId = single ? await getOptionalUserId() : (user?.id ?? null);
  const themeMode = await resolveThemeMode(userId);
  // Set data-theme server-side for explicit choices so the very first paint is
  // correct even before the inline script runs. "system" is left unset so CSS
  // falls back to prefers-color-scheme.
  const serverDataTheme = themeMode === "light" || themeMode === "dark" ? themeMode : undefined;

  return (
    <html lang="en" className={`h-full ${dm.variable} ${fraunces.variable}`} data-theme={serverDataTheme}>
      <body className="min-h-dvh overflow-x-hidden font-sans">
        {/* Skip-to-content link — hidden visually until focused. Lets
            keyboard / screen-reader users jump past the nav into the main
            content. WCAG 2.4.1. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-(--radius-md) focus:bg-(--color-ink) focus:text-(--color-canvas) focus:text-[14px] focus:font-medium focus:shadow-(--shadow-pop)"
        >
          Skip to main content
        </a>
        <ToasterProvider>
          <ConfirmProvider>
            <GardenTime zone={Intl.DateTimeFormat().resolvedOptions().timeZone}>
              <AccountProvider account={user ? { name: user.name, email: user.email } : null}>
                <PullToRefresh>{children}</PullToRefresh>
                {modal}
              </AccountProvider>
            </GardenTime>
          </ConfirmProvider>
        </ToasterProvider>
        <FocusVisibility />
        <ServiceWorkerRegister account={user?.id ?? null} />
      </body>
    </html>
  );
}
