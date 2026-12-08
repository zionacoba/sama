import { createSupabaseServerClient } from "@/lib/supabase-server";
import { InstallBanner } from "./install-banner";

// Server wrapper for pages anyone can visit (homepage, /trips list): checks the
// session on the server and renders nothing for logged-out visitors, so the
// install banner never reaches their HTML at all.
export async function SignedInInstallBanner({ className }: { className?: string }) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;
  return <InstallBanner className={className} />;
}
