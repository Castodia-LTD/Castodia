import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { NextRequest } from "next/server";

const {salesAccessMock}=vi.hoisted(()=>({salesAccessMock:vi.fn()}));
vi.mock("@/lib/core/sales/server",()=>({
  salesAccess:salesAccessMock,
  reply:(body:unknown,status=200)=>Response.json(body,{status}),
}));
import { GET } from "../../app/api/core/sales/route";

function fixture(){
  const query={
    select:vi.fn(),is:vi.fn(),ilike:vi.fn(),eq:vi.fn(),gte:vi.fn(),lte:vi.fn(),not:vi.fn(),order:vi.fn(),
    range:vi.fn().mockResolvedValue({error:null,count:51,data:[
      {provider_id:"recent",registered_on:"2026-12-27",cqc_details:{status:"Registered"}},
      {provider_id:"new-site",registered_on:"2020-01-01",latest_location_registration:"2026-12-28"},
    ]}),
  };
  for(const method of [query.select,query.is,query.ilike,query.eq,query.gte,query.lte,query.not,query.order]) method.mockReturnValue(query);
  const db={from:vi.fn().mockReturnValue(query)};
  salesAccessMock.mockResolvedValue({db,actor:"fixture"});
  return {db,query};
}
const request=(params:string)=>new NextRequest("http://localhost/api/core/sales?"+params);
async function get(params:string){
  const response=await GET(request(params));
  if(!response)throw new Error("CRM route returned no response.");
  return response;
}

describe("CRM registration filter API",()=>{
  beforeEach(()=>{vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));});
  afterEach(()=>vi.useRealTimers());

  it("applies provider date bounds, existing filters and newest-first ordering before pagination",async()=>{
    const {db,query}=fixture();
    const response=await get("registrationPeriod=7&stage=new&region=South%20West&registrationStatus=Registered&page=1");
    expect(response.status).toBe(200);
    expect(db.from).toHaveBeenCalledWith("crm_providers");
    expect(query.select).toHaveBeenCalledWith("*",{count:"exact"});
    expect(query.is).toHaveBeenCalledWith("merged_into",null);
    expect(query.ilike).toHaveBeenCalledWith("combined_regions","%South West%");
    expect(query.ilike).toHaveBeenCalledWith("cqc_details->>status","Registered");
    expect(query.eq).toHaveBeenCalledWith("stage","new");
    expect(query.gte).toHaveBeenCalledWith("registered_on","2026-12-22");
    expect(query.lte).toHaveBeenCalledWith("registered_on","2026-12-28");
    expect(query.order.mock.calls).toEqual([["registered_on",{ascending:false,nullsFirst:false}],["provider_id"]]);
    expect(query.range).toHaveBeenCalledWith(25,49);
    expect(query.gte.mock.invocationCallOrder[0]).toBeLessThan(query.range.mock.invocationCallOrder[0]);
    const body=await response.json();
    expect(body.count).toBe(51);
    expect(body.rows.map((row:{newly_registered:boolean})=>row.newly_registered)).toEqual([true,false]);
  });

  it("retains explicit location date searches independently of the badge",async()=>{
    const {query}=fixture();
    const response=await get("dateKind=location&registrationPeriod=custom&from=2026-12-01&to=2026-12-28");
    expect(response.status).toBe(200);
    expect(query.gte).toHaveBeenCalledExactlyOnceWith("latest_location_registration","2026-12-01");
    expect(query.lte).toHaveBeenCalledExactlyOnceWith("latest_location_registration","2026-12-28");
    expect(query.order).toHaveBeenNthCalledWith(1,"latest_location_registration",{ascending:false,nullsFirst:false});
    expect((await response.json()).rows[1].newly_registered).toBe(false);
  });

  it("does not add bounds for Any time, and rejects invalid ranges instead of silently widening the result",async()=>{
    const {query}=fixture();
    expect((await get("")).status).toBe(200);
    expect(query.gte).not.toHaveBeenCalled();
    expect(query.lte).not.toHaveBeenCalled();
    query.range.mockClear();
    const response=await get("registrationPeriod=custom&from=2026-12-28&to=2026-12-01");
    expect(response.status).toBe(400);
    expect(query.range).not.toHaveBeenCalled();
  });

  it("preserves the owner access guard",async()=>{
    const {db}=fixture();
    salesAccessMock.mockResolvedValue({error:Response.json({error:"Forbidden"},{status:403})});
    expect((await get("registrationPeriod=7")).status).toBe(403);
    expect(db.from).not.toHaveBeenCalled();
  });
});
