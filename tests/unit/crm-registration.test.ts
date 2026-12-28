import { describe,it } from "vitest";
import assert from "node:assert/strict";
import { registrationDateWindow,registrationDateFilter,isNewlyRegistered,importDirectory } from "../../lib/core/sales/cqc";

const now = new Date("2026-12-28T12:00:00Z");
describe("CRM registration filters",()=>{
  it("calculates 7, 30, 60 and 90 inclusive calendar-day windows",()=>{
    assert.deepEqual(registrationDateWindow(7,now),{from:"2026-12-22",to:"2026-12-28"});
    assert.deepEqual(registrationDateWindow(30,now),{from:"2026-11-29",to:"2026-12-28"});
    assert.deepEqual(registrationDateWindow(60,now),{from:"2026-10-30",to:"2026-12-28"});
    assert.deepEqual(registrationDateWindow(90,now),{from:"2026-09-30",to:"2026-12-28"});
  });
  it("uses the London calendar day during BST and handles month/year boundaries",()=>{
    assert.deepEqual(registrationDateWindow(7,new Date("2026-07-01T23:30:00Z")),{from:"2026-06-26",to:"2026-07-02"});
    assert.deepEqual(registrationDateWindow(7,new Date("2027-01-02T10:00:00Z")),{from:"2026-12-27",to:"2027-01-02"});
    assert.deepEqual(registrationDateWindow(7,new Date("2028-03-03T10:00:00Z")),{from:"2028-02-26",to:"2028-03-03"});
  });
  it("defaults to provider registration, without a location-date fallback",()=>{
    assert.deepEqual(registrationDateFilter(new URLSearchParams("registrationPeriod=30"),now),{dateField:"registered_on",from:"2026-11-29",to:"2026-12-28"});
    assert.deepEqual(registrationDateFilter(new URLSearchParams("dateKind=location&registrationPeriod=7"),now),{dateField:"latest_location_registration",from:"2026-12-22",to:"2026-12-28"});
  });
  it("calculates relative bounds at request time and ignores stale custom dates for presets",()=>{
    const params=new URLSearchParams("registrationPeriod=7&from=2020-01-01&to=2020-01-02");
    assert.deepEqual(registrationDateFilter(params,now),{dateField:"registered_on",from:"2026-12-22",to:"2026-12-28"});
    assert.deepEqual(registrationDateFilter(params,new Date("2026-12-29T12:00:00Z")),{dateField:"registered_on",from:"2026-12-23",to:"2026-12-29"});
  });
  it("supports custom ranges, single bounds, legacy dates and any time",()=>{
    assert.deepEqual(registrationDateFilter(new URLSearchParams("registrationPeriod=custom&from=2026-11-01&to=2026-12-12"),now),{dateField:"registered_on",from:"2026-11-01",to:"2026-12-12"});
    assert.deepEqual(registrationDateFilter(new URLSearchParams("dateKind=location&from=2026-11-01"),now),{dateField:"latest_location_registration",from:"2026-11-01",to:null});
    assert.deepEqual(registrationDateFilter(new URLSearchParams("registrationPeriod=custom&to=2026-12-01"),now),{dateField:"registered_on",from:null,to:"2026-12-01"});
    assert.deepEqual(registrationDateFilter(new URLSearchParams(),now),{dateField:"registered_on",from:null,to:null});
  });
  it("rejects invalid periods, impossible dates and inverted custom ranges",()=>{
    assert.throws(()=>registrationDateFilter(new URLSearchParams("registrationPeriod=123456"),now),/Invalid registration period/);
    assert.throws(()=>registrationDateFilter(new URLSearchParams("registrationPeriod=custom&from=2026-02-30"),now),/Invalid registration date/);
    assert.throws(()=>registrationDateFilter(new URLSearchParams("from=2026-12-29&to=2026-12-28"),now),/must not be after/);
  });
  it("does not mislabel an old provider with a new location, or an undated manual lead",()=>{
    const {providers}=importDirectory("Provider ID,Provider Name,Location ID,Provider Registration Date,Location Registration Date\n1-1,Existing Care,1-2,2020-01-01,2026-12-28\n1-3,New Care,1-4,2026-12-25,2026-12-28\n1-5,Undated,1-6,,2026-12-28");
    const window=registrationDateWindow(30,now);
    assert.equal(isNewlyRegistered(providers[0].registered_on,"Registered",window),false);
    assert.equal(isNewlyRegistered(providers[1].registered_on,"Registered",window),true);
    assert.equal(isNewlyRegistered(providers[2].registered_on,undefined,window),false);
  });
  it("labels inclusively, excludes future dates and explicitly deregistered providers",()=>{
    const window=registrationDateWindow(30,now);
    for(const date of [window.from,window.to]) assert.equal(isNewlyRegistered(date,"Registered",window),true);
    for(const date of ["2026-11-28","2026-12-29",null]) assert.equal(isNewlyRegistered(date,"Registered",window),false);
    assert.equal(isNewlyRegistered(window.to,"Deregistered",window),false);
  });
});
