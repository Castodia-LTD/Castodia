import { describe,expect,it,vi } from "vitest";
import { BACKFILL_BATCH_LIMIT,BACKFILL_REQUEST_LIMIT,BACKFILL_MICROBATCH_LIMIT,CqcHttpError,backfillFailure,fetchRegistration,retryAfterSeconds } from "../../lib/core/sales/cqcBackfill";
import { mapProvider } from "../../lib/core/sales/cqcSync";

describe("CRM registration backfill",()=>{
  it("has bounded batch, rate and microbatch limits",()=>{
    expect(BACKFILL_BATCH_LIMIT).toBe(2000);
    expect(BACKFILL_REQUEST_LIMIT).toBe(100);
    expect(BACKFILL_MICROBATCH_LIMIT).toBe(10);
  });
  it("honours Retry-After seconds and HTTP-date headers",()=>{
    const now=Date.parse("2026-12-29T12:00:00Z");
    expect(retryAfterSeconds("120",now)).toBe(120);
    expect(retryAfterSeconds("Tue, 29 Dec 2026 12:02:30 GMT",now)).toBe(150);
    expect(retryAfterSeconds("5",now)).toBe(60);
    expect(retryAfterSeconds("bad",now)).toBe(60);
  });
  it("classifies authentication, rate limits, gone records and transient failures",()=>{
    for(const status of [401,403])expect(backfillFailure("1-1",new CqcHttpError("auth",status))).toEqual({id:"1-1",kind:"auth"});
    for(const status of [404,410])expect(backfillFailure("1-1",new CqcHttpError("gone",status))).toEqual({id:"1-1",kind:"not_found"});
    expect(backfillFailure("1-1",new CqcHttpError("limit",429,150))).toEqual({id:"1-1",kind:"rate_limit",retrySeconds:150});
    expect(backfillFailure("1-1",new Error("network"))).toEqual({id:"1-1",kind:"retry"});
  });
  it("uses exactly one provider lookup and returns only official date/status",async()=>{
    const provider=vi.fn().mockResolvedValue(mapProvider({providerId:"1-1",name:"Fixture",registrationDate:"2026-12-28",registrationStatus:"Registered"},"1-1"));
    expect(await fetchRegistration("1-1",provider)).toEqual({id:"1-1",kind:"ok",registeredOn:"2026-12-28",providerStatus:"Registered"});
    expect(provider).toHaveBeenCalledExactlyOnceWith("1-1");
  });
  it("leaves unknown dates unknown and rejects mismatched provider identity",async()=>{
    const missing=mapProvider({providerId:"1-1",name:"Fixture"},"1-1");
    expect(await fetchRegistration("1-1",async()=>missing)).toEqual({id:"1-1",kind:"ok",registeredOn:null,providerStatus:""});
    expect(await fetchRegistration("1-2",async()=>missing)).toEqual({id:"1-2",kind:"retry"});
  });
});
