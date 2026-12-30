import { AccountForm } from "./SignInForm";
import type { SocialProvider } from "@/lib/social";

export function SignUpForm({ socials }: { socials: SocialProvider[] }) {
  return <AccountForm socials={socials} create />;
}
