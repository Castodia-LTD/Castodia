// Disposable integration verification. Only executes in the isolated CRM Vercel preview.
// No secrets, tokens, response bodies, or actual contact data are logged.
import { createClient } from "@supabase/supabase-js";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const env=process.env;
if(env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="feat/core-sales-crm"){
  console.log("CRM assurance: skipped outside designated staging preview");
  process.exit(0);
}
const url="https://agmgwwktarkmjkaagkpk.supabase.co";
assert.equal(env.NEXT_PUBLIC_SUPABASE_URL,url,"CRM assurance refused: wrong database");
assert.equal(env.CASTODIA_CRM_PROJECT_REF,"agmgwwktarkmjkaagkpk","CRM assurance refused: wrong project pin");
assert.equal(env.CASTODIA_CRM_MODE,"shared","CRM assurance refused: wrong mode");
assert(env.SUPABASE_SERVICE_ROLE_KEY&&env.NEXT_PUBLIC_SUPABASE_ANON_KEY,"CRM assurance: missing staging credentials");
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(url,env.SUPABASE_SERVICE_ROLE_KEY,opts);
const client=createClient(url,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,opts);
const run=randomUUID();
const fixtures=[];
const company="CRM assurance synthetic "+run;
let child;
const base="http://127.0.0.1:4178/api/core/sales";
const report=(step)=>console.log("CRM assurance PASS: "+step);
function ensure(result,step){if(result.error)throw new Error(step+" failed ("+(result.error.code??result.error.status??"unknown")+")");return result.data;}
async function account(role){
  const email="crm-assurance-"+role+"-"+run+"-"+randomUUID().slice(0,8)+"@example.test";
  const password=randomBytes(32).toString("base64url")+"Aa1!";
  const created=ensure(await admin.auth.admin.createUser({email,password,email_confirm:true}),"create synthetic auth user");
  const id=created.user.id; fixtures.push(id);
  ensure(await admin.from("profiles").upsert({id,full_name:"CRM assurance synthetic",email,role,is_active:true,organisation_id:null}),"create synthetic profile");
  const signed=ensure(await client.auth.signInWithPassword({email,password}),"sign in synthetic test account");
  assert(signed.session?.access_token,"missing synthetic session");
  return {id,token:signed.session.access_token};
}
async function request(path="",method="GET",token,body){
  const headers={"Content-Type":"application/json"};if(token)headers.Authorization="Bearer "+token;
  const response=await fetch(base+path,{method,headers,...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
  return {status:response.status,data:await response.json()};
}
function status(result,expected,step){assert.equal(result.status,expected,step);report(step);return result.data;}
try{
  const owner=await account("castodia_owner"), other=await account("castodia_owner"), manager=await account("manager");
  report("synthetic authentication");
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  child=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","4178"],{env:{...env,CASTODIA_CRM_ALLOWED_USER_IDS:owner.id},stdio:"ignore"});
  let ready=false;
  for(let i=0;i<30;i++){if(child.exitCode!==null)break;try{const r=await request();if(r.status===401){ready=true;break;}}catch{}await wait(1000);}
  assert(ready,"local preview server was not ready");
  status(await request(),401,"signed-out access refused");
  status(await request("","GET",other.token),403,"non-allowlisted owner refused");
  status(await request("","GET",manager.token),403,"care manager refused");
  const denied=await client.schema("crm").from("crm_providers").select("provider_id").limit(1);
  assert(denied.error,"direct authenticated CRM access must be denied");report("direct care-role CRM query denied");
  const lead={provider_name:company,lead_source:"research",source_url:"https://example.invalid",manager_name:"Fixture Manager",manager_source_url:"https://example.invalid/manager",business_email:"crm-"+run+"@example.invalid",business_phone:"01234 000000",business_address:"1 Fictional Road",business_postcode:"ZZ1 1ZZ",business_region:"South West",business_service_type:"Supported living",estimated_annual_value_pence:300000,stage:"new",follow_up_on:"",note:"Synthetic fixture — safe to remove"};
  const created=status(await request("","POST",owner.token,{operation:"create_lead",lead}),201,"owner creates synthetic lead");
  console.log("CRM assurance fixture lead ID: "+created.provider_id);
  let rows=status(await request("?id="+encodeURIComponent(created.provider_id),"GET",owner.token),200,"owner reads saved lead").rows;
  assert.equal(rows.length,1);const row=rows[0];assert.equal(row.manager_name,lead.manager_name);assert.equal(row.business_phone,lead.business_phone);
  status(await request("","PATCH",owner.token,{operation:"update_lead",provider_id:row.provider_id,version:row.version,lead:{...lead,manager_name:"Updated Fixture Manager"}}),200,"owner updates company details");
  rows=status(await request("?q="+encodeURIComponent(company),"GET",owner.token),200,"owner searches the company").rows;
  assert.equal(rows.length,1);assert.equal(rows[0].manager_name,"Updated Fixture Manager");assert.equal(rows[0].business_email,lead.business_email);
  status(await request("","PATCH",owner.token,{provider_id:row.provider_id,version:rows[0].version,stage:"follow_up",follow_up_on:"2027-01-05",note:"Synthetic call",channel:"call"}),200,"owner records contact and follow-up");
  rows=status(await request("?q="+encodeURIComponent(company)+"&stage=follow_up","GET",owner.token),200,"stage filtering").rows;
  assert.equal(rows.length,1);assert.equal(rows[0].stage,"follow_up");assert.equal(rows[0].follow_up_on,"2027-01-05");
  const sync=status(await request("/cqc-sync","GET",owner.token),200,"owner loads CQC sync status");assert(sync.configured&&sync.feeds?.length===2,"CQC configuration missing");
  if(env.CASTODIA_CQC_SUBSCRIPTION_KEY){
    const end=new Date(),start=new Date(end.getTime()-60000);
    const query=new URLSearchParams({startTimestamp:start.toISOString().replace(/\.\d{3}Z$/,"Z"),endTimestamp:end.toISOString().replace(/\.\d{3}Z$/,"Z"),page:"1",perPage:"10"});
    const response=await fetch("https://api.service.cqc.org.uk/public/v1/changes/provider?"+query,{headers:{"Ocp-Apim-Subscription-Key":env.CASTODIA_CQC_SUBSCRIPTION_KEY.trim(),Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)});
    assert.equal(response.status,200,"CQC read-only authentication");const cqc=await response.json();assert(Array.isArray(cqc.changes),"unexpected CQC response");report("CQC live read-only connectivity");
  }
  console.log("CRM assurance COMPLETE: HTTP integration checks passed; no production data accessed.");
}catch(error){
  console.error("CRM assurance FAILED: "+(error instanceof Error?error.message:"unknown test failure"));
  process.exitCode=1;
}finally{
  child?.kill();
  for(const id of fixtures){
    const profile=await admin.from("profiles").delete().eq("id",id).eq("full_name","CRM assurance synthetic");
    if(profile.error){console.error("CRM assurance cleanup: synthetic profile requires cleanup");process.exitCode=1;continue;}
    const removed=await admin.auth.admin.deleteUser(id);
    if(removed.error){console.error("CRM assurance cleanup: synthetic auth user requires cleanup");process.exitCode=1;}
  }
  console.log("CRM assurance cleanup: synthetic test accounts processed; remove fixture lead by exact ID using staging SQL.");
}
