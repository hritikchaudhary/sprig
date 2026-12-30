import { redirect } from "next/navigation";
import { SignInForm } from "@/components/auth/SignInForm";
import { enabledSocialProviders } from "@/lib/social";
import { isSingleUser } from "@/lib/mode";

export const metadata={title:"Sign in"};

export default function SignInPage() {
  // No login in single-user mode (the self-host default) — there's nothing to
  // sign into; send people to the app.
  if (isSingleUser()) redirect("/");
  // Computed server-side so only OAuth providers actually configured on this
  // deployment render a button (none → clean email + password form).
  return <SignInForm socials={enabledSocialProviders()} />;
}
