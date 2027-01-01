"use client";
import { useState, useEffect, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { clearSetup } from "@/lib/setup-session";
import { signIn, signUp } from "@/lib/auth-client";
import { returnPath } from "@/lib/return-path";
import { useHydrated } from "@/lib/use-hydrated";
import type { SocialProvider } from "@/lib/social";
import { Card, CardBody } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Field";
import { SprigWordmark } from "@/components/ui/SprigMark";
import { Button } from "@/components/ui/Button";

export function SignInForm({ socials }: { socials: SocialProvider[] }) {
  return <AccountForm socials={socials} />;
}

export function AccountForm({ socials, create = false }: { socials: SocialProvider[]; create?: boolean }) {
  useEffect(clearSetup, []);
  const params = useSearchParams();
  const target = returnPath(params.get("redirect"));
  const [active, setActive] = useState<SocialProvider | "email" | null>(null);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const hydrated = useHydrated();
  const busy = !hydrated || active !== null;
  const fields = [
    ...(create ? [{ id: "name", label: "Name", type: "text", complete: "name" }] : []),
    { id: "email", label: "Email", type: "email", complete: "email" },
    {
      id: "password",
      label: "Password",
      type: "password",
      complete: create ? "new-password" : "current-password",
    },
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setShowPassword(false);
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const errors: Record<string, string> = {};
    if (create && !name) errors.name = "Enter your name.";
    if (!email || !(form.elements.namedItem("email") as HTMLInputElement).validity.valid)
      errors.email = "Enter a valid email address.";
    if (!password || (create && password.length < 8))
      errors.password = create ? "Use at least 8 characters." : "Enter your password.";
    setInvalid(errors);
    setError("");
    if (Object.keys(errors).length) {
      (form.elements.namedItem(Object.keys(errors)[0]) as HTMLInputElement).focus();
      return;
    }
    setActive("email");
    try {
      const result = create
        ? await signUp.email({ name, email, password })
        : await signIn.email({ email, password });
      if (result.error) {
        setError(
          result.error.status === 429
            ? "Too many attempts. Wait a moment and try again."
            : create
              ? "Could not create this account. Check your details or try signing in."
              : "Check your email and password and try again.",
        );
        setActive(null);
        requestAnimationFrame(() => form.querySelector<HTMLInputElement>("#email")?.focus());
        return;
      }
      // Discard the previous account's in-memory router cache and drafts.
      location.replace(target);
    } catch {
      setError("Could not connect. Check your connection and try again.");
      setActive(null);
    }
  }
  async function social(provider: SocialProvider) {
    if (busy) return;
    setError("");
    setActive(provider);
    try {
      const result = await signIn.social({ provider, callbackURL: target });
      if (!result.error && result.data?.url) return;
    } catch {
      /* keep the form and safe input */
    }
    setError(labelFor(provider) + " sign-in is unavailable. Retry or use email.");
    setActive(null);
  }

  const alternate = create ? "/sign-in" : "/sign-up";
  return (
    <main id="main" tabIndex={-1} className="entry-page auth-page">
      <div className="entry-form">
        <div className="entry-heading">
          <SprigWordmark />
          <h1 className="entry-title">{create ? "Create an account" : "Welcome back"}</h1>
          <p className="entry-detail">
            {create ? "Start a garden of your own." : "Sign in to tend your garden."}
          </p>
        </div>
        {params.get("checkPush") === "1" && (
          <p role="alert" className="mb-3 text-sm">
            Signed out. Push removal could not be confirmed. Block notifications for this site before sharing
            this device.
          </p>
        )}
        <Card>
          <CardBody className="space-y-4">
            {/* Even a native form submission must never put credentials in the URL. */}
            <form method="post" onSubmit={submit} noValidate aria-busy={busy} className="space-y-3">
              <noscript>Enable JavaScript to use your Sprig account.</noscript>
              {fields.map(({ id, label, type, complete }) => (
                <div key={id}>
                  <div className="between">
                    <Label htmlFor={id}>{label}</Label>
                    {id === "password" && (
                      <button
                        type="button"
                        disabled={busy}
                        className="link"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-controls={id}
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    )}
                  </div>
                  <Input
                    id={id}
                    type={id === "password" && showPassword ? "text" : type}
                    name={id}
                    required
                    autoComplete={complete}
                    disabled={busy}
                    autoCapitalize={id === "name" ? "words" : "none"}
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={!!invalid[id]}
                    aria-describedby={invalid[id] ? id + "-error" : undefined}
                    onChange={() => {
                      setError("");
                      setInvalid((old) => ({ ...old, [id]: "" }));
                    }}
                  />
                  {invalid[id] && (
                    <p id={id + "-error"} className="mt-1 text-sm text-(--color-warn-600)">
                      {invalid[id]}
                    </p>
                  )}
                </div>
              ))}
              <p role="alert" className="text-sm text-(--color-warn-600)">
                {error}
              </p>
              <Button type="submit" size="lg" className="w-full" loading={active === "email"} disabled={busy}>
                {create ? "Create account" : "Sign in"}
              </Button>
            </form>
            <SocialButtons
              socials={socials}
              busy={busy}
              active={active === "email" ? null : active}
              onPick={social}
            />
          </CardBody>
        </Card>
        <p className="mt-5 text-center text-sm">
          {create ? "Already have an account?" : "New to Sprig?"}{" "}
          <Link
            className="font-medium underline"
            href={alternate + (target === "/" ? "" : "?redirect=" + encodeURIComponent(target))}
          >
            {create ? "Sign in" : "Create account"}
          </Link>
        </p>
      </div>
    </main>
  );
}

function labelFor(provider: SocialProvider) {
  return provider === "github" ? "GitHub" : "Google";
}

// Renders ONLY the social providers configured on this deployment. With none
// configured (the default self-host case) the whole block is omitted, so users
// see a clean email + password form with no dead buttons.
function SocialButtons({
  socials,
  busy,
  active,
  onPick,
}: {
  socials: SocialProvider[];
  busy: boolean;
  active: null | SocialProvider;
  onPick: (provider: SocialProvider) => void;
}) {
  if (socials.length === 0) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-(--color-border)" />
        <span className="text-[12px] text-(--color-ink-subtle)">or</span>
        <span className="h-px flex-1 bg-(--color-border)" />
      </div>
      <div className={socials.length > 1 ? "grid grid-cols-2 gap-2" : "grid gap-2"}>
        {socials.map((provider) => (
          <Button
            key={provider}
            type="button"
            variant="secondary"
            size="md"
            className="w-full"
            loading={active === provider}
            disabled={busy}
            onClick={() => onPick(provider)}
          >
            {labelFor(provider)}
          </Button>
        ))}
      </div>
    </div>
  );
}
