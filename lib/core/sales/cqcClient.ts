import "server-only";
import { cqcId, mapProvider, mapLocation, parseChanges, cqcChangeParams, type Cursor,type FeedKind } from "./cqcSync";
import { CqcHttpError,retryAfterSeconds } from "./cqcBackfill";
const BASE="https://api.service.cqc.org.uk/public/v1/";
export function cqcClient(key:string){
  if(!key.trim())throw new Error("CQC API subscription key is not configured.");
  async function get(path:string,params?:URLSearchParams){
    const res=await fetch(BASE+path+(params?"?"+params.toString():""),{headers:{"Ocp-Apim-Subscription-Key":key.trim(),Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw new CqcHttpError(res.status===401||res.status===403?"CQC rejected the subscription credential. Verify it in the developer portal.":res.status===429?"CQC rate limit reached. Retry later.":"CQC returned HTTP "+res.status+". Checkpoint retained.",res.status,retryAfterSeconds(res.headers.get("Retry-After")));
    return res.json() as Promise<unknown>;
  }
  return {
    changes:async(kind:FeedKind,cursor:Cursor)=>parseChanges(await get("changes/"+kind,cqcChangeParams(cursor)),cursor),
    provider:async(id:string)=>mapProvider(await get("providers/"+encodeURIComponent(cqcId(id))),id),
    location:async(id:string)=>mapLocation(await get("locations/"+encodeURIComponent(cqcId(id))),id)
  };
}
