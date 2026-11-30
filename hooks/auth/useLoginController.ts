"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
  authenticateCastodiaUser,
  authenticateCastodiaWithPasskey,
  registerCastodiaPasskey,
  type LoginProduct,
} from "@/lib/auth/login";
import { requestPasswordReset } from "@/lib/auth/password-reset";

type Options = {
  product?: LoginProduct;
  enableQuickSignIn?: boolean;
};

function quickSignInKey(product: LoginProduct) {
  return `castodia.quick-sign-in.${product}`;
}

function browserSupportsPasskeys() {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined"
  );
}

export function useLoginController({
  product = "auto",
  enableQuickSignIn = false,
}: Options = {}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [quickSigningIn, setQuickSigningIn] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [quickSignInEnabled, setQuickSignInEnabled] = useState(false);

  const quickSignInStorageKey = useMemo(
    () => quickSignInKey(product),
    [product],
  );

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      const enabled =
        enableQuickSignIn &&
        browserSupportsPasskeys() &&
        window.localStorage.getItem(quickSignInStorageKey) === "enabled";

      setQuickSignInEnabled(enabled);
    });

    return () => {
      cancelled = true;
    };
  }, [enableQuickSignIn, quickSignInStorageKey]);

  async function offerQuickSignIn() {
    if (!enableQuickSignIn || !browserSupportsPasskeys()) return;
    if (window.localStorage.getItem(quickSignInStorageKey) === "enabled") return;

    const accepted = window.confirm(
      "Use Face ID or Touch ID for faster sign-in next time? Only enable this on a device you trust and do not share with other staff.",
    );

    if (!accepted) return;

    try {
      await registerCastodiaPasskey();
      window.localStorage.setItem(quickSignInStorageKey, "enabled");
      setQuickSignInEnabled(true);
    } catch (error) {
      // Quick sign-in is optional. A cancelled or unavailable biometric prompt
      // must never prevent a successful password sign-in.
      console.warn("Quick sign-in setup was not completed:", error);
    }
  }

  async function login() {
    if (loggingIn || quickSigningIn) return;
    setLoggingIn(true);
    try {
      const result = await authenticateCastodiaUser(email, password, product);
      await offerQuickSignIn();
      setPassword("");
      router.replace(result.destination);
      router.refresh();
    } catch (error) {
      console.error("Login failed:", error);
      alert(error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setLoggingIn(false);
    }
  }

  async function quickSignIn() {
    if (loggingIn || quickSigningIn) return;
    setQuickSigningIn(true);
    try {
      const result = await authenticateCastodiaWithPasskey(product);
      router.replace(result.destination);
      router.refresh();
    } catch (error) {
      console.error("Quick sign-in failed:", error);
      alert(
        "Face ID / Touch ID sign-in could not be completed. You can still sign in with your password.",
      );
    } finally {
      setQuickSigningIn(false);
    }
  }

  async function forgotPassword(
    report: (message: { text: string; error: boolean }) => void = ({ text }) => alert(text),
  ) {
    if (sendingReset) return;
    if (!/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
      report({ text: "Enter your Castodia email address above, then request a reset link.", error: true });
      return;
    }
    setSendingReset(true);
    try {
      await requestPasswordReset(email, `${window.location.origin}/reset-password`);
      report({
        text: "If the address matches a Castodia account, we’ll email a reset link. Check your inbox and junk folder, then open the link in this browser.",
        error: false,
      });
    } catch (error) {
      console.error("Password reset failed:", error);
      report({ text: "Couldn’t request a reset link. Check your connection and try again in a few minutes.", error: true });
    } finally {
      setSendingReset(false);
    }
  }

  return {
    email,
    password,
    loggingIn,
    quickSigningIn,
    quickSignInEnabled,
    sendingReset,
    setEmail,
    setPassword,
    login,
    quickSignIn,
    forgotPassword,
  };
}
