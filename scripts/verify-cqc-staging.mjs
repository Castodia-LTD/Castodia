// Staging-only read-only CQC connectivity probe; never logs response bodies or credentials.
const env=process.env;
if(env.VERCEL_ENV!=="preview"||env.VERCEL_GIT_COMMIT_REF!=="feat/core-sales-crm"){
  console.log("CRM CQC probe skipped outside designated preview");process.exit(0);
}
if(env.NEXT_PUBLIC_SUPABASE_URL!=="https://agmgwwktarkmjkaagkpk.supabase.co"||env.CASTODIA_CRM_PROJECT_REF!=="agmgwwktarkmjkaagkpk")throw Error("Staging pin invalid");
if(!env.CASTODIA_CQC_SUBSCRIPTION_KEY)throw Error("Missing CQC configuration");
const end=new Date(Date.now()-3600000),start=new Date(end.getTime()-21600000);
const query=new URLSearchParams({startTimestamp:start.toISOString().replace(/\.\d{3}Z$/,"Z"),endTimestamp:end.toISOString().replace(/\.\d{3}Z$/,"Z")});
try{
  const res=await fetch("https://api.service.cqc.org.uk/public/v1/changes/provider?"+query,{headers:{"Ocp-Apim-Subscription-Key":env.CASTODIA_CQC_SUBSCRIPTION_KEY,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)});
  console.log("CRM CQC probe HTTP status: "+res.status);
  if(res.ok){const data=await res.json();console.log("CRM CQC expected changes array: "+Array.isArray(data.changes))}else{const body=await res.json().catch(()=>({}));const m=String(body.message??"");console.log("CRM CQC error category: "+(/timestamp|date|timeframe|range/i.test(m)?"timestamp/range":/subscription|key|unauthori/i.test(m)?"authentication":/page|pagination/i.test(m)?"pagination":m==="Bad Request"?"generic bad request":"unspecified"));}
}catch(error){console.log("CRM CQC probe network failure: "+(error?.name??"Unknown"))}
