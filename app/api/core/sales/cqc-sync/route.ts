import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { salesAccess,reply } from "@/lib/core/sales/server";
import { cqcClient } from "@/lib/core/sales/cqcClient";
import { advance,isTarget,type Cursor,type SyncUpdate } from "@/lib/core/sales/cqcSync";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const {data,error}=await a.db.from("crm_cqc_sync").select("kind,completed_through,window_start,window_end,page,item_offset,last_success_at");
    if(error)return reply({error:"CQC sync database is not configured."},503);
    return reply({configured:!!process.env.CASTODIA_CQC_SUBSCRIPTION_KEY,feeds:data});
  }catch{return reply({error:"Unable to check sync status."},500);}
}
export async function POST(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const key=process.env.CASTODIA_CQC_SUBSCRIPTION_KEY;if(!key)return reply({error:"CQC subscription key is not configured in server settings."},503);
    const {kind}=await request.json();if(kind!=="provider"&&kind!=="location")return reply({error:"Select a CQC feed."},400);
    const token=randomUUID();const {data:claim,error:claimError}=await a.db.rpc("crm_cqc_claim",{feed:kind,token,actor:a.actor});
    if(claimError)return reply({error:"Unable to start CQC sync. Verify the dedicated CRM schema."},503);
    if(claim.status==="busy")return reply({error:"Another sync batch is running. Try again shortly."},409);
    if(claim.status==="caught_up")return reply({status:"caught_up",processed:0});
    const cursor:Cursor={start:claim.start,end:claim.end,page:claim.page,offset:claim.offset};
    try{
      const client=cqcClient(key);const changes=await client.changes(kind,cursor);
      const updates:SyncUpdate[]=[];const started=Date.now();
      for(const id of changes.ids.slice(cursor.offset,cursor.offset+3)){
        if(updates.length&&Date.now()-started>18000)break;
        if(kind==="provider"){const provider=await client.provider(id);updates.push({provider,location:null,allow_new:isTarget(provider)});}
        else{const l=await client.location(id);const provider=await client.provider(l.providerId);updates.push({provider,location:l.location,allow_new:isTarget(provider,l.location,l.type)});}
      }
      const next=advance(cursor,changes,updates.length);
      const {data,error}=await a.db.rpc("crm_cqc_finish",{feed:kind,token,updates,next_page:next.page,next_offset:next.offset,complete:next.complete,actor:a.actor});
      if(error||data?.status!=="saved")throw new Error("Unable to commit sync batch. Checkpoint retained.");
      return reply({status:next.complete?"window_complete":"more",processed:updates.length,created:data.created,updated:data.updated,skipped:data.skipped,through:next.complete?cursor.end:null});
    }catch(e){
      await a.db.rpc("crm_cqc_release",{feed:kind,token});
      return reply({error:e instanceof Error?e.message:"CQC sync failed. Checkpoint retained."},503);
    }
  }catch{return reply({error:"Unable to run CQC sync."},500);}
}
