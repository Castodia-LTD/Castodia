import { NextRequest, NextResponse } from "next/server";
import { requireCoreUser } from "@/lib/core/auth/requireCoreUser";
import { getDatabaseHealth } from "@/lib/core/health/server";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  try {
    const access = await requireCoreUser(request);
    if ("error" in access && access.error) {
      access.error.headers.set("Cache-Control", headers["Cache-Control"]);
      return access.error;
    }
    return NextResponse.json({ checks: await getDatabaseHealth() }, { headers });
  } catch {
    return NextResponse.json({ error: "Unable to load database health." }, { status: 503, headers });
  }
}
