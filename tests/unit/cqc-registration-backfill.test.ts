import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import type { NextRequest } from "next/server";
const mocks=vi.hoisted(()=>({access:vi.fn(),rpc:vi.fn(),provider:vi.fn()}));
vi.mock("@/lib/core/sales/server",()=>({
  salesAccess:mocks.access,
  reply:(body:unknown,status=200)=>Response.json(body,{status}),
}));
vi.mock("@/lib/core/sales/cqcClient",()=>({
  cqcClient:()=>({provider:mocks.provider}),
  CqcHttpError:class extends Error{constructor(public status:number,message:string){super(message);}},
}));
import { POST } from "@/app/api/core/sales/cqc-sync/route";
import { CqcHttpError } from "@/lib/core/sales/cqcClient";
const request=(limit=20)=>new Request("https://castodia.test/api/core/sales/cqc-sync",{method:"POST",body:JSON.stringify({kind:"registration",limit})}) as NextRequest;
async function post(req:NextRequest){
  const response=await POST(req);
  if(!response)throw new Error("Missing route response");
  return response;
}
beforeEach(()=>{
  vi.resetAllMocks();vi.stubEnv("CASTODIA_CQC_SUBSCRIPTION_KEY","test");
  mocks.access.mockResolvedValue({db:{rpc:mocks.rpc},actor:"owner"});
  mocks.rpc.mockImplementation(async (name:string)=>{
    if(name==="crm_cqc_api_claim")return {data:true,error:null};
    if(name==="crm_cqc_registration_candidates")return {data:["1-1","1-2","1-3"],error:null};
    return {data:3,error:null};
  });
});
afterEach(()=>vi.unstubAllEnvs());
describe("registration backfill",()=>{
  it("saves genuine provider dates, null dates and 404 outcomes without creating leads",async()=>{
    mocks.provider.mockResolvedValueOnce({registeredOn:"2026-12-29",status:"Registered"}).mockResolvedValueOnce({registeredOn:null,status:"Deregistered"}).mockRejectedValueOnce(new CqcHttpError(404,"Not found"));
    const response=await post(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({processed:3,dated:1,unavailable:2});
    expect(mocks.rpc).toHaveBeenCalledWith("crm_cqc_registration_save",{token:expect.any(String),results:[
      {id:"1-1",registeredOn:"2026-12-29",status:"dated",registrationStatus:"Registered"},{id:"1-2",registeredOn:null,status:"date_unavailable",registrationStatus:"Deregistered"},{id:"1-3",registeredOn:null,status:"not_found"}]});
    expect(mocks.rpc).toHaveBeenLastCalledWith("crm_cqc_api_release",{token:expect.any(String)});
  });
  it("retains completed lookups and stops on a rate limit",async()=>{
    mocks.provider.mockResolvedValueOnce({registeredOn:"2026-12-29",status:"Registered"}).mockRejectedValueOnce(new CqcHttpError(429,"Rate limit"));
    expect((await post(request())).status).toBe(503);
    expect(mocks.provider).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).toHaveBeenCalledWith("crm_cqc_registration_save",{token:expect.any(String),results:[{id:"1-1",registeredOn:"2026-12-29",status:"dated",registrationStatus:"Registered"}]});
    expect(mocks.rpc).toHaveBeenLastCalledWith("crm_cqc_api_release",{token:expect.any(String)});
  });
  it("rejects excessive batches and concurrent pulls before calling CQC",async()=>{
    expect((await post(request(21))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({data:false,error:null});
    expect((await post(request())).status).toBe(409);
    expect(mocks.provider).not.toHaveBeenCalled();
  });
  it("does not access CQC or the database for unauthorised requests",async()=>{
    mocks.access.mockResolvedValueOnce({error:new Response(null,{status:403})});
    expect((await post(request())).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();expect(mocks.provider).not.toHaveBeenCalled();
  });
});
