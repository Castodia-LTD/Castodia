import { dateOnly,safeWebsite,type CqcLocation } from "./cqc";
export type FeedKind="provider"|"location";
export type Cursor={start:string;end:string;page:number;offset:number};
export type ProviderDetails={id:string;name:string;type:string;status:string;registeredOn:string|null;deregisteredOn:string|null;address:string;postcode:string;region:string;phone:string;website:string;ownership:string;activities:string;reportDate:string;rating:string;latitude:number|null;longitude:number|null;locationCount:number|null};
export type SyncUpdate={provider:ProviderDetails;location:CqcLocation|null;allow_new:boolean};
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x&&typeof x==="object"&&!Array.isArray(x)?x as Obj:{};
const str=(x:unknown)=>typeof x==="string"?x.trim().slice(0,2000):"";
const num=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:null;
const arr=(x:unknown)=>Array.isArray(x)?x:[];
const names=(x:unknown)=>[...new Set(arr(x).map(v=>typeof v==="string"?str(v):str(obj(v).name)||str(obj(v).type)).filter(Boolean))].join(" | ").slice(0,5000);
const address=(o:Obj)=>[o.postalAddressLine1,o.postalAddressLine2,o.postalAddressTownCity,o.postalAddressCounty].map(str).filter(Boolean).join(", ");
export function cqcId(x:unknown):string{if(typeof x!=="string"||!/^[A-Za-z0-9-]{1,80}$/.test(x)||/^manual-|^cqc-/i.test(x))throw new Error("Unexpected CQC identity.");return x;}
export function mapProvider(raw:unknown,expected:string):ProviderDetails{
  const o=obj(raw);const id=cqcId(o.providerId);const name=str(o.name);
  if(id!==expected||!name)throw new Error("Unexpected CQC provider response.");
  return {id,name,type:str(o.type),status:str(o.registrationStatus),registeredOn:dateOnly(str(o.registrationDate)),deregisteredOn:dateOnly(str(o.deregistrationDate)),address:address(o),postcode:str(o.postalCode),region:str(o.region),phone:str(o.mainPhoneNumber),website:safeWebsite(str(o.website)),ownership:str(o.ownershipType),activities:names(o.regulatedActivities),reportDate:str(obj(o.lastReport).publicationDate),rating:str(obj(obj(o.currentRatings).overall).rating),latitude:num(o.onspdLatitude),longitude:num(o.onspdLongitude),locationCount:Array.isArray(o.locationIds)?o.locationIds.length:null};
}
export function mapLocation(raw:unknown,expected:string):{providerId:string;location:CqcLocation;type:string}{
  const o=obj(raw);const id=cqcId(o.locationId);const name=str(o.name);
  if(id!==expected||!name)throw new Error("Unexpected CQC location response.");
  return {providerId:cqcId(o.providerId),type:str(o.type),location:{id,name,address:address(o),postcode:str(o.postalCode),region:str(o.region),localAuthority:str(o.localAuthority),phone:str(o.mainPhoneNumber),website:safeWebsite(str(o.website)),serviceTypes:[names(o.gacServiceTypes),names(o.locationTypes)].filter(Boolean).join(" | "),specialisms:names(o.specialisms),activities:names(o.regulatedActivities),rating:str(obj(obj(o.currentRatings).overall).rating),reportDate:str(obj(o.lastReport).publicationDate),registeredOn:dateOnly(str(o.registrationDate)),registrationStatus:str(o.registrationStatus),beds:String(num(o.numberOfBeds)??""),latitude:num(o.onspdLatitude),longitude:num(o.onspdLongitude),deregisteredOn:dateOnly(str(o.deregistrationDate))}};
}
export function isTarget(p:ProviderDetails,l?:CqcLocation,locationType=""):boolean{
  const region=l?.region||p.region;const care=[p.type,locationType,p.activities,l?.serviceTypes,l?.activities].join(" ");
  return /^registered$/i.test(p.status)&&(!l||/^registered$/i.test(l.registrationStatus))&&/^south west$/i.test(region)&&/social care|supported living|domiciliary|home\s*care|care home|residential|nursing home|personal care/i.test(care);
}
export const PER_PAGE=10;
// CQC accepts UTC whole-second timestamps. Flooring both boundaries preserves
// contiguous inclusive-start/exclusive-end windows, even for fractional DB cursors.
export function cqcChangeParams(cursor:Cursor):URLSearchParams {
  const format=(value:string)=>{const d=new Date(value);if(!Number.isFinite(d.getTime()))throw new Error('Invalid CQC cursor timestamp.');return d.toISOString().replace(/\.\d{3}Z$/,'Z');};
  const start=format(cursor.start),end=format(cursor.end);
  if(start>=end)throw new Error('CQC time window is too short; checkpoint retained.');
  return new URLSearchParams({startTimestamp:start,endTimestamp:end,page:String(cursor.page),perPage:String(PER_PAGE)});
}
export type ChangesPage={ids:string[];totalPages:number};
export function parseChanges(raw:unknown,cursor:Cursor):ChangesPage{
  const o=obj(raw);
  if(o.page!==cursor.page||o.perPage!==PER_PAGE||!Number.isInteger(o.totalPages)||Number(o.totalPages)<0||!Array.isArray(o.changes)||o.changes.length>PER_PAGE||cursor.offset>o.changes.length)throw new Error("Unexpected CQC change page; checkpoint retained.");
  if(o.changes.length===0&&(cursor.page<Number(o.totalPages)||cursor.offset!==0))throw new Error("Incomplete CQC change page; checkpoint retained.");
  return {ids:o.changes.map(cqcId),totalPages:Number(o.totalPages)};
}
export function advance(cursor:Cursor,changes:ChangesPage,processed:number):{page:number;offset:number;complete:boolean}{
  if(!Number.isInteger(processed)||processed<0||cursor.offset+processed>changes.ids.length)throw new Error("Invalid sync cursor.");
  const offset=cursor.offset+processed;
  if(offset<changes.ids.length)return {page:cursor.page,offset,complete:false};
  if(cursor.page<changes.totalPages)return {page:cursor.page+1,offset:0,complete:false};
  return {page:cursor.page,offset:0,complete:true};
}
