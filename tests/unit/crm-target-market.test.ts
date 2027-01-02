import {beforeEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
const mocks=vi.hoisted(()=>({salesAccess:vi.fn(),from:vi.fn(),query:{select:vi.fn(),is:vi.fn(),or:vi.fn(),ilike:vi.fn(),eq:vi.fn(),gte:vi.fn(),lte:vi.fn(),order:vi.fn(),range:vi.fn()}}));
vi.mock("@/lib/core/sales/server",()=>({salesAccess:mocks.salesAccess,reply:(body:unknown,status=200)=>Response.json(body,{status})}));
import {GET} from "@/app/api/core/sales/route";
import {targetMarketOrFilter} from "@/lib/core/sales/market";
beforeEach(()=>{
  vi.resetAllMocks();
  const q=mocks.query;
  for(const key of ["select","is","or","ilike","eq","gte","lte","order"] as const)q[key].mockReturnValue(q);
  q.range.mockResolvedValue({data:[],count:0,error:null});
  mocks.from.mockReturnValue(q);
  mocks.salesAccess.mockResolvedValue({db:{from:mocks.from},actor:"test"});
});
async function get(query:string){
  const response=await GET(new NextRequest("https://castodia.test/api/core/sales?"+query));
  if(!response)throw new Error("Missing response");
  return response;
}
describe("market scope in CRM display",()=>{
  it("applies the target scope before pagination along with other filters",async()=>{
    expect((await get("market=target&region=South%20West&registrationPeriod=custom&from=2026-12-01")).status).toBe(200);
    const q=mocks.query;
    expect(q.or).toHaveBeenCalledWith(targetMarketOrFilter);
    expect(q.ilike).toHaveBeenCalledWith("combined_regions","%South West%");
    expect(q.gte).toHaveBeenCalledWith("registered_on","2026-12-01");
    expect(q.or.mock.invocationCallOrder[0]).toBeLessThan(q.range.mock.invocationCallOrder[0]);
  });
  it("does not restrict an explicit all-provider scope or a legacy request",async()=>{
    expect((await get("market=all")).status).toBe(200);
    expect((await get("id=cqc-example")).status).toBe(200);
    expect(mocks.query.or).not.toHaveBeenCalled();
  });
});
