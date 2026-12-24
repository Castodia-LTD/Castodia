import { dateOnly, safeWebsite, stages, leadSources, type Stage, type LeadSource } from "./cqc";
export type LeadInput = {
  provider_name:string; lead_source:LeadSource; source_url:string; manager_name:string; manager_source_url:string; contact_name:string; contact_role:string;
  business_email:string; business_phone:string; business_website:string; business_address:string; business_postcode:string;
  business_region:string; business_service_type:string; estimated_annual_value_pence:number;
  cqc_provider_id:string|null; stage:Stage; follow_up_on:string|null; note:string;
};
export function validateCqcId(v:unknown):string|null{
  if(v===null||v===undefined||v==="")return null;
  if(typeof v!=="string"||!/^[A-Za-z0-9-]{1,80}$/.test(v.trim())||/^manual-/i.test(v.trim()))throw new Error("Enter a valid CQC provider ID.");
  return v.trim();
}
export function validateLead(raw:unknown):LeadInput{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error("Invalid lead.");
  const x=raw as Record<string,unknown>;
  const str=(k:string,max:number)=>{const v=x[k]??"";if(typeof v!=="string"||v.length>max)throw new Error("Invalid "+k.replaceAll("_"," ")+".");return v.trim();};
  const provider_name=str("provider_name",250);
  if(!provider_name)throw new Error("Company name is required.");
  const lead_source=str("lead_source",50) as LeadSource;
  if(!leadSources.some(s=>s[0]===lead_source))throw new Error("Choose a lead source.");
  const stage=(str("stage",50)||"new") as Stage;
  if(!stages.some(s=>s[0]===stage))throw new Error("Choose a sales stage.");
  const value=x.estimated_annual_value_pence;
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0||value>100000000)throw new Error("Enter an annual value between £0 and £1,000,000.");
  const business_email=str("business_email",254);
  if(business_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(business_email))throw new Error("Enter a valid business email.");
  const website=str("business_website",1000),source=str("source_url",1000),managerSource=str("manager_source_url",1000);
  const business_website=safeWebsite(website),source_url=safeWebsite(source),manager_source_url=safeWebsite(managerSource);
  if((website&&!business_website)||(source&&!source_url)||(managerSource&&!manager_source_url))throw new Error("Enter a valid HTTP(S) website or source link.");
  const followRaw=str("follow_up_on",30);
  const follow=followRaw?dateOnly(followRaw):null;
  if(followRaw&&!follow)throw new Error("Enter a valid follow-up date.");
  if(stage==="follow_up"&&!follow)throw new Error("A follow-up date is required for this stage.");
  return {provider_name,lead_source,source_url,manager_name:str("manager_name",200),manager_source_url,contact_name:str("contact_name",200),contact_role:str("contact_role",200),business_email,business_phone:str("business_phone",100),business_website,business_address:str("business_address",500),business_postcode:str("business_postcode",30),business_region:str("business_region",200),business_service_type:str("business_service_type",250),estimated_annual_value_pence:value,cqc_provider_id:validateCqcId(x.cqc_provider_id),stage,follow_up_on:["won","lost","do_not_contact"].includes(stage)?null:follow,note:str("note",4000)};
}
