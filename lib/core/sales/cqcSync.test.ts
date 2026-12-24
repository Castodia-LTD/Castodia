import { describe,expect,it } from "vitest";
import { advance,parseChanges,mapProvider,mapLocation,unfilteredSyncUpdate,cqcChangeParams } from "./cqcSync";
const cursor={start:"2026-12-01T00:00:00Z",end:"2026-12-02T00:00:00Z",page:1,offset:0};
describe("CQC sync",()=>{
 it("uses whole-second UTC timestamps with contiguous boundaries and fixed pagination",()=>{
   const first=cqcChangeParams({...cursor,start:"2026-12-01T00:00:00.248+00:00",end:"2026-12-02T00:00:00.248+00:00"});
   const second=cqcChangeParams({...cursor,start:"2026-12-02T00:00:00.248Z",end:"2026-12-03T00:00:00.248Z",page:2});
   expect(first.get("startTimestamp")).toBe("2026-12-01T00:00:00Z");expect(first.get("endTimestamp")).toBe(second.get("startTimestamp"));expect(second.get("page")).toBe("2");expect(second.get("perPage")).toBe("10");
   expect(()=>cqcChangeParams({...cursor,start:"invalid"})).toThrow();
 });
 it("uses fixed-size page and durable offset",()=>{
   const page=parseChanges({page:1,perPage:10,totalPages:2,changes:["1-1","1-2","1-3"]},cursor);
   expect(advance(cursor,page,2)).toEqual({page:1,offset:2,complete:false});
   expect(advance({...cursor,offset:2},page,1)).toEqual({page:2,offset:0,complete:false});
   expect(advance({...cursor,page:2},{ids:[],totalPages:2},0).complete).toBe(true);
 });
 it("rejects mismatched response and identity",()=>{
   expect(()=>parseChanges({page:2,perPage:10,totalPages:2,changes:[]},cursor)).toThrow();
   expect(()=>mapProvider({providerId:"1-2",name:"Other"},"1-1")).toThrow();
 });
 it("maps registration dates and business fields without importing named contacts",()=>{
   const p=mapProvider({providerId:"1-1",name:"Synthetic Care",type:"Social Care Org",registrationStatus:"Registered",region:"South West",registrationDate:"2026-12-01",mainPhoneNumber:"01234567890",contacts:[{personGivenName:"Fixture"}]},"1-1");
   const l=mapLocation({locationId:"1-2",providerId:"1-1",name:"Synthetic location",registrationStatus:"Registered",region:"South West",gacServiceTypes:[{name:"Supported living"}],registrationDate:"2026-12-02"},"1-2");
   expect(p.registeredOn).toBe("2026-12-01");expect(l.location.registeredOn).toBe("2026-12-02");expect(JSON.stringify(p)).not.toContain("Fixture");expect(unfilteredSyncUpdate(p,l.location)).toEqual({provider:p,location:l.location,allow_new:true});
 });
 it("retains all valid provider and location changes regardless of region, type or registration status",()=>{
   const p=mapProvider({providerId:"1-3",name:"National provider",type:"Healthcare",registrationStatus:"Deregistered",region:"North East"},"1-3");
   const l=mapLocation({locationId:"1-4",providerId:"1-3",name:"National site",registrationStatus:"Deregistered",region:"London"},"1-4");
   expect(unfilteredSyncUpdate(p)).toEqual({provider:p,location:null,allow_new:true});
   expect(unfilteredSyncUpdate(p,l.location)).toEqual({provider:p,location:l.location,allow_new:true});
   expect(unfilteredSyncUpdate({...p,region:"",status:"",type:""}).allow_new).toBe(true);
 });
});
