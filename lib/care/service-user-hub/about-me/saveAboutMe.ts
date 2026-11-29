import type { createClient } from "@/lib/supabase/server";
import type {
  AboutMeFormValues,
  ServiceUserAboutMe,
} from "./types";

export async function saveAboutMe(
  supabase: Awaited<ReturnType<typeof createClient>>,
  actorId: string,
  serviceUserId: string,
  values: AboutMeFormValues
): Promise<ServiceUserAboutMe> {
  const { data, error } = await supabase
    .from("service_user_about_me")
    .upsert(
      {
        ...values,
        service_user_id: serviceUserId,
        updated_by: actorId,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "service_user_id",
      }
    )
    .select("*")
    .single();

  if (error) {
    throw new Error(`Unable to save About Me record: ${error.message}`);
  }

  return data as ServiceUserAboutMe;
}