import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/auth/SignUpForm";
import { enabledSocialProviders } from "@/lib/social";
import { isSingleUser } from "@/lib/mode";

export const metadata={title:"Create account"};

export default function SignUpPage() {
  // No accounts in single-user mode (the self-host default).
  if (isSingleUser()) redirect("/");
  // Computed server-side so only OAuth providers actually configured on this
  // deployment render a button (none → clean email + password form).
  return <SignUpForm socials={enabledSocialProviders()} />;
}
