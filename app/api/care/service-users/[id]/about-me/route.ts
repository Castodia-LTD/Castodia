import { NextResponse } from "next/server";

import { requireCareManager } from "@/lib/care/auth/requireCareManager";
import { saveAboutMe } from "@/lib/care/service-user-hub/about-me/saveAboutMe";
import {
  emptyAboutMeFormValues,
  type AboutMeFormValues,
} from "@/lib/care/service-user-hub/about-me/types";

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const access = await requireCareManager();
    if (access.error) return access.error;
    const { supabase, user, organisationId } = access;

    const { id: serviceUserId } = await context.params;
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(serviceUserId)) {
      return NextResponse.json({ error: "Invalid service user ID." }, { status: 400 });
    }

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid About Me information." }, { status: 400 });
    }

    const fields = Object.entries(body);
    if (fields.length === 0 || fields.some(([key, value]) => {
      if (!Object.hasOwn(emptyAboutMeFormValues, key)) return true;
      const expected = emptyAboutMeFormValues[key as keyof AboutMeFormValues];
      return Array.isArray(expected)
        ? !Array.isArray(value) || value.some((item) => typeof item !== "string")
        : typeof value !== "string";
    })) {
      return NextResponse.json({ error: "Invalid About Me fields." }, { status: 400 });
    }

    const { data: person, error } = await supabase
      .from("service_users")
      .select("id")
      .eq("id", serviceUserId)
      .eq("organisation_id", organisationId)
      .maybeSingle();

    if (error) throw error;
    if (!person) {
      return NextResponse.json({ error: "Service user not found." }, { status: 404 });
    }

    const savedRecord = await saveAboutMe(
      supabase,
      user.id,
      serviceUserId,
      body as AboutMeFormValues,
    );
    return NextResponse.json({ data: savedRecord }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Unable to save About Me information." }, { status: 500 });
  }
}
