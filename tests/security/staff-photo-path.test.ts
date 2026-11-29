import { afterEach, expect, test, vi } from "vitest";
import { staffPhotoPath } from "@/lib/care/storage/staffPhotoPath";

const photo = "staff-one/profile-1700.jpg";
const origin = "https://castodia-fixture.supabase.co";
const publicPath = "/storage/v1/object/public/staff-photos/";

afterEach(() => vi.unstubAllEnvs());

test("accepts the owner's stored object path and previously stored project URL", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", origin);
  expect(staffPhotoPath(photo, "staff-one")).toBe(photo);
  expect(staffPhotoPath(origin + publicPath + photo, "staff-one")).toBe(photo);
});

test.each([
  [photo, "staff-two"],
  ["staff-one/../profile-1700.jpg", "staff-one"],
  ["staff-one/profile-1700.svg", "staff-one"],
  ["https://example.test" + publicPath + photo, "staff-one"],
  [origin + publicPath + "staff-one%2F..%2Fprofile-1700.jpg", "staff-one"],
])("rejects invalid stored photo references", (value, staffId) => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", origin);
  expect(staffPhotoPath(value, staffId)).toBeNull();
});
