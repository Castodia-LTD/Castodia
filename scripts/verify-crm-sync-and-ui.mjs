// Disposable integration verification. Only executes in the isolated CRM Vercel preview.
// No secrets, tokens, response bodies, or actual contact data are logged.
import { createClient } from "@supabase/supabase-js";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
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
const company="CRM assurance synthetic d5fd6f97-f781-4406-9045-e7d8c8afa601";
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
  return {id,token:signed.session.access_token,email,password};
}
async function request(path="",method="GET",token,body){
  const headers={"Content-Type":"application/json"};if(token)headers.Authorization="Bearer "+token;
  const response=await fetch(base+path,{method,headers,...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(65000)});
  return {status:response.status,data:await response.json()};
}
function status(result,expected,step){assert.equal(result.status,expected,step);report(step);return result.data;}
let browser;
try{
  const owner=await account("castodia_owner");
  report("synthetic authentication");
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  child=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","4178"],{env:{...env,CASTODIA_CRM_ALLOWED_USER_IDS:owner.id},stdio:"ignore"});
  let ready=false;
  for(let i=0;i<30;i++){if(child.exitCode!==null)break;try{const r=await request();if(r.status===401){ready=true;break;}}catch{}await wait(1000);}
  assert(ready,"local preview server was not ready");
  const before=status(await request("/cqc-sync","GET",owner.token),200,"owner reads sync checkpoints");
  assert(before.configured && before.feeds.length===2);
  let failed=false;
  for(const kind of ["provider","location"]){
    try{
      const response=await request("/cqc-sync","POST",owner.token,{kind});
      if(response.status!==200){
        const msg=String(response.data?.error??"").match(/CQC returned HTTP \d+|CQC rejected the subscription credential|CQC rate limit reached|Unable to commit sync batch|Unable to start CQC sync|Another sync batch is running/);
        throw new Error(kind+" sync returned HTTP "+response.status+(msg?": "+msg[0]:""));
      }
      const result=response.data;
      if(result.status==="caught_up"){console.log("CRM assurance "+kind+" caught up; processing not exercised");failed=true;continue;}
      assert(["more","window_complete"].includes(result.status));
      for(const field of ["processed","created","updated","skipped"])assert(Number.isInteger(result[field])&&result[field]>=0,kind+" invalid "+field);
      assert(result.processed<=3);
      assert.equal(result.processed,result.created+result.updated+result.skipped);
      const after=status(await request("/cqc-sync","GET",owner.token),200,kind+" status after batch");
      const prev=before.feeds.find(f=>f.kind===kind),current=after.feeds.find(f=>f.kind===kind);
      assert(current.last_success_at&&current.last_success_at!==prev.last_success_at,kind+" checkpoint not updated");
      report(kind+" CQC end-to-end: "+JSON.stringify({status:result.status,processed:result.processed,created:result.created,updated:result.updated,skipped:result.skipped}));
    }catch(error){console.error("CRM assurance SYNC FAILED: "+(error instanceof Error?error.message:"unknown"));failed=true;}
  }
  if(failed)process.exitCode=1;
  try{
    const fixture=status(await request("?id=manual-769a3f6d-c58c-4d6a-a537-aa6bc4ddabc6","GET",owner.token),200,"synthetic UI fixture read").rows[0];
    assert(fixture?.provider_name===company,"expected fictional fixture missing");
    assert.equal(fixture.manager_name,"Updated Fixture Manager");
    const install=spawnSync("npm",["install","--no-save","--package-lock=false","playwright@1.57.0"],{stdio:"ignore",timeout:120000});
    assert.equal(install.status,0,"Playwright package install unavailable");
    const binaries=spawnSync("npx",["playwright","install","chromium","--only-shell"],{stdio:"ignore",timeout:120000});
    assert.equal(binaries.status,0,"Chromium install unavailable");
    const {chromium}=await import("playwright");
    browser=await chromium.launch({headless:true});
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    page.setDefaultTimeout(15000);
    await page.goto("http://127.0.0.1:4178/login");
    await page.getByLabel("Email address").fill(owner.email);
    await page.getByLabel("Password",{exact:true}).fill(owner.password);
    await page.getByRole("button",{name:"Sign in",exact:true}).click();
    await page.waitForURL(u=>!u.pathname.startsWith("/login"),{timeout:20000});
    for(const viewport of [{width:1366,height:900},{width:810,height:1080}]){
      await page.setViewportSize(viewport);
      await page.goto("http://127.0.0.1:4178/core/sales");
      await page.getByLabel("Company, town, postcode or specialism").fill(company);
      await page.getByRole("button",{name:"Apply filters",exact:true}).click();
      await page.getByRole("button",{name:new RegExp(company)}).click();
      const drawer=page.getByRole("dialog",{name:company});
      await drawer.waitFor({state:"visible"});
      for(const value of ["Manager","Business address","Business telephone","Business email",fixture.manager_name,fixture.business_address,fixture.business_postcode,fixture.business_phone,fixture.business_email]){
        assert(value,"missing expected synthetic field");
        assert((await drawer.innerText()).includes(value),"drawer expected field absent");
      }
      const box=await drawer.boundingBox();
      assert(box&&box.x>=-1&&box.y>=-1&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,"drawer exceeds viewport");
      report("company modal field visibility and viewport bounds at "+viewport.width+"x"+viewport.height);
      if(viewport.width===1366)await drawer.getByRole("button",{name:"Close company details"}).click();else await page.keyboard.press("Escape");
      await drawer.waitFor({state:"hidden"});
      report("company drawer dismissal at "+viewport.width+"x"+viewport.height);
    }
    await browser.close();browser=undefined;
  }catch(error){console.error("CRM assurance UI FAILED: "+(error?.name==="TimeoutError"?"browser action timed out":error?.name==="AssertionError"?error.message:"browser or test runtime unavailable"));process.exitCode=1;}
} catch(error){console.error("CRM assurance FAILED: "+(error instanceof Error?error.message:"unknown"));process.exitCode=1;}
finally{
  await browser?.close().catch(()=>{});
  child?.kill();
  for(const id of fixtures){
    const profile=await admin.from("profiles").delete().eq("id",id).eq("full_name","CRM assurance synthetic");
    if(profile.error){console.error("CRM assurance cleanup: synthetic profile requires cleanup");process.exitCode=1;continue;}
    const removed=await admin.auth.admin.deleteUser(id);
    if(removed.error){console.error("CRM assurance cleanup: synthetic auth user requires cleanup");process.exitCode=1;}
  }
  console.log("CRM assurance cleanup: disposable account processed.");
}
