import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";

export async function requireCareManager() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: NextResponse.json({ error: "Sign in required." }, { status: 401 }) };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("organisation_id, role, is_active")
    .eq("id", user.id)
    .single();

  if (profileError || !profile?.organisation_id ||
      profile.is_active !== true || profile.role !== "manager") {
    return { error: NextResponse.json({ error: "Manager access required." }, { status: 403 }) };
  }

  return { supabase, user, organisationId: profile.organisation_id };
}
