"use client";
import { useCallback,useEffect,useState } from "react";
import { CastodiaPageShell } from "@/components/castodia";
import { supabase } from "@/lib/supabase";
import { cqcLocationUrl,cqcProviderUrl,importDirectory,safeWebsite,stages,type Prospect,type CqcProvider,type Stage } from "@/lib/core/sales/cqc";

const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-teal-600";
const button="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50";
const outline="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50";
const panel="rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
async function api(method:string,query="",body?:unknown){
  const {data}=await supabase.auth.getSession();
  if(!data.session)throw new Error("Sign in again to access Sales.");
  const res=await fetch("/api/core/sales"+query,{method,cache:"no-store",headers:{Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
  const json=await res.json();
  if(!res.ok)throw new Error(json.error??"CRM request failed.");
  return json;
}
const message=(e:unknown)=>e instanceof Error?e.message:"Request failed.";
function Label({name,children}:{name:string;children:React.ReactNode}){
  return <label className="block space-y-1 text-sm font-medium text-slate-700"><span>{name}</span>{children}</label>;
}
function StageBadge({stage}:{stage:Stage}){
  const s=stages.find(s=>s[0]===stage)??stages[0];
  return <span className={"inline-block rounded-full border px-2.5 py-1 text-xs font-semibold "+s[2]}>{s[1]}</span>;
}
function Detail({p,onSaved}:{p:Prospect;onSaved:()=>void}){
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
      <h2 className="text-xl font-bold text-slate-900">{p.provider_name}</h2><StageBadge stage={p.stage}/>
    </div>
    <p className="text-sm text-slate-600">Provider ID {p.provider_id} · {p.provider_type||"Type not supplied"} · {p.locations.length} imported location(s)</p>
    <a href={cqcProviderUrl(p.provider_id)} target="_blank" rel="noreferrer" className="font-semibold text-teal-800 underline">Open provider on CQC</a>
    <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
      <p>Provider registration: <b>{p.registered_on??"Not supplied"}</b></p>
      <p>Newest location registration: <b>{p.latest_location_registration??"Not supplied"}</b></p>
      <p>Last imported: {new Date(p.imported_at).toLocaleDateString("en-GB")}</p>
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
function ImportPanel({onDone}:{onDone:()=>void}){
  const [preview,setPreview]=useState<ReturnType<typeof importDirectory>|null>(null);
  const [region,setRegion]=useState("South West"); const [type,setType]=useState("");const [status,setStatus]=useState("");const [busy,setBusy]=useState(false);
  const selected=preview?.providers.filter(p=>(!region||p.regions.toLowerCase().includes(region.toLowerCase()))&&(!type||(p.service_types+" "+p.provider_type).toLowerCase().includes(type.toLowerCase())))??[];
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
      <p className="text-sm text-slate-600">Download the official CSV, then select it here. All matching providers are grouped by provider ID with their locations. Only fields actually supplied are populated.</p>
      <a className="text-sm font-semibold text-teal-800 underline" href="https://www.cqc.org.uk/about-us/transparency/using-cqc-data" target="_blank" rel="noreferrer">Download directory from CQC</a>
      <Label name="CQC CSV"><input className={input} type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>void read(e.target.files?.[0])}/></Label>
      {preview&&<>
        <div className="grid gap-3 sm:grid-cols-2"><Label name="Import region (blank = all)"><input className={input} disabled={busy} value={region} onChange={e=>setRegion(e.target.value)}/></Label><Label name="Import service / provider type"><input className={input} disabled={busy} value={type} onChange={e=>setType(e.target.value)} placeholder="e.g. domiciliary care"/></Label></div>
        <p className="text-sm text-slate-700">{preview.providers.length.toLocaleString()} providers recognised · {preview.skipped} rows skipped · {selected.length.toLocaleString()} selected.</p>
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
  const [filters,setFilters]=useState("");const [selected,setSelected]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(true);const [refresh,setRefresh]=useState(0);
  const reload=useCallback(()=>setRefresh(r=>r+1),[]);
  useEffect(()=>{let current=true;setBusy(true);setError("");
    api("GET","?"+filters+"&page="+page).then(r=>{if(current){setRows(r.rows);setCount(r.count??0);}}).catch(e=>{if(current){setError(message(e));setRows([]);setCount(0);}}).finally(()=>{if(current)setBusy(false);});
    return()=>{current=false;};
  },[filters,page,refresh]);
  const prospect=rows.find(p=>p.provider_id===selected);
  return <CastodiaPageShell title="Sales & CRM" description="Discover CQC-registered providers, track outreach and manage follow-ups." maxWidth="wide">
    {error&&<div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">{error}</div>}
    <ImportPanel onDone={reload}/>
    <form className={panel+" space-y-3"} onSubmit={e=>{e.preventDefault();setPage(0);setFilters(new URLSearchParams({q,region,type,stage,from,to,dateKind,follow}).toString());}}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Label name="Company, town, postcode or specialism"><input className={input} value={q} onChange={e=>setQ(e.target.value)}/></Label>
      <Label name="Region"><input className={input} value={region} onChange={e=>setRegion(e.target.value)} placeholder="South West"/></Label>
      <Label name="Service type"><input className={input} value={type} onChange={e=>setType(e.target.value)} placeholder="Supported living"/></Label>
      <Label name="Sales stage"><select className={input} value={stage} onChange={e=>setStage(e.target.value)}><option value="">All stages</option>{stages.map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></Label>
      <Label name="Registration date refers to"><select className={input} value={dateKind} onChange={e=>setDateKind(e.target.value)}><option value="provider">Provider registration</option><option value="location">Newest location registration</option></select></Label>
      <Label name="Registered from"><input className={input} type="date" value={from} onChange={e=>setFrom(e.target.value)}/></Label>
      <Label name="Registered to"><input className={input} type="date" min={from||undefined} value={to} onChange={e=>setTo(e.target.value)}/></Label>
      <Label name="Follow-ups"><select className={input} value={follow} onChange={e=>setFollow(e.target.value)}><option value="">All</option><option value="1">Scheduled</option><option value="due">Due or overdue</option></select></Label>
      </div>
      <button className={button}>Apply filters</button>
    </form>
    <div className="flex flex-wrap gap-2">{stages.map(s=><StageBadge key={s[0]} stage={s[0]}/>)}</div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className={panel+" space-y-3"}>
        <div className="flex justify-between items-center"><h2 className="font-semibold text-slate-900">Providers · {count.toLocaleString()}</h2><button className={outline} onClick={reload}>Refresh</button></div>
        {busy?<p role="status" className="text-slate-600">Loading…</p>:rows.length===0?<p className="text-sm text-slate-600">No matching records. Import the directory or adjust your filters.</p>:<ul className="space-y-2">{rows.map(p=><li key={p.provider_id}><button type="button" onClick={()=>setSelected(p.provider_id)} className={"w-full rounded-lg border p-3 text-left hover:ring-2 hover:ring-teal-600 "+(stages.find(s=>s[0]===p.stage)?.[2]??"border-slate-200")+(selected===p.provider_id?" ring-2 ring-teal-700":"")}>
          <span className="flex flex-wrap justify-between items-start gap-2"><span className="font-semibold">{p.provider_name}</span><StageBadge stage={p.stage}/></span>
          <span className="mt-1 block text-xs">{p.regions||"Region unknown"} · {p.locations.length} location(s)</span>
          <span className="mt-1 block text-xs">{p.service_types||p.provider_type||"Type unknown"}</span>
          <span className="mt-1 block text-xs">Registered: {p.registered_on??"Unknown"}{p.follow_up_on?" · Follow up "+p.follow_up_on:""}</span>
        </button></li>)}</ul>}
        <div className="flex items-center justify-between gap-2"><button className={outline} disabled={busy||page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="text-xs text-slate-600">Page {page+1}</span><button className={outline} disabled={busy||(page+1)*25>=count} onClick={()=>setPage(p=>p+1)}>Next</button></div>
      </section>
      {prospect?<Detail key={prospect.provider_id+":"+prospect.version} p={prospect} onSaved={reload}/>:<div className={panel+" text-sm text-slate-600"}>Select a provider to review their locations and log a sales activity.</div>}
    </div>
    <p className="text-xs text-slate-500">Source: Care Quality Commission, under the Open Government Licence. Data may be delayed, incomplete or stale. CQC does not supply email addresses in its directory. Verify details before contact; no automatic email or calls are sent.</p>
  </CastodiaPageShell>;
}
