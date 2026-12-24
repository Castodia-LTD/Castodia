// Staging-only read-only CQC connectivity probe; never logs response bodies or credentials.
const env=process.env;
if(env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="feat/core-sales-crm"){
  console.log("CRM CQC probe skipped outside designated preview");process.exit(0);
}
if(env.NEXT_PUBLIC_SUPABASE_URL!=="https://agmgwwktarkmjkaagkpk.supabase.co"||env.CASTODIA_CRM_PROJECT_REF!=="agmgwwktarkmjkaagkpk")throw Error("Staging pin invalid");
if(!env.CASTODIA_CQC_SUBSCRIPTION_KEY)throw Error("Missing CQC configuration");
const end=new Date(Date.now()-3600000);
const format=d=>d.toISOString().replace(/\.\d{3}Z$/,"Z");
for (const [kind,hours] of [["provider",24],["location",6]]) {
 const start=new Date(end.getTime()-hours*3600000);
 const query=new URLSearchParams({startTimestamp:format(start),endTimestamp:format(end),page:"1",perPage:"10"});
 try {
  const res=await fetch("https://api.service.cqc.org.uk/public/v1/changes/"+kind+"?"+query,{headers:{"Ocp-Apim-Subscription-Key":env.CASTODIA_CQC_SUBSCRIPTION_KEY,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)});
  console.log("CRM CQC "+kind+" "+hours+"h HTTP status: "+res.status);
  if(res.ok){const data=await res.json();console.log("CRM CQC "+kind+" pagination valid: "+(Array.isArray(data.changes)&&data.page===1&&data.perPage===10&&Number.isInteger(data.totalPages))); }
 }catch(error){console.log("CRM CQC "+kind+" probe network failure: "+(error?.name??"Unknown"))}
}
