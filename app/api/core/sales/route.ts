import { NextRequest } from "next/server";
import { salesAccess, reply } from "@/lib/core/sales/server";
import { dateOnly, stages } from "@/lib/core/sales/cqc";
export const dynamic="force-dynamic";
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9-]{1,80}$/.test(v);
const clean=(v:unknown,max=2000)=>typeof v==="string"?v.slice(0,max):"";
const search=(v:string|null)=> (v??"").replace(/[%_\\]/g,"").trim().slice(0,200);
export async function GET(request:NextRequest){
  try{
    const a=await salesAccess(request); if("error" in a)return a.error;
    const p=request.nextUrl.searchParams;
    const page=Math.max(0,Math.min(10000,Math.floor(Number(p.get("page"))||0)));
    let q=a.db.from("crm_providers").select("*",{count:"exact"});
    if(p.get("q"))q=q.ilike("search_text","%"+search(p.get("q"))+"%");
    if(p.get("region"))q=q.ilike("regions","%"+search(p.get("region"))+"%");
    if(p.get("type"))q=q.ilike("service_types","%"+search(p.get("type"))+"%");
    if(stages.some(s=>s[0]===p.get("stage")))q=q.eq("stage",p.get("stage"));
    const dateField=p.get("dateKind")==="location"?"latest_location_registration":"registered_on";
    const from=dateOnly(p.get("from")??"");const to=dateOnly(p.get("to")??"");
    if(from)q=q.gte(dateField,from);if(to)q=q.lte(dateField,to);
    if(p.get("follow")==="1")q=q.not("follow_up_on","is",null);
    if(p.get("follow")==="due"){
      const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      q=q.lte("follow_up_on",today);
    }
    const {data,error,count}=await q.order(dateField,{ascending:false,nullsFirst:false}).order("provider_id").range(page*25,page*25+24);
    if(error)return reply({error:"Unable to load CRM records. Verify the dedicated database setup."},503);
    return reply({rows:data,count});
  }catch{return reply({error:"Unable to load CRM."},500);}
}
export async function POST(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const body=await request.json();
    if(!Array.isArray(body.records)||body.records.length<1||body.records.length>25)return reply({error:"Invalid import batch."},400);
    const ids=new Set<string>();
    const records=[];
    for(const r of body.records){
      if(!r||!validId(r.provider_id)||ids.has(r.provider_id)||!clean(r.provider_name).trim()||!Array.isArray(r.locations)||!r.locations.length||r.locations.length>2000)return reply({error:"Invalid or duplicate CQC provider record."},400);
      ids.add(r.provider_id);
      const locations=[];
      for(const l of r.locations){
        if(!l||!validId(l.id))return reply({error:"Invalid CQC location."},400);
        const fields=["name","address","postcode","region","localAuthority","phone","website","serviceTypes","specialisms","activities","rating","reportDate","registrationStatus","beds"] as const;
        locations.push({id:l.id,...Object.fromEntries(fields.map(k=>[k,clean(l[k])])),registeredOn:dateOnly(clean(l.registeredOn))});
      }
      records.push({provider_id:r.provider_id,provider_name:clean(r.provider_name),provider_type:clean(r.provider_type),registered_on:dateOnly(clean(r.registered_on)),latest_location_registration:dateOnly(clean(r.latest_location_registration)),search_text:clean(r.search_text,30000),regions:clean(r.regions,10000),service_types:clean(r.service_types,10000),locations});
    }
    const {error}=await a.db.rpc("crm_import_providers",{records,actor:a.actor});
    return error?reply({error:"Import failed. Previously completed batches are retained."},503):reply({imported:records.length});
  }catch{return reply({error:"Unable to import records."},400);}
}
export async function PATCH(request:NextRequest){
  try{
    const a=await salesAccess(request);if("error" in a)return a.error;
    const b=await request.json();
    if(!validId(b.provider_id)||!Number.isInteger(b.version)||b.version<0||!stages.some(s=>s[0]===b.stage)||typeof b.note!=="string"||b.note.length>4000||!["call","email","letter","demo","other"].includes(b.channel))return reply({error:"Invalid sales update."},400);
    const follow=b.follow_up_on===null?null:dateOnly(clean(b.follow_up_on));
    if(b.follow_up_on!==null&&!follow)return reply({error:"Invalid follow-up date."},400);
    if(b.stage==="follow_up"&&!follow)return reply({error:"Set a follow-up date."},400);
    const {data,error}=await a.db.rpc("crm_record_activity",{pid:b.provider_id,expected_version:b.version,next_stage:b.stage,follow_on:["won","lost","do_not_contact"].includes(b.stage)?null:follow,note_text:b.note.trim(),contact_channel:b.channel,actor:a.actor});
    if(error)return reply({error:"Unable to save activity."},503);
    if(!data)return reply({error:"This record changed. Refresh before saving again."},409);
    return reply({saved:true});
  }catch{return reply({error:"Unable to save activity."},400);}
}
