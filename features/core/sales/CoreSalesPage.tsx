"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import { CastodiaPageShell } from "@/components/castodia";
import { supabase } from "@/lib/supabase";
import { cqcLocationUrl,cqcProviderUrl,importDirectory,safeWebsite,stages,leadSources,registrationPeriods,type LeadSource,type Prospect,type CqcProvider,type Stage } from "@/lib/core/sales/cqc";

const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-teal-600";
const button="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50";
const panel="rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
async function api(method:string,query="",body?:unknown,endpoint="/api/core/sales"){
  const {data}=await supabase.auth.getSession();
  if(!data.session)throw new Error("Sign in again to access Sales.");
  const res=await fetch(endpoint+query,{method,cache:"no-store",headers:{Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
  const json=await res.json();
  if(!res.ok)throw new SalesRequestError(json.error??"CRM request failed.",json.duplicate);
  return json;
}
class SalesRequestError extends Error {
  constructor(message:string,public duplicate?:{status:string;provider_id?:string;name?:string}){super(message);}
}
const message=(e:unknown)=>e instanceof Error?e.message:"Request failed.";
function Label({name,children}:{name:string;children:React.ReactNode}){
  return <label className="block space-y-1 text-sm font-medium text-slate-700"><span>{name}</span>{children}</label>;
}
function StageBadge({stage}:{stage:Stage}){
  const s=stages.find(s=>s[0]===stage)??stages[0];
  return <span className={"inline-block rounded-full border px-2.5 py-1 text-xs font-semibold "+s[2]}>{s[1]}</span>;
}
function LeadForm({p,onDone,onOpen}:{p?:Prospect;onDone:(id:string)=>void;onOpen:(id:string)=>void}){
  const [form,setForm]=useState({
    provider_name:p?.provider_name??"", lead_source:p?.lead_source??"manual" as LeadSource, source_url:p?.source_url??"",
    manager_name:p?.manager_name??"",manager_source_url:p?.manager_source_url??"",contact_name:p?.contact_name??"",contact_role:p?.contact_role??"",business_email:p?.business_email??"",business_phone:p?.business_phone??"",
    business_website:p?.business_website??"",business_address:p?.business_address??"",business_postcode:p?.business_postcode??"",
    business_region:p?.business_region??"",business_service_type:p?.business_service_type??"",
    annual:String((p?.estimated_annual_value_pence??300000)/100),cqc_provider_id:p?.cqc_provider_id??"",
    stage:p?.stage??"new" as Stage,follow_up_on:p?.follow_up_on??"",note:""
  });
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [duplicate,setDuplicate]=useState<SalesRequestError["duplicate"]>();
  const [override,setOverride]=useState(false);
  const change=(k:keyof typeof form,v:string)=>{setForm(s=>({...s,[k]:v}));if(k==="provider_name"||k==="cqc_provider_id"){setDuplicate(undefined);setOverride(false);}};
  const field=(k:keyof typeof form,label:string,max=250,type="text")=><Label name={label}><input className={input} type={type} maxLength={max} value={form[k]} required={k==="provider_name"} onChange={e=>change(k,e.target.value)}/></Label>;
  async function save(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError("");
    try{
      const lead={...form,estimated_annual_value_pence:Math.round(Number(form.annual)*100)};
      const res=p?await api("PATCH","",{operation:"update_lead",provider_id:p.provider_id,version:p.version,lead}):await api("POST","",{operation:"create_lead",lead,allow_name_duplicate:override});
      onDone(p?.provider_id??res.provider_id);
      if(!p){setForm(s=>({...s,provider_name:"",source_url:"",manager_name:"",manager_source_url:"",contact_name:"",contact_role:"",business_email:"",business_phone:"",business_website:"",business_address:"",business_postcode:"",business_region:"",business_service_type:"",cqc_provider_id:"",annual:"3000",lead_source:"manual",stage:"new",follow_up_on:"",note:""}));setDuplicate(undefined);setOverride(false);}
    }catch(e){setError(message(e));if(e instanceof SalesRequestError)setDuplicate(e.duplicate);}finally{setBusy(false);}
  }
  return <form onSubmit={save} className="mt-3 space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      {field("provider_name","Company name",250)}
      <Label name="Lead source"><select className={input} value={form.lead_source} onChange={e=>change("lead_source",e.target.value)}>{leadSources.filter(s=>p||s[0]!=="cqc").map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></Label>
      {field("manager_name","Registered / service manager",200)}
      {field("manager_source_url","Manager source URL (if known)",1000)}
      {field("contact_name","Business contact name",200)}
      {field("contact_role","Job title",200)}
      {field("business_email","Business email",254,"email")}
      {field("business_phone","Business telephone",100,"tel")}
      {field("business_website","Company website",1000)}
      {field("source_url","Research or referral source URL",1000)}
      {field("business_address","Business address",500)}
      {field("business_postcode","Postcode",30)}
      {field("business_region","Region / country",200)}
      {field("business_service_type","Care type / sector",250)}
      <Label name="Estimated annual contract value (£)"><input className={input} type="number" min="0" max="1000000" step="0.01" required value={form.annual} onChange={e=>change("annual",e.target.value)}/></Label>
      {!p&&field("cqc_provider_id","CQC provider ID (if known)",80)}
      {!p&&<><Label name="Sales stage"><select className={input} value={form.stage} onChange={e=>{change("stage",e.target.value);if(["won","lost","do_not_contact"].includes(e.target.value))change("follow_up_on","");}}>{stages.map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></Label><Label name="Follow-up date"><input className={input} type="date" value={form.follow_up_on} disabled={["won","lost","do_not_contact"].includes(form.stage)} required={form.stage==="follow_up"} onChange={e=>change("follow_up_on",e.target.value)}/></Label></>}
    </div>
    {!p&&<Label name="Initial notes"><textarea className={input} rows={3} maxLength={4000} value={form.note} onChange={e=>change("note",e.target.value)} placeholder="Why this company may be a fit, and the next action."/></Label>}
    <p className="text-xs text-slate-600">Store relevant company and professional contact information only. Never include care records or private personal information.</p>
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {duplicate?.provider_id&&<button type="button" className={outline} onClick={()=>onOpen(duplicate.provider_id!)}>Open matching lead</button>}
    {duplicate?.status==="name_duplicate"&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={override} onChange={e=>setOverride(e.target.checked)}/>I confirm this is a different company with a similar name or shared business contact.</label>}
    <button className={button} disabled={busy||duplicate?.status==="cqc_duplicate"||(duplicate?.status==="name_duplicate"&&!override)}>{busy?"Saving…":p?"Save company details":"Create lead"}</button>
  </form>;
}
function LinkCqc({p,onSaved}:{p:Prospect;onSaved:()=>void}){
  const [id,setId]=useState("");const [error,setError]=useState("");const [confirm,setConfirm]=useState(false);const [needsConfirmation,setNeedsConfirmation]=useState(false);const [busy,setBusy]=useState(false);
  async function link(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");
    try{await api("PATCH","",{operation:"link_cqc",provider_id:p.provider_id,version:p.version,cqc_provider_id:id,confirm_merge:confirm});onSaved();}
    catch(e){setError(message(e));setNeedsConfirmation(e instanceof SalesRequestError&&e.duplicate?.status==="confirmation_required");}finally{setBusy(false);}
  }
  return <details className="rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">Link a CQC provider</summary><form onSubmit={link} className="mt-3 space-y-3">
    <Label name="Verified CQC provider ID"><input className={input} value={id} required maxLength={80} onChange={e=>{setId(e.target.value);setConfirm(false);setNeedsConfirmation(false);setError("");}}/></Label>
    <p className="text-xs text-slate-600">Verify the CQC profile before linking. The next CQC directory import will populate official details. Contact history will be retained.</p>
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {needsConfirmation&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I confirm both records represent the same company.</label>}
    <button className={button} disabled={busy||(needsConfirmation&&!confirm)}>{busy?"Linking…":"Link CQC record"}</button>
  </form></details>;
}
function CompanyDrawer({onDismiss,children}:{onDismiss:()=>void;children:React.ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    if(dialog&&!dialog.open)dialog.showModal();
    return()=>{if(dialog?.open)dialog.close();};
  },[]);
  return <dialog ref={ref} aria-labelledby="crm-company-title" onCancel={e=>{e.preventDefault();onDismiss();}} className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-full overflow-y-auto overscroll-contain border-0 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/50 sm:max-w-[760px]">
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
      <span className="text-sm font-semibold text-slate-600">Company details</span>
      <button type="button" autoFocus className={outline} onClick={onDismiss} aria-label="Close company details">Close ×</button>
    </div>
    <div className="p-3 sm:p-5">{children}</div>
  </dialog>;
}
function CompanyContact({p}:{p:Prospect}){
  const location=p.locations.length===1?p.locations[0]:undefined;
  const address=p.business_address?[p.business_address,p.business_postcode].filter(Boolean).join(", "):p.cqc_details?.address?[p.cqc_details.address,p.cqc_details.postcode].filter(Boolean).join(", "):location?.address?[location.address,location.postcode].filter(Boolean).join(", "):"";
  const addressSource=p.business_address?"Business address":p.cqc_details?.address?"CQC provider address":location?.address?"CQC service location address":"Address";
  const phone=p.business_phone||p.cqc_details?.phone||location?.phone||"";
  const phoneSource=p.business_phone?"Business telephone":p.cqc_details?.phone?"CQC provider telephone":location?.phone?"CQC service location telephone":"Telephone";
  const website=safeWebsite(p.business_website)||safeWebsite(p.cqc_details?.website??"")||safeWebsite(location?.website??"");
  const manager=p.manager_name||"";
  const entries=[["Manager",manager||"Not recorded"],[addressSource,address||"Not recorded"],[phoneSource,phone||"Not recorded"],["Business email",p.business_email||"Not recorded"],["Business contact",[p.contact_name,p.contact_role].filter(Boolean).join(" · ")||"Not recorded"],["Website",website||"Not recorded"]];
  return <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
    <h3 className="mb-3 font-semibold text-slate-900">Contact information</h3>
    <dl className="grid gap-4 text-sm sm:grid-cols-2">
      {entries.map(([label,value])=><div key={label} className="min-w-0"><dt className="text-xs font-medium text-slate-600">{label}</dt><dd className="mt-1 break-words font-medium text-slate-900">{label==="Website"&&website?<a href={website} target="_blank" rel="noreferrer" className="text-teal-800 underline">{website}</a>:value}</dd>{label==="Manager"&&manager&&safeWebsite(p.manager_source_url??"")&&<a href={safeWebsite(p.manager_source_url)} target="_blank" rel="noreferrer" className="text-xs text-teal-800 underline">Manager source</a>}</div>)}
    </dl>
    {!p.business_address&&!p.cqc_details?.address&&p.locations.length>1&&<p className="mt-3 text-xs text-slate-600">Multiple service locations: see their individual addresses and telephone numbers below.</p>}
    {!p.business_email&&<p className="mt-2 text-xs text-slate-600">No business email recorded. Add a verified public business email using Edit company and contact details.</p>}
  </section>;
}
function Detail({p,onSaved,onOpen}:{p:Prospect;onSaved:()=>void;onOpen:(id:string)=>void}){
  const [stage,setStage]=useState(p.stage);
  const [follow,setFollow]=useState(p.follow_up_on??"");
  const [channel,setChannel]=useState("call");
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const closed=["won","lost","do_not_contact"].includes(stage);
  async function save(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError("");
    try{await api("PATCH","",{provider_id:p.provider_id,version:p.version,stage,follow_up_on:closed?null:follow||null,note,channel});setNote("");onSaved();}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <div className={panel+" space-y-4"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="crm-company-title" className="text-xl font-bold text-slate-900">{p.provider_name}</h2><StageBadge stage={p.stage}/>
    </div>
    <p className="text-sm text-slate-600">{leadSources.find(s=>s[0]===p.lead_source)?.[1]??p.lead_source} · {p.provider_type||p.business_service_type||"Type not supplied"} · {p.locations.length} imported location(s)</p>
    <CompanyContact p={p}/>
    <div className="flex flex-wrap gap-3 text-sm text-slate-700">
      <p><b>Estimated annual value:</b> {new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(p.estimated_annual_value_pence/100)}</p>
      {safeWebsite(p.source_url)&&<a href={safeWebsite(p.source_url)} target="_blank" rel="noreferrer" className="text-teal-800 underline">Lead source reference</a>}
    </div>
    {p.cqc_provider_id?<a href={cqcProviderUrl(p.cqc_provider_id)} target="_blank" rel="noreferrer" className="font-semibold text-teal-800 underline">Open CQC provider {p.cqc_provider_id}</a>:<LinkCqc p={p} onSaved={onSaved}/>}
    <details className="rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">Edit company and contact details</summary><LeadForm p={p} onDone={onSaved} onOpen={onOpen}/></details>
    <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
      <p>Provider registration: <b>{p.registered_on??"Not supplied"}</b></p>
      {p.cqc_details?.status&&<p>Registration status: <b>{p.cqc_details.status}</b></p>}
      {p.cqc_synced_at&&<p>Last API refresh: {new Date(p.cqc_synced_at).toLocaleString("en-GB")}</p>}
      {p.cqc_details?.phone&&<p>CQC telephone: {p.cqc_details.phone}</p>}
      {p.cqc_details?.address&&<p>CQC address: {p.cqc_details.address} {p.cqc_details.postcode}</p>}
      {p.cqc_details?.ownership&&<p>Ownership: {p.cqc_details.ownership}</p>}
      {p.cqc_details?.activities&&<p>Regulated activities: {p.cqc_details.activities}</p>}
      {p.cqc_details?.rating&&<p>Provider rating: {p.cqc_details.rating}</p>}
      {safeWebsite(p.cqc_details?.website??"")&&<a className="text-teal-800 underline" target="_blank" rel="noreferrer" href={safeWebsite(p.cqc_details.website!)}>CQC-listed website</a>}
      <p>Newest location registration: <b>{p.latest_location_registration??"Not supplied"}</b></p>
      <p>{p.locations.length?"Last CQC import: "+new Date(p.imported_at).toLocaleDateString("en-GB"):"Lead created: "+new Date(p.created_at).toLocaleDateString("en-GB")}</p>
      <p>Next follow-up: {p.follow_up_on??"None"}</p>
    </div>
    <form onSubmit={save} className="space-y-3 rounded-lg bg-slate-50 p-3">
      <h3 className="font-semibold text-slate-900">Record contact or update sales stage</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label name="Sales stage"><select className={input} value={stage} onChange={e=>setStage(e.target.value as Stage)}>{stages.map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></Label>
        <Label name="Contact method"><select className={input} value={channel} onChange={e=>setChannel(e.target.value)}>{["call","email","letter","demo","other"].map(c=><option key={c} value={c}>{c}</option>)}</select></Label>
        <Label name="Follow-up date (optional)"><input type="date" className={input} value={closed?"":follow} disabled={closed} required={stage==="follow_up"} onChange={e=>setFollow(e.target.value)}/></Label>
      </div>
      <Label name="Sales notes"><textarea className={input} rows={3} maxLength={4000} value={note} onChange={e=>setNote(e.target.value)} placeholder="Outcome, next action or business contact details. Never enter care records." /></Label>
      {stage==="do_not_contact"&&<p className="text-sm font-semibold text-red-800">Suppress future outreach to this provider. Follow-up dates are cleared.</p>}
      {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
      <button className={button} disabled={busy}>{busy?"Saving…":"Save activity"}</button>
    </form>
    <h3 className="font-semibold text-slate-900">Contact history</h3>
    {p.history.length===0?<p className="text-sm text-slate-500">No sales activity yet.</p>:<ol className="space-y-2">{[...p.history].reverse().map((h,i)=><li key={h.at+"-"+i} className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700"><div className="flex flex-wrap gap-2 items-center"><StageBadge stage={h.stage}/><span>{new Date(h.at).toLocaleString("en-GB")} · {h.channel}</span></div><p className="mt-2 whitespace-pre-wrap">{h.note||"Stage updated"}</p>{h.follow_up_on&&<p>Follow-up: {h.follow_up_on}</p>}</li>)}</ol>}
    <h3 className="font-semibold text-slate-900">CQC locations and public information</h3>
    {p.locations.map(l=><details key={l.id} className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
      <summary className="cursor-pointer font-semibold text-slate-900">{l.name||l.id} · {l.postcode||"No postcode"}</summary>
      <div className="mt-3 space-y-1">
      {[["Address",l.address],["Postcode",l.postcode],["Region",l.region],["Local authority",l.localAuthority],["Telephone",l.phone],["Service types",l.serviceTypes],["Specialisms",l.specialisms],["Regulated activities",l.activities],["Registration",l.registeredOn],["Status",l.registrationStatus],["Rating",l.rating],["Report/check date",l.reportDate],["Beds",l.beds]].filter(x=>x[1]).map(([label,val])=><p key={label}><b>{label}:</b> {val}</p>)}
      {safeWebsite(l.website)&&<p><a target="_blank" rel="noreferrer" className="text-teal-800 underline" href={safeWebsite(l.website)}>Provider website</a></p>}
      <a className="text-teal-800 underline" href={cqcLocationUrl(l.id)} target="_blank" rel="noreferrer">View CQC location</a>
      </div>
    </details>)}
  </div>;
}
function CqcSyncPanel({onDone}:{onDone:()=>void}){
  const [status,setStatus]=useState<{configured:boolean;feeds:{kind:string;completed_through:string;window_start:string|null;window_end:string|null;page:number;item_offset:number;last_success_at:string|null}[]}|null>(null);
  const [busy,setBusy]=useState("");const [msg,setMsg]=useState("");
  const endpoint="/api/core/sales/cqc-sync";
  async function check(){try{setStatus(await api("GET","",undefined,endpoint));}catch(e){setMsg(message(e));}}
  async function run(kind:string){
    setBusy(kind);setMsg("");
    try{
      const r=await api("POST","",{kind},endpoint);
      setMsg(r.status==="caught_up"?"Feed caught up.":r.processed+" changes checked · "+r.created+" new leads · "+r.updated+" refreshed · "+r.skipped+" skipped. "+(r.status==="window_complete"?"Time window completed.":"Continue to process the next batch."));
      await check();onDone();
    }catch(e){setMsg(message(e));}finally{setBusy("");}
  }
  return <details className={panel} onToggle={e=>{if(e.currentTarget.open&&!status)void check();}}>
    <summary className="cursor-pointer font-semibold text-teal-800">Synchronise CQC API changes</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-600">Refresh changed providers and locations in saved batches. All valid changed CQC providers and locations across England are retained; existing leads retain their notes, stages and opt-outs. Use the search filters to narrow the results. Change timestamps are not registration dates.</p>
      {status&&!status.configured&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">A server-side CQC subscription key is required before live syncing.</p>}
      {status?.feeds.map(feed=><div key={feed.kind} className="rounded-lg border p-3 text-sm">
        <b className="capitalize">{feed.kind} changes</b><p>Completed through: {new Date(feed.completed_through).toLocaleString("en-GB")}</p>
        {feed.window_end&&<p>Current window to {new Date(feed.window_end).toLocaleString("en-GB")} · page {feed.page}, offset {feed.item_offset}</p>}
        <button type="button" className={button+" mt-2"} disabled={!!busy||!status.configured} onClick={()=>void run(feed.kind)}>{busy===feed.kind?"Syncing…":"Sync next "+feed.kind+" batch"}</button>
      </div>)}
      <button className={outline} type="button" disabled={!!busy} onClick={()=>void check()}>Refresh sync status</button>
      {msg&&<p role="status" className="text-sm text-slate-700">{msg}</p>}
    </div>
  </details>;
}
type RegistrationBackfillStatus={
  configured?:boolean;state:"idle"|"running"|"paused"|"complete";runId:string|null;lastError:string;
  total:number;processed:number;enriched:number;noDate:number;notFound:number;skipped:number;failed:number;waitMs:number;
  linked?:number;known?:number;eligible?:number;unresolved?:number;
};
function RegistrationBackfillPanel({onDone}:{onDone:()=>void}){
  const [status,setStatus]=useState<RegistrationBackfillStatus|null>(null);
  const [running,setRunning]=useState(false);const [msg,setMsg]=useState("");
  const active=useRef(false);const mounted=useRef(true);const worker=useRef(false);
  const endpoint="/api/core/sales/cqc-registration-backfill";
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;active.current=false;};},[]);
  async function check(){
    try{const result=await api("GET","",undefined,endpoint);if(mounted.current)setStatus(result);}
    catch(e){if(mounted.current)setMsg(message(e));}
  }
  function progress(p:RegistrationBackfillStatus){if(mounted.current)setStatus(s=>({...s,...p}));}
  async function run(){
    if(worker.current)return;
    worker.current=true;active.current=true;setRunning(true);setMsg("");
    try{
      const started=await api("POST","",{action:"start"},endpoint);
      progress(started.progress);
      let current=started.progress as RegistrationBackfillStatus;
      while(active.current&&current.state==="running"){
        const result=await api("POST","",{action:"step"},endpoint);
        current=result.progress as RegistrationBackfillStatus;progress(current);
        if(current.state!=="running"||!active.current)break;
        const wait=Math.max(1000,Math.min(10000,Number(result.waitMs??current.waitMs)||0));
        await new Promise(resolve=>setTimeout(resolve,wait));
      }
      if(mounted.current){
        setMsg(current.state==="complete"?"Batch completed. Start the next batch when ready.":current.state==="paused"?"Backfill paused. Saved results are retained.":"Backfill stopped. Saved results are retained.");
        await check();onDone();
      }
    }catch(e){if(mounted.current){setMsg(message(e));await check();onDone();}}
    finally{worker.current=false;active.current=false;if(mounted.current)setRunning(false);}
  }
  async function pause(){
    active.current=false;setMsg("Pausing after the current requests finish…");
    try{const result=await api("POST","",{action:"pause"},endpoint);progress(result.progress);setMsg("Backfill paused. Any in-flight updates will be saved.");await check();}
    catch(e){setMsg(message(e));}
  }
  const percentage=status?.total?Math.round(status.processed/status.total*100):0;
  return <details className={panel} onToggle={e=>{if(e.currentTarget.open&&!status)void check();}}>
    <summary className="cursor-pointer font-semibold text-teal-800">Backfill missing provider registration dates</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-600">Enrich existing CQC leads in batches of up to 2,000 providers, limited to 100 requests per minute. Completed records are not requested again. Registration dates are never inferred from locations or import dates.</p>
      {status?.linked!==undefined&&<div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-3">
        <p><b>{status.known?.toLocaleString()} / {status.linked.toLocaleString()}</b> known dates</p>
        <p><b>{status.eligible?.toLocaleString()}</b> not yet checked</p>
        <p><b>{status.unresolved?.toLocaleString()}</b> checked but unresolved</p>
      </div>}
      {status?.total?<>
        <div className="flex justify-between text-sm font-medium"><span>{status.processed.toLocaleString()} / {status.total.toLocaleString()} processed</span><span>{percentage}%</span></div>
        <progress className="h-3 w-full accent-teal-700" value={status.processed} max={status.total} aria-label="Registration backfill progress"/>
        <p className="text-xs text-slate-600">{status.enriched.toLocaleString()} dates enriched · {status.noDate+status.notFound} unavailable · {status.skipped} already resolved · {status.failed} failed</p>
      </>:null}
      {status?.lastError&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{status.lastError}</p>}
      {status&&!status.configured&&<p className="text-sm text-amber-900">Configure the CQC subscription key before starting.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={running||!status?.configured||((status.state==="idle"||status.state==="complete")&&status.eligible===0)} onClick={()=>void run()}>{running?"Backfill running…":status?.state==="running"||status?.state==="paused"?"Resume current batch":"Start next 2,000-provider batch"}</button>
        <button type="button" className={outline} disabled={!running&&status?.state!=="running"} onClick={()=>void pause()}>Pause</button>
        <button type="button" className={outline} disabled={running} onClick={()=>void check()}>Refresh progress</button>
      </div>
      <p className="text-xs text-slate-600">Keep this page open while a batch runs. Leaving the page stops new requests; reopen and resume to continue. Existing notes, stages, contacts and location data are untouched. Do not run the separate change sync at the same time.</p>
      {msg&&<p role="status" className="text-sm text-slate-700">{msg}</p>}
    </div>
  </details>;
}
function ImportPanel({onDone}:{onDone:()=>void}){
  const [preview,setPreview]=useState<ReturnType<typeof importDirectory>|null>(null);
  const [status,setStatus]=useState("");const [busy,setBusy]=useState(false);
  const selected=preview?.providers??[];
  async function read(file:File|undefined){
    setPreview(null);setStatus("");if(!file)return;
    if(file.size>50*1024*1024){setStatus("Please choose a CQC CSV smaller than 50 MB.");return;}
    try{setPreview(importDirectory(await file.text()));}catch(e){setStatus(message(e));}
  }
  async function upload(){
    setBusy(true);let done=0;
    try{
      let batch:CqcProvider[]=[];let bytes=0;
      const flush=async()=>{if(!batch.length)return;await api("POST","",{records:batch});done+=batch.length;setStatus("Imported "+done+" / "+selected.length+" providers");batch=[];bytes=0;};
      for(const item of selected){
        const size=new TextEncoder().encode(JSON.stringify(item)).length;
        if(size>2_000_000)throw new Error("A very large provider requires a smaller source file.");
        if(batch.length>=25||bytes+size>2_000_000)await flush();
        batch.push(item);bytes+=size;
      }
      await flush();setStatus("Completed: "+done+" providers imported. Existing sales activity retained.");onDone();
    }catch(e){setStatus(done+" imported before stopping. "+message(e));onDone();}finally{setBusy(false);}
  }
  return <details className={panel}>
    <summary className="cursor-pointer font-semibold text-slate-900">Import CQC care directory</summary>
    <div className="mt-4 space-y-3">
      <p className="text-sm text-slate-600">Download the official CSV, then select it here. All valid providers are grouped by provider ID with their locations, without region or service filters. Review the count before importing. Only fields actually supplied are populated.</p>
      <a className="text-sm font-semibold text-teal-800 underline" href="https://www.cqc.org.uk/about-us/transparency/using-cqc-data" target="_blank" rel="noreferrer">Download directory from CQC</a>
      <Label name="CQC CSV"><input className={input} type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>void read(e.target.files?.[0])}/></Label>
      {preview&&<>
        <p className="text-sm text-slate-700">{preview.providers.length.toLocaleString()} providers recognised · {preview.skipped} invalid rows skipped.</p>
        {!preview.dateColumns&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This file has no recognised registration-date column. Dates will be shown as unknown; do not treat the import date as registration.</p>}
        <details className="text-xs text-slate-600"><summary>Detected source columns</summary>{preview.columns.join(" · ")}</details>
        <button type="button" className={button} disabled={busy||!selected.length} onClick={()=>void upload()}>{busy?"Importing…":"Import "+selected.length.toLocaleString()+" providers"}</button>
      </>}
      {status&&<p role="status" className="text-sm text-slate-700">{status}</p>}
    </div>
  </details>;
}
export default function CoreSalesPage(){
  const [rows,setRows]=useState<Prospect[]>([]);const [count,setCount]=useState(0);const [page,setPage]=useState(0);
  const [q,setQ]=useState("");const [region,setRegion]=useState("");const [type,setType]=useState("");const [stage,setStage]=useState("");const [from,setFrom]=useState("");const [to,setTo]=useState("");const [dateKind,setDateKind]=useState("provider");const [follow,setFollow]=useState("");
  const [source,setSource]=useState("");const [registrationStatus,setRegistrationStatus]=useState("");const [registrationPeriod,setRegistrationPeriod]=useState("");const [filters,setFilters]=useState("");const [selected,setSelected]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(true);const [refresh,setRefresh]=useState(0);
  const reload=useCallback(()=>{setBusy(true);setError("");setRefresh(r=>r+1);},[]);
  useEffect(()=>{let current=true;
    api("GET","?"+filters+"&page="+page).then(r=>{if(current){setRows(r.rows);setCount(r.count??0);}}).catch(e=>{if(current){setError(message(e));setRows([]);setCount(0);}}).finally(()=>{if(current)setBusy(false);});
    return()=>{current=false;};
  },[filters,page,refresh]);
  const prospect=rows.find(p=>p.provider_id===selected);
  const openLead=(id:string)=>{setSelected(id);setPage(0);setFilters(new URLSearchParams({id}).toString());reload();};
  return <CastodiaPageShell title="Sales & CRM" description="Discover CQC providers across England, track outreach and manage follow-ups." maxWidth="wide">
    {error&&<div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">{error}</div>}
    <details className={panel}><summary className="cursor-pointer font-semibold text-teal-800">＋ Create lead</summary><LeadForm onDone={openLead} onOpen={openLead}/></details>
    <CqcSyncPanel onDone={reload}/>
    <RegistrationBackfillPanel onDone={reload}/>
    <ImportPanel onDone={reload}/>
    <form className={panel+" space-y-3"} onSubmit={e=>{e.preventDefault();setPage(0);setSelected("");setFilters(new URLSearchParams({q,region,type,stage,dateKind,registrationPeriod,from:registrationPeriod==="custom"?from:"",to:registrationPeriod==="custom"?to:"",follow,source,registrationStatus}).toString());reload();}}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Label name="Company, town, postcode or specialism"><input className={input} value={q} onChange={e=>setQ(e.target.value)}/></Label>
      <Label name="Region"><input className={input} value={region} onChange={e=>setRegion(e.target.value)} placeholder="Any region"/></Label>
      <Label name="Service type"><input className={input} value={type} onChange={e=>setType(e.target.value)} placeholder="Supported living"/></Label>
      <Label name="Lead source"><select className={input} value={source} onChange={e=>setSource(e.target.value)}><option value="">All sources</option>{leadSources.map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></Label>
      <Label name="Sales stage"><select className={input} value={stage} onChange={e=>setStage(e.target.value)}><option value="">All stages</option>{stages.map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></Label>
      <Label name="CQC provider status"><select className={input} value={registrationStatus} onChange={e=>setRegistrationStatus(e.target.value)}><option value="">All statuses</option><option value="Registered">Registered</option><option value="Deregistered">Deregistered</option></select></Label>
      <Label name="Registration date refers to"><select className={input} value={dateKind} onChange={e=>setDateKind(e.target.value)}><option value="provider">Provider registration</option><option value="location">Newest location registration</option></select></Label>
      <Label name="Registration period"><select className={input} value={registrationPeriod} onChange={e=>{setRegistrationPeriod(e.target.value);setFrom("");setTo("");}}><option value="">Any time</option>{registrationPeriods.map(days=><option key={days} value={days}>Last {days} days</option>)}<option value="custom">Custom date range</option></select></Label>
      {registrationPeriod==="custom"&&<>
        <Label name="Registered from"><input className={input} type="date" max={to||undefined} value={from} onChange={e=>setFrom(e.target.value)}/></Label>
        <Label name="Registered to"><input className={input} type="date" min={from||undefined} value={to} onChange={e=>setTo(e.target.value)}/></Label>
      </>}
      <Label name="Follow-ups"><select className={input} value={follow} onChange={e=>setFollow(e.target.value)}><option value="">All</option><option value="1">Scheduled</option><option value="due">Due or overdue</option></select></Label>
      </div>
      <p className="text-xs text-slate-600">Use provider registration to find newly registered providers, rather than new locations of existing companies. Results show the newest selected registration dates first.</p>
      <div className="flex gap-2"><button className={button}>Apply filters</button><button type="button" className={outline} onClick={()=>{setFilters("");setPage(0);setSelected("");setQ("");setRegion("");setType("");setStage("");setFrom("");setTo("");setDateKind("provider");setRegistrationPeriod("");setFollow("");setSource("");setRegistrationStatus("");reload();}}>Clear filters</button></div>
    </form>
    <div className="flex flex-wrap gap-2">{stages.map(s=><StageBadge key={s[0]} stage={s[0]}/>)}</div>
    <div className="grid gap-4">
      <section className={panel+" space-y-3"}>
        <div className="flex justify-between items-center"><h2 className="font-semibold text-slate-900">Leads · {count.toLocaleString()}</h2><button className={outline} onClick={reload}>Refresh</button></div>
        {busy?<p role="status" className="text-slate-600">Loading…</p>:rows.length===0?<p className="text-sm text-slate-600">No matching leads. Create a lead, import the directory or adjust your filters.</p>:<ul className="space-y-2">{rows.map(p=><li key={p.provider_id}><button type="button" onClick={()=>setSelected(p.provider_id)} className={"w-full rounded-lg border p-3 text-left hover:ring-2 hover:ring-teal-600 "+(stages.find(s=>s[0]===p.stage)?.[2]??"border-slate-200")+(selected===p.provider_id?" ring-2 ring-teal-700":"")}>
          <span className="flex flex-wrap justify-between items-start gap-2"><span className="font-semibold">{p.provider_name}</span><span className="flex flex-wrap items-center gap-2">{p.newly_registered&&<span className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-900" title="Provider registered within the last 30 calendar days">Newly registered</span>}<StageBadge stage={p.stage}/></span></span>
          <span className="mt-1 block text-xs">{p.regions||p.business_region||"Region unknown"} · {leadSources.find(s=>s[0]===p.lead_source)?.[1]??p.lead_source}</span>
          <span className="mt-1 block text-xs">{p.service_types||p.business_service_type||p.provider_type||"Type unknown"}</span>
          <span className="mt-1 block text-xs">Provider registration: {p.registered_on??"Unknown"}{p.latest_location_registration?" · Newest location: "+p.latest_location_registration:""}{p.cqc_details?.status?" · "+p.cqc_details.status:""}{p.follow_up_on?" · Follow up "+p.follow_up_on:""}</span>
        </button></li>)}</ul>}
        <div className="flex items-center justify-between gap-2"><button className={outline} disabled={busy||page===0} onClick={()=>{setBusy(true);setError("");setPage(p=>p-1);}}>Previous</button><span className="text-xs text-slate-600">Page {page+1}</span><button className={outline} disabled={busy||(page+1)*25>=count} onClick={()=>{setBusy(true);setError("");setPage(p=>p+1);}}>Next</button></div>
      </section>
      {prospect&&<CompanyDrawer onDismiss={()=>setSelected("")}><Detail key={prospect.provider_id+":"+prospect.version} p={prospect} onSaved={reload} onOpen={openLead}/></CompanyDrawer>}
    </div>
    <p className="text-xs text-slate-500">Source: Care Quality Commission, under the Open Government Licence. Data may be delayed, incomplete or stale. CQC does not supply email addresses in its directory. Verify details before contact; no automatic email or calls are sent.</p>
  </CastodiaPageShell>;
}
