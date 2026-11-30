import { beforeEach, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));

import { updateRecoveryPassword, verifyPasswordRecovery } from "@/lib/auth/password-reset";

const user = { id: "fictional-user" };
const unsubscribe = vi.fn();
let callback: (event: string, session: { user: { id: string } }) => void;

beforeEach(() => {
  vi.resetAllMocks();
  auth.onAuthStateChange.mockImplementation((subscriber) => {
    callback = subscriber;
    return { data: { subscription: { unsubscribe } } };
  });
});

test("requires a recovery event from a successful exchange", async () => {
  auth.exchangeCodeForSession.mockImplementation(async () => {
    callback("PASSWORD_RECOVERY", { user });
    return { data: { user }, error: null };
  });
  expect(await verifyPasswordRecovery("fictional-recovery-code")).toBe(user.id);
  expect(unsubscribe).toHaveBeenCalledOnce();
});

test("rejects missing, expired and ordinary sign-in codes", async () => {
  expect(await verifyPasswordRecovery("")).toBeNull();
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { user: null }, error: new Error("expired") });
  expect(await verifyPasswordRecovery("expired-code")).toBeNull();

  auth.exchangeCodeForSession.mockImplementationOnce(async () => {
    callback("SIGNED_IN", { user });
    return { data: { user }, error: null };
  });
  expect(await verifyPasswordRecovery("sign-in-code")).toBeNull();
});

test("requires the verified account and a valid password before updating", async () => {
  auth.getUser.mockResolvedValue({ data: { user: { id: "different-account" } }, error: null });
  await expect(updateRecoveryPassword(user.id, "fixture-password")).rejects.toThrow("recovery session has ended");
  await expect(updateRecoveryPassword(user.id, "short")).rejects.toThrow("8 characters");
  expect(auth.updateUser).not.toHaveBeenCalled();
});

test("updates the verified account and signs out sessions after the password changes", async () => {
  auth.getUser.mockResolvedValue({ data: { user }, error: null });
  auth.updateUser.mockResolvedValue({ data: { user }, error: null });
  await updateRecoveryPassword(user.id, "fixture-password");
  expect(auth.updateUser).toHaveBeenCalledWith({ password: "fixture-password" });
  expect(auth.signOut).toHaveBeenCalledWith({ scope: "global" });
});
