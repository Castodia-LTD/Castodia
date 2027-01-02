import { describe, expect, it } from "vitest";
import { dateOnly, importDirectory, parseCsv, safeWebsite, registrationDateFilter } from "./cqc";
describe("CQC provider directory",()=>{
  it("parses BOM, quoted commas and embedded newlines",()=>{
    expect(parseCsv('\uFEFFa,b\r\n"hello, world","line 1\nline 2"\r\n')).toEqual([["a","b"],["hello, world","line 1\nline 2"]]);
  });
  it("groups locations by provider ID without treating location dates as provider dates",()=>{
    const result=importDirectory("Provider ID,Provider Name,Location ID,Location Name,Region,Location Registration Date,Service Type\n1-10,Example Ltd,1-20,Site One,South West,01/02/2026,Supported living\n1-10,Example Ltd,1-21,Site Two,South West,2026-03-01,Domiciliary care");
    expect(result.providers).toHaveLength(1);
    expect(result.providers[0].locations).toHaveLength(2);
    expect(result.providers[0].registered_on).toBeNull();
    expect(result.providers[0].latest_location_registration).toBe("2026-03-01");
  });
  it("reports unavailable dates and rejects unrecognised headers",()=>{
    expect(importDirectory("Provider ID,Provider Name,Location ID\n1-10,Example Ltd,1-20").dateColumns).toBe(false);
    expect(()=>importDirectory("Name,Address\nExample,Devon")).toThrow();
    expect(dateOnly("31/02/2026")).toBeNull();
  });
  it("rejects unsafe links",()=>{
    expect(safeWebsite("javascript:alert(1)")).toBe("");
    expect(safeWebsite("https://user:pass@example.org")).toBe("");
    expect(safeWebsite("example.org")).toBe("https://example.org/");
  });
  it("retains every valid provider and location regardless of region, service type or status",()=>{
    const result=importDirectory("Provider ID,Provider Name,Location ID,Region,Service Type,Location Registration Status\n1-10,North Provider,1-20,North East,Hospital,Deregistered\n1-11,South Provider,1-21,South West,Supported living,Registered\n1-12,London Provider,1-22,London,Domiciliary care,Archived");
    expect(result.providers).toHaveLength(3);
    expect(result.skipped).toBe(0);
    expect(result.providers[0].locations[0].registrationStatus).toBe("Deregistered");
  });
});

describe("Explicit CRM registration range",()=>{
  it("accepts an inclusive custom provider range and each single bound",()=>{
    const filter=(query:string)=>registrationDateFilter(new URLSearchParams(query));
    expect(filter("registrationPeriod=custom&from=2026-12-01&to=2026-12-31")).toEqual({dateField:"registered_on",from:"2026-12-01",to:"2026-12-31"});
    expect(filter("registrationPeriod=custom&from=2026-12-01")).toEqual({dateField:"registered_on",from:"2026-12-01",to:null});
    expect(filter("registrationPeriod=custom&to=2026-12-31")).toEqual({dateField:"registered_on",from:null,to:"2026-12-31"});
    expect(filter("")).toEqual({dateField:"registered_on",from:null,to:null});
  });
  it("keeps location dates separate and rejects reversed date ranges",()=>{
    expect(registrationDateFilter(new URLSearchParams("dateKind=location&registrationPeriod=custom&from=2026-12-01")).dateField).toBe("latest_location_registration");
    expect(()=>registrationDateFilter(new URLSearchParams("registrationPeriod=custom&from=2026-12-31&to=2026-12-01"))).toThrow();
  });
});

describe("Official CQC locations CSV (December 2026 format)",()=>{
  it("recognises the full office-use ID headings and associated fields after the preamble",()=>{
    const csv=[
      "CQC Locations data,,,,,,,,,,,,,,",
      ",,,,,,,,,,,,,,",
      "This data was produced on 23 December 2026,,,,,,,,,,,,,,",
      ",,,,,,,,,,,,,,",
      "Name,Also known as,Address,Postcode,Phone number,Service's website (if available),Service types,Date of latest check,Specialisms/services,Provider name,Local authority,Region,Location URL,CQC Location ID (for office use only),CQC Provider ID (for office use only)",
      "Synthetic Home,,Example Road,EX1 1AA,01234567890,example.org,Supported living,23/12/2026,Learning disabilities,Synthetic Care,Exeter,South West,https://www.cqc.org.uk/location/1-2,1-2,1-1",
      "Another Site,,Example Lane,EX2 2AA,,example.org,Domiciliary care,,Adults,Synthetic Care,Exeter,South West,https://www.cqc.org.uk/location/1-3,1-3,1-1"
    ].join("\n");
    const result=importDirectory(csv);
    expect(result.skipped).toBe(0);expect(result.providers).toHaveLength(1);
    expect(result.providers[0]).toMatchObject({provider_id:"1-1",provider_name:"Synthetic Care",registered_on:null,latest_location_registration:null});
    expect(result.providers[0].locations).toHaveLength(2);
    expect(result.providers[0].locations[0]).toMatchObject({id:"1-2",website:"https://example.org/",specialisms:"Learning disabilities",reportDate:"23/12/2026",registeredOn:null});
    expect(result.dateColumns).toBe(false);
  });
});
