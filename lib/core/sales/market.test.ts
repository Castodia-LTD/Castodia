import { describe,expect,it } from "vitest";
import { targetMarketPattern,targetMarketOrFilter,targetMarketServiceTypes } from "./market";

// JavaScript equivalent of the POSIX whitespace class; PostgreSQL matching
// is additionally verified against representative pipe-delimited values.
const matches=(value:string)=>new RegExp(targetMarketPattern.replaceAll("[[:space:]]","\\s"),"i").test(value);
describe("Castodia target market",()=>{
  it("matches all seven agreed categories and mixed providers",()=>{
    expect(targetMarketServiceTypes).toHaveLength(7);
    for(const type of targetMarketServiceTypes)expect(matches(type)).toBe(true);
    expect(matches("Dentist| Homecare agencies | Doctors/GPs")).toBe(true);
    expect(matches("  supported living  ")).toBe(true);
  });
  it("matches the CQC API equivalents without matching unrelated categories",()=>{
    for(const name of ["Domiciliary care service","Care home services with nursing","Care home service without nursing","Extra care housing services","Supported living service"])expect(matches(name)).toBe(true);
    for(const name of ["Dentist","Doctors/GPs","Hospital|Ambulances","Unsupported living","Supported living research"])expect(matches(name)).toBe(false);
    expect(matches("")).toBe(true); // never discard an unclassified provider solely for missing data
  });
  it("uses a fixed quoted expression and preserves manual, worked and follow-up leads",()=>{
    expect(targetMarketOrFilter).toContain("lead_source.neq.cqc");
    expect(targetMarketOrFilter).toContain("stage.neq.new");
    expect(targetMarketOrFilter).toContain("follow_up_on.not.is.null");
    expect(targetMarketOrFilter).toContain('service_types.imatch."'+targetMarketPattern+'"');
  });
});
