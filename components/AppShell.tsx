"use client";
import Link from "next/link";
import { clearSetup } from "@/lib/setup-session";
import { createContext, useContext, useTransition, type ReactNode } from "react";
import { useToast } from "./ui/Toaster";
import { SprigMark } from "./ui/SprigMark";
import { Loader2, LogOut } from "lucide-react";
import { Glyph } from "./ui/Glyph";
import { PlantFinder } from "./plant/PlantFinder";

import { HeaderRefreshButton } from "@/components/HeaderRefreshButton";
import { clearDeviceOnSignOut } from "@/lib/device-push";
// Render only the signed-in display fields resolved by the server layout.
// A single-owner garden has no account controls or browser session polling.
type Account = { name: string | null; email: string };
const AccountContext = createContext<Account | null>(null);
export function AccountProvider({ account, children }: { account: Account | null; children: ReactNode }) {
  return <AccountContext.Provider value={account}>{children}</AccountContext.Provider>;
}

type ShellProps = {
  children: ReactNode;
  activeTab?: "today" | "garden" | "calendar" | "settings" | "wishlist";
  accountAtTop?: boolean;
  title?: string;
  subtitle?: ReactNode;
  trailing?: ReactNode;
};

const tabs = [
  { key: "today", href: "/", label: "Today", icon: "sun" },
  { key: "garden", href: "/plants", label: "Garden", icon: "garden" },
  { key: "calendar", href: "/calendar", label: "Calendar", icon: "calendar" },
  { key: "wishlist", href: "/plants/wishlist", label: "Wishlist", icon: "heart" },
  { key: "settings", href: "/settings", label: "Settings", icon: "settings" },
] as const;

function Navigation({ activeTab, mobile = false }: Pick<ShellProps, "activeTab"> & { mobile?: boolean }) {
  return (
    <nav
      aria-label="Primary"
      className={mobile ? undefined : "nav"}
      id={mobile ? "bottom" : undefined}
      data-bottom-nav={mobile ? "" : undefined}
    >
      {tabs
        .filter((tab) => tab.key !== (mobile ? "wishlist" : "settings"))
        .map(({ key, href, label, icon }) => (
          <Link
            key={key}
            href={href}
            aria-current={
              (mobile && activeTab === "wishlist" ? "garden" : activeTab) === key ? "page" : undefined
            }
          >
            <Glyph name={icon} />
            {label}
          </Link>
        ))}
    </nav>
  );
}

export function AppShell({ children, activeTab, title, trailing, subtitle, accountAtTop }: ShellProps) {
  const signOut = useSignOut();
  return (
    <>
      <header id="top">
        <div className="shell">
          <Link href="/" aria-label="Sprig home" className="brand">
            <SprigMark />
            Sprig
          </Link>
          <Navigation activeTab={activeTab} />
          <div className="tools">
            <PlantFinder />
            <Link
              href="/settings"
              className="icon desktop"
              aria-label="Settings"
              title="Settings"
              aria-current={activeTab === "settings" ? "page" : undefined}
            >
              <Glyph name="settings" size={22} />
            </Link>
            <Link id="add-plant" href="/plants/new" className="btn" scroll={false}>
              <Glyph name="plus" size={18} />
              Add plant
            </Link>
          </div>
        </div>
      </header>
      <main id="main" className="journal-main" tabIndex={-1}>
        {title && (
          <div className="headline between">
            <div className="min">
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            {trailing}
          </div>
        )}
        {accountAtTop && <AccountControl signOut={signOut} prominent />}
        {children}
        <footer className="sprig-footer">
          <HeaderRefreshButton />
          {!accountAtTop && <AccountControl signOut={signOut} />}
        </footer>
      </main>
      <Navigation mobile activeTab={activeTab} />
    </>
  );
}

// Inform other open tabs without sending any user information.
function announceSignOut() {
  clearSetup();
  try {
    const channel = new BroadcastChannel("sprig-auth");
    channel.postMessage("signed-out");
    channel.close();
  } catch {
    /* Older browsers can use storage events. */
  }
  try {
    localStorage.setItem("sprig-signout", String(Date.now()));
  } catch {
    /* Storage may be blocked. */
  }
}

function useSignOut() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      try {
        const cleared = await clearDeviceOnSignOut();
        const { signOut } = await import("@/lib/auth-client");
        const result = await signOut();
        if (result.error) return toast.error("Could not sign out. Try again.");
        announceSignOut();
        location.replace(cleared ? "/sign-in" : "/sign-in?checkPush=1");
      } catch {
        toast.error("Sign out failed. Check your connection.");
      }
    });
  return { run, pending };
}

type SignOutProps = { signOut: ReturnType<typeof useSignOut>; prominent?: boolean };

function AccountControl({ signOut, prominent = false }: SignOutProps) {
  const user = useContext(AccountContext);
  const { run, pending } = signOut;

  if (!user) return null;

  const display = user.name?.trim() || user.email;

  return (
    <div
      className={`flex min-w-0 items-center gap-3 ${
        prominent ? "mb-5 rounded-(--radius-md) bg-(--color-surface-2) px-3 py-2" : "text-right"
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-(--color-ink) truncate">{display}</p>
        {user.email && display !== user.email && (
          <p className="text-[12px] text-(--color-ink-muted) truncate">{user.email}</p>
        )}
      </div>
      <button
        type="button"
        onClick={run}
        disabled={pending}
        aria-busy={pending}
        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium text-(--color-ink) hover:bg-(--color-surface) active:scale-95 transition disabled:opacity-50 disabled:pointer-events-none"
      >
        {pending ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <LogOut aria-hidden="true" className="size-4" />
        )}
        <span>Sign out</span>
      </button>
    </div>
  );
}
