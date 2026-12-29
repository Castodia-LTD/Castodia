import type { ProviderDetails } from "./cqcSync";

export const BACKFILL_BATCH_LIMIT=2000;
export const BACKFILL_REQUEST_LIMIT=100;
export const BACKFILL_MICROBATCH_LIMIT=10;

export function retryAfterSeconds(header:string|null, now=Date.now()):number {
  if(!header) return 60;
  const value=header.trim();
  const seconds=/^\d+$/.test(value)?Number(value):(Date.parse(value)-now)/1000;
  return Number.isFinite(seconds)?Math.max(60,Math.min(604800,Math.ceil(seconds))):60;
}
export class CqcHttpError extends Error {
  constructor(message:string,public readonly status:number,public readonly retrySeconds:number=60){super(message);this.name="CqcHttpError";}
}
export type BackfillOutcome=
  | {id:string;kind:"ok";registeredOn:string|null;providerStatus:string}
  | {id:string;kind:"not_found"|"auth"|"retry"}
  | {id:string;kind:"rate_limit";retrySeconds:number};

export function backfillFailure(id:string,error:unknown):BackfillOutcome{
  if(error instanceof CqcHttpError){
    if(error.status===401||error.status===403)return {id,kind:"auth"};
    if(error.status===404||error.status===410)return {id,kind:"not_found"};
    if(error.status===429)return {id,kind:"rate_limit",retrySeconds:error.retrySeconds};
  }
  return {id,kind:"retry"};
}
export async function fetchRegistration(id:string,provider:(id:string)=>Promise<ProviderDetails>):Promise<BackfillOutcome>{
  try{
    const result=await provider(id);
    if(result.id!==id)throw new Error("CQC identity mismatch");
    return {id,kind:"ok",registeredOn:result.registeredOn,providerStatus:result.status};
  }catch(e){return backfillFailure(id,e);}
}
