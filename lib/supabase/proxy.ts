import { createServerClient } from "@supabase/ssr";

import { CASTODIA_PRODUCTS } from "@/config/products";
import {
  NextResponse,
  type NextRequest,
} from "next/server";

type UserRole =
  | "castodia_owner"
  | "castodia_admin"
  | "manager"
  | "support";

const roleHome: Record<UserRole, string> = {
  support: CASTODIA_PRODUCTS.care.supportHome,
  manager: CASTODIA_PRODUCTS.care.managerHome,
  castodia_admin: CASTODIA_PRODUCTS.core.home,
  castodia_owner: CASTODIA_PRODUCTS.core.home,
};

export async function updateSession(request: NextRequest, contentSecurityPolicy?: string) {
  const pathname = request.nextUrl.pathname;
  const matches = (prefix: string) =>
    pathname === prefix || pathname.startsWith(prefix + "/");

  // API handlers verify their own cookie or bearer credentials.
  if (matches("/api")) return NextResponse.next({ request });

  function continueRequest() {
    const headers = new Headers(request.headers);
    // Next.js reads this request header to nonce the scripts it generates.
    if (contentSecurityPolicy) headers.set("Content-Security-Policy", contentSecurityPolicy);
    return NextResponse.next({ request: { headers } });
  }

  let response = continueRequest();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: { secure: process.env.NODE_ENV === "production" },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });

          response = continueRequest();

          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
          for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
        },
      },
    },
  );

  const {
    data: { user: authenticatedUser },
    error: authError,
  } = await supabase.auth.getUser();

  const user = authError ? null : authenticatedUser;
  const isFamilyRoute = matches("/family");
  const isCareSupportRoute = matches("/care/support");
  const isCareManagerRoute = matches("/care/manager");
  const isCoreRoute = matches("/core");
  const isProfessionalRoute =
    isCareSupportRoute || isCareManagerRoute || isCoreRoute;

  function redirect(path: string, error?: string) {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = "";
    if (error) url.searchParams.set("error", error);
    const result = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) result.cookies.set(cookie);
    result.headers.set("Cache-Control", "private, no-store");
    return result;
  }

  if (!user && (isFamilyRoute || isProfessionalRoute)) return redirect("/login");

  if (!user) return response;

  if (isFamilyRoute) {
    const { data: familyRows, error: familyError } = await supabase
      .from("family_users")
      .select("id")
      .eq("auth_user_id", user.id)
      .eq("is_active", true)
      .limit(1);

    if (familyError || !familyRows?.length) {
      await supabase.auth.signOut({ scope: "local" });
      return redirect("/login", "family_access_not_found");
    }

    return response;
  }

  if (!isProfessionalRoute) return response;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) {
    await supabase.auth.signOut({ scope: "local" });
    return redirect("/login", "profile_not_found");
  }

  if (profile.is_active !== true) {
    await supabase.auth.signOut({ scope: "local" });
    return redirect("/login", "account_inactive");
  }

  const role = profile.role as UserRole;
  const isKnownRole =
    role === "support" ||
    role === "manager" ||
    role === "castodia_admin" ||
    role === "castodia_owner";

  if (!isKnownRole) {
    await supabase.auth.signOut({ scope: "local" });
    return redirect("/login", "invalid_role");
  }

  let hasAccess = true;

  if (isCareSupportRoute) {
    hasAccess = role === "support" || role === "manager";
  }

  if (isCareManagerRoute) {
    hasAccess = role === "manager";
  }

  if (isCoreRoute) {
    hasAccess = role === "castodia_admin" || role === "castodia_owner";
  }

  if (!hasAccess) {
    return redirect(roleHome[role]);
  }

  return response;
}
