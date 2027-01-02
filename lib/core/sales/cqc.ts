export const stages = [
  ["new", "New lead", "bg-slate-100 text-slate-800 border-slate-300"],
  ["contacted", "Contacted", "bg-blue-100 text-blue-800 border-blue-300"],
  ["follow_up", "Follow-up", "bg-amber-100 text-amber-900 border-amber-300"],
  ["interested", "Interested", "bg-teal-100 text-teal-900 border-teal-300"],
  ["demo", "Demo booked", "bg-violet-100 text-violet-900 border-violet-300"],
  ["proposal", "Proposal sent", "bg-indigo-100 text-indigo-900 border-indigo-300"],
  ["won", "Customer won", "bg-green-100 text-green-900 border-green-300"],
  ["lost", "Not interested", "bg-rose-100 text-rose-900 border-rose-300"],
  ["do_not_contact", "Do not contact", "bg-red-100 text-red-900 border-red-300"],
] as const;
export type Stage = typeof stages[number][0];
export type CqcLocation = {
  id: string; name: string; address: string; postcode: string; region: string;
  localAuthority: string; phone: string; website: string; serviceTypes: string;
  specialisms: string; activities: string; rating: string; reportDate: string;
  registeredOn: string | null; registrationStatus: string; beds: string; latitude?:number|null; longitude?:number|null; deregisteredOn?:string|null;
};
export type CqcProvider = {
  provider_id: string; provider_name: string; provider_type: string;
  registered_on: string | null; latest_location_registration: string | null;
  search_text: string; regions: string; service_types: string;
  locations: CqcLocation[];
};
export type Activity = { at: string; actor: string; stage: Stage; note: string; follow_up_on: string | null; channel: string };
export type Prospect = CqcProvider & {
  stage: Stage; follow_up_on: string | null; version: number; history: Activity[];
  imported_at: string;
  newly_registered: boolean;
  cqc_synced_at: string|null; cqc_details: {status?:string;address?:string;postcode?:string;region?:string;phone?:string;website?:string;ownership?:string;activities?:string;reportDate?:string;rating?:string;deregisteredOn?:string|null;locationCount?:number|null};
  cqc_provider_id: string | null; lead_source: LeadSource; source_url: string; manager_name: string; manager_source_url: string; contact_name: string; contact_role: string; business_email: string; business_phone: string; business_website: string; business_address: string; business_postcode: string; business_region: string; business_service_type: string; estimated_annual_value_pence: number; created_at: string;
};
export function dateOnly(value: string): string | null {
  const s = value.trim();
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  const iso = m ? m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0") : /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(s) ? s.slice(0,10) : "";
  const d = new Date(iso+"T00:00:00Z");
  return iso && !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === iso ? iso : null;
}
export const registrationPeriods = [7,30,60,90] as const;
export type RegistrationPeriod = typeof registrationPeriods[number];

// Calendar days in England, including today. UTC arithmetic on a date-only
// value avoids DST changes shortening or extending the selected date range.
export function registrationDateWindow(days: RegistrationPeriod, now = new Date()): {from:string;to:string} {
  const parts = new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p=>p.type===type)?.value;
  const to = [part("year"),part("month"),part("day")].join("-");
  const start = new Date(to+"T00:00:00Z");
  start.setUTCDate(start.getUTCDate()-days+1);
  return {from:start.toISOString().slice(0,10),to};
}

export function registrationDateFilter(params: URLSearchParams, now = new Date()) {
  const dateField = params.get("dateKind")==="location"?"latest_location_registration":"registered_on";
  const period = params.get("registrationPeriod");
  const preset = registrationPeriods.find(days=>String(days)===period);
  if(preset) return {dateField,...registrationDateWindow(preset,now)};
  if(period&&period!=="custom") throw new Error("Invalid registration period.");
  // Existing from/to query parameters continue to work when no preset is set.
  const rawFrom=params.get("from")??"";
  const rawTo=params.get("to")??"";
  const from=dateOnly(rawFrom),to=dateOnly(rawTo);
  if((rawFrom&&!from)||(rawTo&&!to)) throw new Error("Invalid registration date.");
  if(from&&to&&from>to) throw new Error("Registration start date must not be after the end date.");
  return {dateField,from,to};
}

export function isNewlyRegistered(date: string|null, status: string|undefined, window: {from:string;to:string}): boolean {
  return !!date&&date>=window.from&&date<=window.to&&status?.trim().toLowerCase()!=="deregistered";
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i=0; i<input.length; i++) {
    const c=input[i];
    if(c === '"') {
      if(quoted && input[i+1] === '"') { cell+='"'; i++; }
      else if(quoted || cell === "") quoted=!quoted;
      else cell+=c;
    } else if(!quoted && c===',') { row.push(cell); cell=""; }
    else if(!quoted && (c==='\n'||c==='\r')) {
      if(c==='\r' && input[i+1]==='\n') i++;
      row.push(cell); if(row.some(v=>v.trim())) rows.push(row); row=[]; cell="";
    } else cell+=c;
  }
  if(quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(cell); if(row.some(v=>v.trim())) rows.push(row);
  return rows;
}
const normalize=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,"");
const validId=(v:string)=>/^[A-Za-z0-9-]{1,80}$/.test(v);
export function safeWebsite(value: string): string {
  if (!value.trim()) return "";
  try { const url=new URL(/^https?:\/\//i.test(value)?value:"https://"+value);
    return ["http:","https:"].includes(url.protocol)&&!url.username&&!url.password&&url.hostname.includes(".")?url.href:"";
  } catch {return "";}
}
export function importDirectory(text:string): { providers:CqcProvider[]; skipped:number; columns:string[]; dateColumns:boolean } {
  const rows=parseCsv(text);
  const providerIdHeaders=["Provider ID","CQC Provider ID","CQC Provider ID (for office use only)"];
  const locationIdHeaders=["Location ID","CQC Location ID","CQC Location ID (for office use only)"];
  const providerIdKeys=providerIdHeaders.map(normalize),locationIdKeys=locationIdHeaders.map(normalize);
  const headerIndex=rows.findIndex(r=>r.some(c=>providerIdKeys.includes(normalize(c)))&&r.some(c=>locationIdKeys.includes(normalize(c))));
  if(headerIndex<0) throw new Error("Expected CQC Provider ID and Location ID columns. Download the care directory CSV from CQC.");
  const columns=rows[headerIndex]; const headers=columns.map(normalize);
  const index=(...keys:string[])=>keys.map(normalize).map(k=>headers.indexOf(k)).find(i=>i>=0)??-1;
  const grouped=new Map<string,CqcProvider>(); let skipped=0;
  for(const row of rows.slice(headerIndex+1)){
    const pick=(...keys:string[])=> (row[index(...keys)]??"").trim().slice(0,2000);
    const pid=pick(...providerIdHeaders); const lid=pick(...locationIdHeaders);
    const name=pick("Provider Name","Registered Provider Name","Provider");
    if(!validId(pid)||!validId(lid)||!name){skipped++;continue;}
    const status=pick("Location Registration Status","Registration Status");
    const location:CqcLocation={
      id:lid,name:pick("Location Name","Name"),address:[pick("Location Address","Address","Location Address Line 1","Location Address 1","Address Line 1"),pick("Location Address Line 2","Location Address 2","Address Line 2"),pick("Location Town City","Location Town","Town City","Town","City"),pick("Location County","County")].filter(Boolean).join(", "),
      postcode:pick("Location Postcode","Postcode","Postal Code"), region:pick("Location Region","Region"), localAuthority:pick("Location Local Authority","Local Authority","Local Authority Name"),
      phone:pick("Location Phone Number","Location Telephone Number","Location Telephone","Phone Number","Telephone","Phone"), website:safeWebsite(pick("Location Website","Location Website Address","Website","Provider Website","Service's website (if available)")),
      serviceTypes:pick("Service Types","Service Type","Location Service Types","Location Service Type","Type of Service"),
      specialisms:pick("Specialisms","Specialism","Location Specialisms","Service User Bands","Specialisms/services"),activities:pick("Regulated Activities","Location Regulated Activities"),
      rating:pick("Overall Rating","Location Overall Rating","Rating"),reportDate:pick("Report Publication Date","Latest Report Publication Date","Last Inspection Date","Last Check Date","Date of latest check"),
      registeredOn:dateOnly(pick("Location Registration Date","Location Registration Start Date","Location Start Date","Registration Date")),registrationStatus:status,beds:pick("Number of Beds","Care Home Beds","Number of Care Home Beds","Beds")
    };
    let p=grouped.get(pid);
    if(!p){p={provider_id:pid,provider_name:name,provider_type:pick("Provider Type","Provider Type Description","Organisation Type","Provider Organisation Type","Sector"),registered_on:null,latest_location_registration:null,search_text:"",regions:"",service_types:"",locations:[]};grouped.set(pid,p);}
    p.registered_on=p.registered_on??dateOnly(pick("Provider Registration Date","Provider Registration Start Date","Provider Start Date"));
    if(!p.locations.some(l=>l.id===lid))p.locations.push(location);
  }
  for(const p of grouped.values()){
    const unique=(values:string[])=>[...new Set(values.filter(Boolean))].join(" | ");
    p.regions=unique(p.locations.map(l=>l.region));
    p.service_types=unique(p.locations.map(l=>l.serviceTypes));
    p.latest_location_registration=p.locations.map(l=>l.registeredOn).filter((v):v is string=>!!v).sort().at(-1)??null;
    p.search_text=[p.provider_name,p.provider_type,p.provider_id,...p.locations.flatMap(l=>[l.name,l.postcode,l.address,l.region,l.localAuthority,l.specialisms,l.serviceTypes])].join(" ").slice(0,30000);
  }
  return {providers:[...grouped.values()],skipped,columns,dateColumns:index("Provider Registration Date","Provider Registration Start Date","Provider Start Date","Location Registration Date","Location Registration Start Date","Location Start Date","Registration Date")>=0};
}
export const cqcProviderUrl=(id:string)=>"https://www.cqc.org.uk/provider/"+encodeURIComponent(id);
export const cqcLocationUrl=(id:string)=>"https://www.cqc.org.uk/location/"+encodeURIComponent(id);

export const leadSources = [["cqc","CQC directory"],["manual","Manual"],["research","Research"],["linkedin","LinkedIn"],["conference","Conference / event"],["referral","Referral"],["inbound","Website enquiry"],["existing_relationship","Existing relationship"],["other","Other"]] as const;
export type LeadSource = typeof leadSources[number][0];
