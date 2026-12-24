import { describe, expect, it } from "vitest";
import { dateOnly, importDirectory, parseCsv, safeWebsite } from "./cqc";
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
});
