import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requireCoreUser } from "@/lib/core/auth/requireCoreUser";
import { NextRequest, NextResponse } from "next/server";
export function reply(body: unknown, status=200) {
  return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
}
export async function salesAccess(request: NextRequest) {
  const access=await requireCoreUser(request,true);
  if ("error" in access) return {error:access.error};
  const allowed=process.env.CASTODIA_CRM_ALLOWED_USER_IDS?.split(",").map(s=>s.trim())??[];
  if(!allowed.includes(access.user.id)) return {error:reply({error:"Sales CRM access has not been granted to this account."},403)};
  // Shared mode intentionally uses the same project but only the dedicated CRM schema.
  // Both modes require explicit project pinning and never query care tables for sales.
  const shared=process.env.CASTODIA_CRM_MODE==="shared";
  const care=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const careKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url=shared?care:process.env.CASTODIA_CRM_SUPABASE_URL;
  const key=shared?careKey:process.env.CASTODIA_CRM_SUPABASE_SERVICE_ROLE_KEY;
  const ref=process.env.CASTODIA_CRM_PROJECT_REF;
  const careRefs=(process.env.CASTODIA_CRM_CARE_PROJECT_REFS??"").split(",").map(v=>v.trim()).filter(Boolean);
  if(!url||!key||!care||!ref||careRefs.length<2||!careRefs.every(v=>/^[a-z0-9]{20}$/.test(v))||!/^[a-z0-9]{20}$/.test(ref)||url.replace(/\/$/,"")!=="https://"+ref+".supabase.co"||(shared?(!careRefs.includes(ref)||url!==care):careRefs.includes(ref)||new URL(care).hostname===new URL(url).hostname||key===careKey))
    return {error:reply({error:"CRM database is not explicitly configured for this environment."},503)};
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).schema("crm");
  return {db,actor:access.user.id};
}
