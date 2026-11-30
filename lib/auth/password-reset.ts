import { createClient } from "@/lib/supabase/client";

export async function requestPasswordReset(
  email: string,
  redirectUrl: string,
): Promise<void> {
  const trimmedEmail =
    email.trim().toLowerCase();

  if (!trimmedEmail) {
    throw new Error(
      "Enter your email address before requesting a password reset.",
    );
  }

  const supabase = createClient();

  const { error } =
    await supabase.auth.resetPasswordForEmail(
      trimmedEmail,
      {
        redirectTo: redirectUrl,
      },
    );

  if (error) {
    throw new Error(error.message);
  }
}

export async function verifyPasswordRecovery(code: string): Promise<string | null> {
  if (!code) return null;

  const { auth } = createClient();
  let recoveryUserId: string | null = null;
  const { data: { subscription } } = auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") recoveryUserId = session?.user.id ?? null;
  });
  try {
    const { data, error } = await auth.exchangeCodeForSession(code);
    return !error && data.user?.id === recoveryUserId ? recoveryUserId : null;
  } finally {
    subscription.unsubscribe();
  }
}

export async function updateRecoveryPassword(recoveryUserId: string, password: string) {
  if (password.length < 8) throw new Error("Use at least 8 characters.");

  const { auth } = createClient();
  const { data, error } = await auth.getUser();
  if (error || data.user?.id !== recoveryUserId) {
    throw new Error("Your recovery session has ended. Request a new password reset link.");
  }

  const result = await auth.updateUser({ password });
  if (result.error || !result.data.user) {
    throw new Error("Castodia could not save the new password. Try again or request a new reset link.");
  }

  await auth.signOut({ scope: "global" });
}
