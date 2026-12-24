import { describe,expect,it } from "vitest";
import { validateLead,validateCqcId } from "./manualLead";
const base={provider_name:"Example Care",lead_source:"research",estimated_annual_value_pence:300000};
describe("manual company leads",()=>{
  it("accepts a prospect without a CQC ID or personal details",()=>{
    const lead=validateLead(base);
    expect(lead.cqc_provider_id).toBeNull();expect(lead.stage).toBe("new");expect(lead.estimated_annual_value_pence).toBe(300000);
  });
  it("retains optional source and professional contact fields",()=>{
    const lead=validateLead({...base,source_url:"example.org",business_email:"info@example.org",manager_name:"Fixture Manager",manager_source_url:"example.org/manager",cqc_provider_id:"1-123456",business_region:"Devon"});
    expect(lead.manager_name).toBe("Fixture Manager");expect(lead.manager_source_url).toBe("https://example.org/manager");expect(lead.source_url).toBe("https://example.org/");expect(lead.business_email).toBe("info@example.org");expect(lead.cqc_provider_id).toBe("1-123456");
  });
  it("requires a name, supported source, integer pence and valid email/link",()=>{
    for(const patch of [{provider_name:" "},{lead_source:"unknown"},{estimated_annual_value_pence:-1},{estimated_annual_value_pence:1.1},{business_email:"invalid"},{source_url:"javascript:alert(1)"},{manager_source_url:"javascript:alert(1)"}])expect(()=>validateLead({...base,...patch})).toThrow();
  });
  it("requires a date for follow-up and clears dates on opt-outs",()=>{
    expect(()=>validateLead({...base,stage:"follow_up"})).toThrow();
    expect(validateLead({...base,stage:"follow_up",follow_up_on:"2027-01-05"}).follow_up_on).toBe("2027-01-05");
    expect(validateLead({...base,stage:"do_not_contact",follow_up_on:"2027-01-05"}).follow_up_on).toBeNull();
  });
  it("does not mistake internal manual IDs for CQC IDs",()=>expect(()=>validateCqcId("manual-abc")).toThrow());
});
