import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { NextRequest } from "next/server";
import { CqcHttpError } from "../../lib/core/sales/cqcBackfill";
import { mapProvider } from "../../lib/core/sales/cqcSync";
const {access,provider}=vi.hoisted(()=>({access:vi.fn(),provider:vi.fn()}));
vi.mock("@/lib/core/sales/server",()=>({salesAccess:access,reply:(body:unknown,status=200)=>Response.json(body,{status})}));
vi.mock("@/lib/core/sales/cqcClient",()=>({cqcClient:()=>({provider})}));
import { POST } from "../../app/api/core/sales/cqc-registration-backfill/route";
const request=(action:string)=>new NextRequest("http://localhost/api/core/sales/cqc-registration-backfill",{method:"POST",body:JSON.stringify({action})});
async function post(action:string){const response=await POST(request(action));if(!response)throw new Error("No response");return response;}
function fixture(){
  const rpc=vi.fn();
  access.mockResolvedValue({db:{rpc},actor:"fixture"});
  return rpc;
}
describe("CRM registration backfill API",()=>{
  beforeEach(()=>vi.stubEnv("CASTODIA_CQC_SUBSCRIPTION_KEY","fixture-key"));
  afterEach(()=>vi.unstubAllEnvs());
  it("claims distinct IDs and saves one response per ID without creating leads",async()=>{
    const rpc=fixture();
    rpc.mockResolvedValueOnce({data:{status:"claimed",ids:["1-1","1-2"]},error:null}).mockResolvedValueOnce({data:{status:"saved"},error:null});
    provider.mockResolvedValueOnce(mapProvider({providerId:"1-1",name:"Fixture",registrationStatus:"Registered",registrationDate:"2026-12-28"},"1-1")).mockRejectedValueOnce(new CqcHttpError("rate",429,120));
    expect((await post("step")).status).toBe(200);
    expect(provider.mock.calls).toEqual([["1-1"],["1-2"]]);
    expect(rpc.mock.calls[1][1]).toEqual({action:"finish",token:rpc.mock.calls[0][1].token,outcomes:[{id:"1-1",kind:"ok",registeredOn:"2026-12-28",providerStatus:"Registered"},{id:"1-2",kind:"rate_limit",retrySeconds:120}]});
  });
  it("does not call CQC when the database rate limiter asks it to wait",async()=>{
    const rpc=fixture();rpc.mockResolvedValueOnce({data:{status:"wait",waitMs:60000},error:null});
    expect(await (await post("step")).json()).toMatchObject({status:"wait",waitMs:60000});
    expect(provider).not.toHaveBeenCalled();
  });
  it("refuses duplicate or oversized claims before making external requests",async()=>{
    const rpc=fixture();
    rpc.mockResolvedValueOnce({data:{status:"claimed",ids:["1-1","1-1"]},error:null});
    expect((await post("step")).status).toBe(500);
    rpc.mockResolvedValueOnce({data:{status:"claimed",ids:Array.from({length:11},(_,i)=>"1-"+i)},error:null});
    expect((await post("step")).status).toBe(500);
    expect(provider).not.toHaveBeenCalled();
  });
  it("enforces owner access before any database or CQC calls",async()=>{
    const rpc=fixture();access.mockResolvedValue({error:Response.json({error:"Forbidden"},{status:403})});
    expect((await post("step")).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();expect(provider).not.toHaveBeenCalled();
  });
});
