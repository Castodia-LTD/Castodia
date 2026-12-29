import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { salesAccess,reply } from "@/lib/core/sales/server";
import { cqcClient } from "@/lib/core/sales/cqcClient";
import { BACKFILL_MICROBATCH_LIMIT,fetchRegistration } from "@/lib/core/sales/cqcBackfill";
import { cqcId } from "@/lib/core/sales/cqcSync";

export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const {data,error}=await a.db.rpc("crm_cqc_reg_status");
    if(error||!data)return reply({error:"Registration backfill is not configured. Apply the dedicated CRM upgrade first."},503);
    return reply({configured:!!process.env.CASTODIA_CQC_SUBSCRIPTION_KEY,...data});
  }catch{return reply({error:"Unable to check registration backfill."},500);}
}
export async function POST(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const body=await request.json();
    const action=body?.action;
    if(action!=="start"&&action!=="pause"&&action!=="step")return reply({error:"Invalid backfill action."},400);
    const key=process.env.CASTODIA_CQC_SUBSCRIPTION_KEY;
    if(action!=="pause"&&!key)return reply({error:"CQC subscription key is not configured."},503);
    const command=async(action:string,token:string|null,outcomes:unknown[]=[])=>a.db.rpc("crm_cqc_reg_command",{action,token,outcomes});
    if(action==="start"||action==="pause"){
      const {data,error}=await command(action,null);
      return error?reply({error:"Unable to change backfill state."},503):reply(data);
    }
    const token=randomUUID();
    const {data:claim,error:claimError}=await command("claim",token);
    if(claimError||!claim)return reply({error:"Unable to claim registration backfill batch."},503);
    if(claim.status!=="claimed")return reply(claim);
    const ids:unknown=claim.ids;
    if(!Array.isArray(ids)||ids.length===0||ids.length>BACKFILL_MICROBATCH_LIMIT||new Set(ids).size!==ids.length)throw new Error("Invalid backfill claim.");
    const validIds=ids.map(cqcId);
    const client=cqcClient(key!);
    // Each reserved slot is one request. No extra detail/location calls or hidden retries.
    const outcomes=await Promise.all(validIds.map(id=>fetchRegistration(id,client.provider)));
    const {data,error}=await command("finish",token,outcomes);
    if(error||data?.status!=="saved")return reply({error:"Unable to save backfill results. The lease will expire; completed records will not be fetched again."},503);
    return reply(data);
  }catch{return reply({error:"Unable to run registration backfill. Saved progress is retained."},500);}
}
