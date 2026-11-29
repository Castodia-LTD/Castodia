import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bearerClient: vi.fn(),
  cookieClient: vi.fn(),
  getUser: vi.fn(),
  profile: vi.fn(),
  person: vi.fn(),
  scope: vi.fn(),
  saveAboutMe: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.bearerClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.cookieClient }));
vi.mock("@/lib/care/service-user-hub/about-me/saveAboutMe", () => ({
  saveAboutMe: mocks.saveAboutMe,
}));

import { PUT } from "@/app/api/care/service-users/[id]/about-me/route";
import { requireCoreUser } from "@/lib/core/auth/requireCoreUser";

const personId = "10000000-0000-0000-0000-000000000041";
const organisationId = "org-fixture";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fixture-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture-service");
  mocks.getUser.mockResolvedValue({ data: { user: { id: "actor-fixture" } } });
  mocks.profile.mockResolvedValue({ data: { role: "manager", is_active: true, organisation_id: organisationId } });
  mocks.person.mockResolvedValue({ data: { id: personId } });
  const from = (table: string) => ({
    select: () => {
      const query = {
        eq: (column: string, value: string) => {
          if (table === "service_users") mocks.scope(column, value);
          return query;
        },
        single: mocks.profile,
        maybeSingle: mocks.person,
      };
      return query;
    },
  });
  const client = { auth: { getUser: mocks.getUser }, from };
  mocks.bearerClient.mockReturnValue(client);
  mocks.cookieClient.mockResolvedValue(client);
});

afterEach(() => vi.unstubAllEnvs());

function aboutMe(body: object = { preferred_name: "Fixture" }) {
  return PUT(new Request("https://castodia.test/api/care/service-users/" + personId + "/about-me", {
    method: "PUT",
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: personId }) });
}

test("About Me denies unauthenticated requests", async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null } });
  expect((await aboutMe()).status).toBe(401);
  expect(mocks.saveAboutMe).not.toHaveBeenCalled();
});

test.each([["support", true], ["manager", false]])(
  "About Me rejects role %s with active state %s",
  async (role, is_active) => {
    mocks.profile.mockResolvedValue({ data: { role, is_active, organisation_id: organisationId } });
    expect((await aboutMe()).status).toBe(403);
    expect(mocks.person).not.toHaveBeenCalled();
  },
);

test("About Me scopes the person lookup to the manager's organisation", async () => {
  mocks.person.mockResolvedValue({ data: null });
  expect((await aboutMe()).status).toBe(404);
  expect(mocks.scope).toHaveBeenNthCalledWith(1, "id", personId);
  expect(mocks.scope).toHaveBeenNthCalledWith(2, "organisation_id", organisationId);
  expect(mocks.saveAboutMe).not.toHaveBeenCalled();
});

test("About Me validates fields and applies authenticated attribution", async () => {
  expect((await aboutMe({ service_user_id: personId })).status).toBe(400);
  expect(mocks.saveAboutMe).not.toHaveBeenCalled();
  expect((await aboutMe()).status).toBe(200);
  expect(mocks.saveAboutMe).toHaveBeenCalledWith(
    expect.anything(), "actor-fixture", personId, { preferred_name: "Fixture" },
  );
});

test.each([
  ["castodia_owner", true, true],
  ["castodia_owner", false, false],
  ["castodia_admin", true, false],
  ["manager", true, false],
  ["support", true, false],
])("owner-only API checks %s with active state %s", async (role, is_active, allowed) => {
  mocks.profile.mockResolvedValue({ data: { role, is_active } });
  const request = new NextRequest("https://castodia.test/api/core/users", {
    headers: { Authorization: "Bearer fixture-token" },
  });
  const result = await requireCoreUser(request, true);
  expect(result.error?.status).toBe(allowed ? undefined : 403);
});

test("owner-only API requires a verified bearer session", async () => {
  const request = new NextRequest("https://castodia.test/api/core/users");
  expect((await requireCoreUser(request, true)).error?.status).toBe(401);
  expect(mocks.bearerClient).not.toHaveBeenCalled();
});
