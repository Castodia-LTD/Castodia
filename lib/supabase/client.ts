import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: { secure: process.env.NODE_ENV === "production" },
      auth: {
        // The reset page exchanges the code itself so it can require a recovery event.
        detectSessionInUrl: (url) => url.pathname !== "/reset-password",
        experimental: {
          passkey: true,
        },
      },
    },
  );
}
