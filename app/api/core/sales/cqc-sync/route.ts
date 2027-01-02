import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { salesAccess,reply } from "@/lib/core/sales/server";
import { cqcClient,CqcHttpError } from "@/lib/core/sales/cqcClient";
import { advance,unfilteredSyncUpdate,type Cursor,type SyncUpdate } from "@/lib/core/sales/cqcSync";
export const dynamic="force-dynamic";
export const maxDuration=60;

const BACKFILL_BATCH=20;
const BACKFILL_BUDGET_MS=35000;
type RegistrationResult={id:string;registeredOn:string|null;status:"dated"|"date_unavailable"|"not_found";registrationStatus?:string};

async function refreshRegistrationDates(db:NonNullable<Awaited<ReturnType<typeof salesAccess>>["db"]>,token:string,key:string,limit:number){
  const {data:ids,error}=await db.rpc("crm_cqc_registration_candidates",{token,batch_size:limit});
  if(error||!Array.isArray(ids))return reply({error:"Unable to select registration-date records."},503);
  if(!ids.length)return reply({status:"caught_up",processed:0,dated:0,unavailable:0});
  const client=cqcClient(key);
  const results:RegistrationResult[]=[];
  const started=Date.now();
  let failure:string|null=null;
  for(const id of ids){
    if(results.length&&Date.now()-started>BACKFILL_BUDGET_MS)break;
    try{
      const provider=await client.provider(id);
      results.push({id,registeredOn:provider.registeredOn,status:provider.registeredOn?"dated":"date_unavailable",registrationStatus:provider.status});
    }catch(e){
      if(e instanceof CqcHttpError&&e.status===404){
        results.push({id,registeredOn:null,status:"not_found"});
        continue;
      }
      failure=e instanceof Error?e.message:"CQC registration lookup failed.";
      break;
    }
  }
  if(results.length){
    const {error:saveError}=await db.rpc("crm_cqc_registration_save",{token,results});
    if(saveError)return reply({error:"Unable to save registration dates. Retry to resume."},503);
  }
  if(failure)return reply({error:failure+" Previously completed lookups are retained."},503);
  return reply({status:"more",processed:results.length,dated:results.filter(r=>r.status==="dated").length,unavailable:results.filter(r=>r.status!=="dated").length});
}

export async function GET(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const [{data,error},coverage]=await Promise.all([
      a.db.from("crm_cqc_sync").select("kind,completed_through,window_start,window_end,page,item_offset,last_success_at"),
      a.db.rpc("crm_cqc_registration_coverage")
    ]);
    if(error||coverage.error)return reply({error:"CQC sync database is not configured."},503);
    return reply({configured:!!process.env.CASTODIA_CQC_SUBSCRIPTION_KEY,feeds:data,registration:coverage.data});
  }catch{return reply({error:"Unable to check sync status."},500);}
}
export async function POST(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const key=process.env.CASTODIA_CQC_SUBSCRIPTION_KEY;if(!key)return reply({error:"CQC subscription key is not configured in server settings."},503);
    const {kind,limit=BACKFILL_BATCH}=await request.json();
    if(kind!=="provider"&&kind!=="location"&&kind!=="registration")return reply({error:"Select a CQC feed."},400);
    if(kind==="registration"&&(!Number.isInteger(limit)||limit<1||limit>BACKFILL_BATCH))return reply({error:"Invalid registration batch size."},400);
    const token=randomUUID();
    const {data:locked,error:lockError}=await a.db.rpc("crm_cqc_api_claim",{token});
    if(lockError)return reply({error:"Unable to start CQC sync. Verify the dedicated CRM schema."},503);
    if(!locked)return reply({error:"Another CQC batch is running. Try again shortly."},409);
    try{
      if(kind==="registration")return await refreshRegistrationDates(a.db,token,key,limit);
      const {data:claim,error:claimError}=await a.db.rpc("crm_cqc_claim",{feed:kind,token,actor:a.actor});
      if(claimError)return reply({error:"Unable to start CQC sync. Verify the dedicated CRM schema."},503);
      if(claim.status==="busy")return reply({error:"Another sync batch is running. Try again shortly."},409);
      if(claim.status==="caught_up")return reply({status:"caught_up",processed:0});
      const cursor:Cursor={start:claim.start,end:claim.end,page:claim.page,offset:claim.offset};
      try{
        const client=cqcClient(key);const changes=await client.changes(kind,cursor);
        const updates:SyncUpdate[]=[];const started=Date.now();
        for(const id of changes.ids.slice(cursor.offset,cursor.offset+3)){
          if(updates.length&&Date.now()-started>18000)break;
          if(kind==="provider"){const provider=await client.provider(id);updates.push(unfilteredSyncUpdate(provider));}
          else{const l=await client.location(id);const provider=await client.provider(l.providerId);updates.push(unfilteredSyncUpdate(provider,l.location));}
        }
        const next=advance(cursor,changes,updates.length);
        const {data,error}=await a.db.rpc("crm_cqc_finish",{feed:kind,token,updates,next_page:next.page,next_offset:next.offset,complete:next.complete,actor:a.actor});
        if(error||data?.status!=="saved")throw new Error("Unable to commit sync batch. Checkpoint retained.");
        return reply({status:next.complete?"window_complete":"more",processed:updates.length,created:data.created,updated:data.updated,skipped:data.skipped,through:next.complete?cursor.end:null});
      }catch(e){
        await a.db.rpc("crm_cqc_release",{feed:kind,token});
        return reply({error:e instanceof Error?e.message:"CQC sync failed. Checkpoint retained."},503);
      }
    }finally{
      await a.db.rpc("crm_cqc_api_release",{token});
    }
  }catch{return reply({error:"Unable to run CQC sync."},500);}
}
