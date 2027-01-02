// Target categories are restricted to Castodia's current adult social care market.
// CSV labels and equivalent CQC Syndication service labels are matched as whole
// pipe-separated tokens, regardless of case or spacing. Do not filter ingestion.
export const targetMarketServiceTypes=[
  "Homecare agencies",
  "Residential homes",
  "Supported living",
  "Nursing homes",
  "Supported housing",
  "Shared lives",
  "Community services - Learning disabilities",
] as const;

const apiServiceAliases=[
  "Domiciliary care service","Domiciliary care services","Domiciliary care agency","Domiciliary care agencies","Domiciliary care",
  "Care home service without nursing","Care home services without nursing","Residential home",
  "Care home service with nursing","Care home services with nursing","Nursing home",
  "Supported living service","Supported living services",
  "Extra care housing service","Extra care housing services","Extra care housing",
  "Shared lives service","Shared lives services",
  "Community-based services for people with a learning disability","Community based services for people with a learning disability",
] as const;
export const targetMarketServiceLabels=[...targetMarketServiceTypes,...apiServiceAliases] as const;

// POSIX regex for Postgres' ~*. No raw input is interpolated: these are fixed
// known CQC labels. Empty service types remain visible until classified.
export const targetMarketPattern="(^[[:space:]]*$)|((^|[|])[[:space:]]*("+targetMarketServiceLabels.join("|")+")[[:space:]]*([|]|$))";

// Preserve manually sourced or previously worked leads and scheduled follow-ups.
// Quote the regexp for the PostgREST OR grammar, since it contains parentheses.
export const targetMarketOrFilter='lead_source.neq.cqc,stage.neq.new,follow_up_on.not.is.null,service_types.imatch."'+targetMarketPattern+'"';
