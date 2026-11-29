import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertSafeEnvironment, client, makeOrg, makeServiceUser, makeUser, signIn,
  TEST_ANON_KEY, TEST_SERVICE_ROLE_KEY,
} from "./test-helpers";

const bucket = "staff-photos";
const organisations: string[] = [];
const identities: string[] = [];
const uploadedPaths: string[] = [];
let admin: SupabaseClient | undefined;
let manager: SupabaseClient;
let support: SupabaseClient;
let otherManager: SupabaseClient;
let managerId: string;
let supportId: string;
let personId: string;

beforeAll(async () => {
  assertSafeEnvironment();
  admin = client(TEST_SERVICE_ROLE_KEY!);
  organisations.push(await makeOrg(admin, "Rota and Photos A"));
  organisations.push(await makeOrg(admin, "Rota and Photos B"));
  const managerIdentity = await makeUser(admin, organisations[0], "manager", "photo-manager-a");
  identities.push(managerIdentity.id);
  const supportIdentity = await makeUser(admin, organisations[0], "support", "photo-support-a");
  identities.push(supportIdentity.id);
  const otherIdentity = await makeUser(admin, organisations[1], "manager", "photo-manager-b");
  identities.push(otherIdentity.id);
  managerId = managerIdentity.id;
  supportId = supportIdentity.id;
  [manager, support, otherManager] = await Promise.all([
    signIn(managerIdentity), signIn(supportIdentity), signIn(otherIdentity),
  ]);
  personId = await makeServiceUser(admin, organisations[0], "Rota fixture");
}, 30_000);

afterAll(async () => {
  if (!admin) return;
  if (uploadedPaths.length) await admin.storage.from(bucket).remove(uploadedPaths);
  if (personId) await admin.from("service_users").delete().eq("id", personId);
  for (const id of identities) {
    await admin.from("profiles").delete().eq("id", id);
    await admin.auth.admin.deleteUser(id);
  }
  if (organisations.length) await admin.from("organisations").delete().in("id", organisations);
}, 30_000);

test("support can see only their assigned shifts and loses access when inactive", async () => {
  const { data: shifts, error } = await manager.from("rota_shifts").insert(
    ["09:00", "13:00"].map((start_time) => ({
      organisation_id: organisations[0], service_user_id: personId, shift_date: "2099-01-01",
      start_time, end_time: start_time === "09:00" ? "10:00" : "14:00",
      created_by_user_id: managerId, updated_by_user_id: managerId,
    })),
  ).select("id");
  expect(error).toBeNull();
  expect(shifts).toHaveLength(2);
  const [assigned, unassigned] = shifts!;
  expect((await manager.from("rota_shift_assignments").insert({
    organisation_id: organisations[0], shift_id: assigned.id, staff_user_id: supportId,
    created_by_user_id: managerId,
  })).error).toBeNull();

  const ids = [assigned.id, unassigned.id];
  const result = await support.from("rota_shifts").select("id").in("id", ids);
  expect(result.error).toBeNull();
  expect(result.data).toEqual([{ id: assigned.id }]);
  const other = await otherManager.from("rota_shifts").select("id").in("id", ids);
  expect(other.error).toBeNull();
  expect(other.data).toEqual([]);

  expect((await admin!.from("profiles").update({ is_active: false }).eq("id", supportId)).error).toBeNull();
  try {
    const inactive = await support.from("rota_shifts").select("id").in("id", ids);
    expect(inactive.error).toBeNull();
    expect(inactive.data).toEqual([]);
  } finally {
    expect((await admin!.from("profiles").update({ is_active: true }).eq("id", supportId)).error).toBeNull();
  }
});

test("private staff photos can be uploaded, signed, replaced and removed by authorised users", async () => {
  const path = managerId + "/profile-" + randomUUID() + ".png";
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7ioAAAAASUVORK5CYII=",
    "base64",
  );
  const storage = manager.storage.from(bucket);
  expect((await admin!.storage.getBucket(bucket)).data?.public).toBe(false);
  uploadedPaths.push(path);
  expect((await storage.upload(path, image, { contentType: "image/png", cacheControl: "0" })).error).toBeNull();

  const signed = await support.storage.from(bucket).createSignedUrl(path, 60);
  expect(signed.error).toBeNull();
  expect((await fetch(signed.data!.signedUrl)).ok).toBe(true);
  expect((await otherManager.storage.from(bucket).createSignedUrl(path, 60)).data).toBeNull();
  expect((await client(TEST_ANON_KEY!).storage.from(bucket).createSignedUrl(path, 60)).data).toBeNull();
  const { data: { publicUrl } } = storage.getPublicUrl(path);
  expect((await fetch(publicUrl)).ok).toBe(false);

  expect((await storage.update(path, image, { contentType: "image/png", cacheControl: "0" })).error).toBeNull();
  expect((await storage.remove([path])).error).toBeNull();
  expect((await storage.createSignedUrl(path, 60)).data).toBeNull();
}, 30_000);
