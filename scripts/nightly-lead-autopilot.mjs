#!/usr/bin/env node
// ── Nightly Lead Autopilot V2 (Quick + Overnight) ──
// Safe by default: no CRM write, no email send.

import fs from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";

const REVIEW_QUEUE_DIR = "/home/linziyao/.openclaw/review-queue";
const CRM_ROOT = process.env.AAA_CONVEYOR_CRM_ROOT || "/home/linziyao/work/AAAconveyor_crm";
async function loadCrmFirecrawlEnv() {
  for (const file of [".env.firecrawl.local", ".env.local", ".env"]) {
    const envPath = path.join(CRM_ROOT, file);
    try {
      const text = await fs.readFile(envPath, "utf8");
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const index = line.indexOf("=");
        if (index <= 0) continue;
        const key = line.slice(0, index).trim();
        let value = line.slice(index + 1).trim();
        if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
        if (process.env[key] === undefined || process.env[key] === "") process.env[key] = value;
      }
    } catch {}
  }
  const apiKey = process.env.FIRECRAWL_API_KEY || "";
  return {
    FIRECRAWL_CONFIG_LOADED: Boolean(apiKey),
    FIRECRAWL_KEY_PRESENT: Boolean(apiKey),
    FIRECRAWL_KEY_FINGERPRINT: apiKey ? createHash("sha256").update(apiKey).digest("hex").slice(0, 12) : "NOT_AVAILABLE",
    FIRECRAWL_BASE_URL: (process.env.FIRECRAWL_API_URL || "https://api.firecrawl.dev").replace(/\/+$/u, ""),
  };
}
const LOG_DIR = "/home/linziyao/.openclaw/logs/nightly-lead-autopilot";
const STATE_DIR = "/home/linziyao/.openclaw/runtime/nightly-lead-autopilot";
const SCRIPT_DIR = "/home/linziyao/.openclaw/extensions/dingtalk-src";
const PIPELINE_SCRIPT = path.join(SCRIPT_DIR, "scripts/provider-first-lead-discovery-dry-run.mjs");

// ── Country → Market mapping ──
function countryToMarket(country) {
  const map = {
    // Africa
    "south africa": "south_africa_conveyor", "kenya": "kenya_conveyor",
    "nigeria": "nigeria_conveyor", "ghana": "ghana_conveyor",
    "tanzania": "tanzania_conveyor", "egypt": "egypt_conveyor",
    "morocco": "morocco_conveyor", "botswana": "botswana_conveyor",
    "namibia": "namibia_conveyor", "zambia": "zambia_conveyor",
    "ethiopia": "ethiopia_conveyor", "uganda": "uganda_conveyor",
    "rwanda": "rwanda_conveyor", "angola": "angola_conveyor",
    "mozambique": "mozambique_conveyor", "algeria": "algeria_conveyor",
    "tunisia": "tunisia_conveyor", "senegal": "senegal_conveyor",
    "côte d'ivoire": "cote_divoire_conveyor", "cote d'ivoire": "cote_divoire_conveyor", "ivory coast": "cote_divoire_conveyor",
    // Middle East
    "united arab emirates": "uae_conveyor", "saudi arabia": "saudi_arabia_conveyor",
    "qatar": "qatar_conveyor", "oman": "oman_conveyor",
    "kuwait": "kuwait_conveyor", "bahrain": "bahrain_conveyor",
    "jordan": "jordan_conveyor", "iraq": "iraq_conveyor",
    "turkey": "turkey_conveyor",
    // Southeast Asia
    "indonesia": "indonesia_conveyor", "vietnam": "vietnam_conveyor",
    "thailand": "thailand_conveyor", "malaysia": "malaysia_conveyor",
    "philippines": "philippines_conveyor", "singapore": "singapore_conveyor",
    "cambodia": "cambodia_conveyor", "laos": "laos_conveyor",
    "myanmar": "myanmar_conveyor", "brunei": "brunei_conveyor",
    // South America
    "brazil": "brazil_conveyor", "chile": "chile_conveyor",
    "peru": "peru_conveyor", "colombia": "colombia_conveyor",
    "argentina": "argentina_conveyor", "ecuador": "ecuador_conveyor",
    "bolivia": "bolivia_conveyor", "paraguay": "paraguay_conveyor",
    "uruguay": "uruguay_conveyor",
    // Central & South Asia
    "kazakhstan": "kazakhstan_conveyor", "uzbekistan": "uzbekistan_conveyor",
    "kyrgyzstan": "kyrgyzstan_conveyor", "tajikistan": "tajikistan_conveyor",
    "pakistan": "pakistan_conveyor", "bangladesh": "bangladesh_conveyor",
    "sri lanka": "sri_lanka_conveyor", "nepal": "nepal_conveyor",
    // Eurasia
    "russia": "russia_conveyor",
  };
  const key = (country || "").toLowerCase().trim();
  return map[key] || `${key.replace(/\s+/g, "_")}_conveyor`;
}

// ── Country evidence detection ──
function detectCountryFromDomain(domain) {
  const tld = (domain || "").toLowerCase().split(".").pop();
  const tldMap = {
    za:"South Africa",ke:"Kenya",ae:"United Arab Emirates",sa:"Saudi Arabia",
    ng:"Nigeria",gh:"Ghana",tz:"Tanzania",eg:"Egypt",ma:"Morocco",
    bw:"Botswana",na:"Namibia",zm:"Zambia",ru:"Russia",
    id:"Indonesia",vn:"Vietnam",th:"Thailand",my:"Malaysia",ph:"Philippines",
    sg:"Singapore",kh:"Cambodia",la:"Laos",mm:"Myanmar",bn:"Brunei",
    qa:"Qatar",om:"Oman",kw:"Kuwait",bh:"Bahrain",jo:"Jordan",iq:"Iraq",tr:"Turkey",
    br:"Brazil",cl:"Chile",pe:"Peru",ar:"Argentina",ec:"Ecuador",
    bo:"Bolivia",py:"Paraguay",uy:"Uruguay",
    et:"Ethiopia",ug:"Uganda",rw:"Rwanda",ao:"Angola",mz:"Mozambique",
    dz:"Algeria",tn:"Tunisia",sn:"Senegal",ci:"Côte d'Ivoire",
    kz:"Kazakhstan",uz:"Uzbekistan",kg:"Kyrgyzstan",tj:"Tajikistan",
    pk:"Pakistan",bd:"Bangladesh",lk:"Sri Lanka",np:"Nepal",
  };
  return tldMap[tld] || null;
}

function detectCountryFromWebsite(website) {
  if (!website) return null;
  const lower = website.toLowerCase();
  // Africa
  if (lower.includes(".co.za")||lower.includes(".za")) return "South Africa";
  if (lower.includes(".co.ke")||lower.includes(".ke")) return "Kenya";
  if (lower.includes(".ng")) return "Nigeria"; if (lower.includes(".gh")) return "Ghana";
  if (lower.includes(".tz")) return "Tanzania"; if (lower.includes(".eg")) return "Egypt";
  if (lower.includes(".ma")) return "Morocco"; if (lower.includes(".bw")) return "Botswana";
  if (lower.includes(".na")) return "Namibia"; if (lower.includes(".zm")) return "Zambia";
  if (lower.includes(".et")) return "Ethiopia"; if (lower.includes(".ug")) return "Uganda";
  if (lower.includes(".rw")) return "Rwanda"; if (lower.includes(".ao")) return "Angola";
  if (lower.includes(".mz")) return "Mozambique"; if (lower.includes(".dz")) return "Algeria";
  if (lower.includes(".tn")) return "Tunisia"; if (lower.includes(".sn")) return "Senegal";
  if (lower.includes(".ci")) return "Côte d'Ivoire";
  // Middle East
  if (lower.includes(".ae")) return "United Arab Emirates"; if (lower.includes(".sa")) return "Saudi Arabia";
  if (lower.includes(".qa")) return "Qatar"; if (lower.includes(".om")) return "Oman";
  if (lower.includes(".kw")) return "Kuwait"; if (lower.includes(".bh")) return "Bahrain";
  if (lower.includes(".jo")) return "Jordan"; if (lower.includes(".iq")) return "Iraq";
  if (lower.includes(".tr")) return "Turkey";
  // Southeast Asia
  if (lower.includes(".id")) return "Indonesia"; if (lower.includes(".vn")) return "Vietnam";
  if (lower.includes(".th")) return "Thailand"; if (lower.includes(".my")) return "Malaysia";
  if (lower.includes(".ph")) return "Philippines"; if (lower.includes(".sg")) return "Singapore";
  if (lower.includes(".kh")) return "Cambodia"; if (lower.includes(".la")) return "Laos";
  if (lower.includes(".mm")) return "Myanmar"; if (lower.includes(".bn")) return "Brunei";
  // South America
  if (lower.includes(".com.co")) return "Colombia"; if (lower.includes(".br")) return "Brazil";
  if (lower.includes(".cl")) return "Chile"; if (lower.includes(".pe")) return "Peru";
  if (lower.includes(".ar")) return "Argentina"; if (lower.includes(".ec")) return "Ecuador";
  if (lower.includes(".bo")) return "Bolivia"; if (lower.includes(".py")) return "Paraguay";
  if (lower.includes(".uy")) return "Uruguay";
  // Central & South Asia
  if (lower.includes(".kz")) return "Kazakhstan"; if (lower.includes(".uz")) return "Uzbekistan";
  if (lower.includes(".kg")) return "Kyrgyzstan"; if (lower.includes(".tj")) return "Tajikistan";
  if (lower.includes(".pk")) return "Pakistan"; if (lower.includes(".bd")) return "Bangladesh";
  if (lower.includes(".lk")) return "Sri Lanka"; if (lower.includes(".np")) return "Nepal";
  // Eurasia
  if (lower.includes(".ru")) return "Russia";
  return null;
}

const CRM_APPLIED = new Set(["beltingedge.com","brelko.com","tru-trac.com","bluebelt.co.za","conveyorbms.co.za","belttech.co.za","powercon.co.za","trucorubber.com","moretmining.com","beminindustries.co.za","facetengineering.co.za","neptek.com","flexicon.co.za","vertex-automation.co.za","cbgmhs.co.za","nationalconveyor.co.za","lorbrand.com","cgbelting.com","ts5mininggroup.co.za"]);
const PREVIOUS_NEEDS_REVIEW = new Set(["dbp.co.za","chiorino.com","jonermining.co.za","martin-eng.co.za","melco.co.za","multotec.com","interflexconveyors.com","cisjhb.co.za","conveyorsupplies.co.za","rubconindustrial.co.za","conveyco.co.za","jadec.co.za","belting.co.za","rocklanternmining.com","beltingandstructure.co.za","vicrobulk.co.za","megarollerafrica.com","mcseals.co.za","conveytrac.co.za","bulkmatic.co.za","bosworth.co.za"]);
const MASTER_EXCLUDED = new Set([...CRM_APPLIED,...PREVIOUS_NEEDS_REVIEW,"beckerminingsupplies.co.za","beltbrokers.co.za"]);

// SOUTH_AFRICA_SEED: domains that appear across all country searches due to pipeline seed
const SA_SEED_DOMAINS = new Set(["conticon.co.za","trcbelting.co.za","southernbelting.co.za","dbp.co.za","conveyorbelting.co.za","flexco.co.za","chiorino.com","lorbrand.com","melco.co.za","martin-eng.co.za","jonermining.co.za","ts5mininggroup.co.za","multotec.com","cmasa.co.za","renpromining.co.za","conveytrac.co.za","cgbelting.com","conveyorsolution.com","interflexconveyors.com","megarollerafrica.com","rhamequipment.co.za","nationalconveyor.co.za"]);

// ── Email classification ──
const PUBLIC_EMAIL_DOMAINS = new Set(["gmail.com","yahoo.com","yahoo.co.za","outlook.com","hotmail.com","live.com","icloud.com","protonmail.com","aol.com","mail.com","gmx.com","gmx.de","web.de","yandex.com","qq.com","163.com","126.com","sina.com","naver.com","daum.net","hanmail.net","rediffmail.com","zoho.com"]);

function isPublicEmail(email) {
  if (!email) return false;
  const domain = email.split("@")[1]?.toLowerCase() || "";
  return PUBLIC_EMAIL_DOMAINS.has(domain);
}

function emailDomainMatch(email, websiteDomain) {
  if (!email || !websiteDomain) return { status: "unknown", match: false };
  const ed = email.split("@")[1]?.toLowerCase() || "";
  const wd = (websiteDomain || "").toLowerCase();
  if (ed === wd) return { status: "exact_match", match: true };
  if (ed.endsWith("." + wd) || wd.endsWith("." + ed)) return { status: "related_domain", match: true };
  return { status: "mismatch", match: false };
}

// ── Scoring + Tier classification ──
function scoreCandidate(c) {
  let s = 0;
  const reasons = [];
  const risks = [];

  if (c.companyName) { s += 10; reasons.push("hasCompanyName"); }
  if (c.website) { s += 20; reasons.push("hasWebsite"); }
  // website reachable implied by pipeline
  if (c.website) { s += 10; reasons.push("websiteReachable"); }

  // Relevance (conveyor / mining signal)
  const targetFit = (c.targetFit || "").toLowerCase();
  const hasStrongRelevance = targetFit.includes("distributor") || targetFit.includes("supplier") || targetFit.includes("industrial") || targetFit.includes("importer");
  if (hasStrongRelevance) { s += 20; reasons.push("strongRelevance"); }
  else { s += 10; reasons.push("mediumRelevance"); }

  // Email scoring
  if (c.primaryEmail) { s += 20; reasons.push("hasPrimaryEmail"); }
  if (c.emailMxValid) { s += 10; reasons.push("mxPass"); }

  // Email domain matching
  const emailDomainResult = emailDomainMatch(c.primaryEmail, c.domain);
  if (emailDomainResult.status === "exact_match") { s += 15; reasons.push("emailExactDomainMatch"); }
  else if (emailDomainResult.status === "related_domain") { s += 5; reasons.push("emailRelatedDomain"); }

  // Country scoring
  if (c.countryMatch) { s += 20; reasons.push("countryTldMatch"); }
  else if ((c.detectedCountry || "Unknown") !== "Unknown") { s -= 5; risks.push("countryWeak"); }

  // Contact page bonus
  if (c.emailSourceUrlFound) { s += 8; reasons.push("contactPageExists"); }
  if (c.targetFit) { s += 8; reasons.push("productAboutPageExists"); }

  // Penalties
  if (isPublicEmail(c.primaryEmail)) { s -= 15; risks.push("publicEmail"); }
  if (emailDomainResult.status === "mismatch") { s -= 20; risks.push("emailDomainMismatch"); }
  else if (emailDomainResult.status === "unknown") { s -= 10; risks.push("emailDomainUncertain"); }
  if (!c.primaryEmail) { s -= 25; risks.push("noPublicEmail"); }
  if (!c.countryMatch && (c.detectedCountry || "Unknown") !== "Unknown") { s -= 5; }

  const tier = s >= 75 && !risks.includes("publicEmail") && !risks.includes("emailDomainMismatch") && emailDomainResult.match && c.countryMatch ? "auto_send_ready"
    : s >= 35 ? "needs_review"
    : "excluded";

  return {
    score: Math.max(0, Math.min(100, s)),
    tier,
    autoSendReady: tier === "auto_send_ready",
    safeForAutoOutreach: tier === "auto_send_ready",
    reasons,
    riskFlags: risks,
    emailDomainStatus: emailDomainResult.status,
  };
}

function parseArgs(argv=process.argv.slice(2)){
  const a={market:"south_africa_conveyor",mode:"safe",searchMode:"overnight",targetNewApproval:20,maxRuntimeHours:8,maxRuntimeMinutes:0,maxProviderCalls:18,candidatePoolLimit:50,fetchConcurrency:4,mxConcurrency:4,stopWhenSelectedReachesTarget:false,dryRun:false,allowRealCrmWrite:false,includePreviousNeedsReview:false,country:"South Africa",crmUiRunId:null};
  for(let i=0;i<argv.length;i++){const k=argv[i],v=argv[i+1];
    if(k==="--market"&&v){a.market=v;i++}else if(k==="--mode"&&v){a.mode=v;i++}
    else if(k==="--search-mode"&&v){a.searchMode=v;i++}else if(k==="--crm-ui-run-id"&&v){a.crmUiRunId=v;i++}
    else if(k==="--target-new-approval"&&v){a.targetNewApproval=parseInt(v,10)||a.targetNewApproval;i++}
    else if(k==="--max-runtime-hours"&&v){a.maxRuntimeHours=parseInt(v,10)||a.maxRuntimeHours;i++}
    else if(k==="--max-runtime-minutes"&&v){a.maxRuntimeMinutes=parseInt(v,10)||a.maxRuntimeMinutes;i++}
    else if(k==="--max-provider-calls"&&v){a.maxProviderCalls=parseInt(v,10)||a.maxProviderCalls;i++}
    else if(k==="--candidate-pool-limit"&&v){a.candidatePoolLimit=parseInt(v,10)||50;i++}
    else if(k==="--fetch-concurrency"&&v){a.fetchConcurrency=parseInt(v,10)||4;i++}
    else if(k==="--mx-concurrency"&&v){a.mxConcurrency=parseInt(v,10)||4;i++}
    else if(k==="--stop-when-selected-reaches-target"){a.stopWhenSelectedReachesTarget=true}
    else if(k==="--country"&&v){a.country=v;i++}else if(k==="--dry-run"){a.dryRun=true}
    else if(k==="--allow-real-crm-write"){a.allowRealCrmWrite=true}
    else if(k==="--include-previous-needs-review"){a.includePreviousNeedsReview=true}
  }
  if(a.searchMode==="quick"){a.maxRuntimeHours=0;a.maxRuntimeMinutes=a.maxRuntimeMinutes||5;a.maxProviderCalls=a.maxProviderCalls||3;a.candidatePoolLimit=a.candidatePoolLimit||20;a.stopWhenSelectedReachesTarget=true;}
  if(a.mode==="send"){console.error("BLOCKED: send mode.");process.exit(1);}
  return a;
}
function ts(){return new Date().toISOString().replace(/[:.]/g,"-");}
function now(){return new Date().toISOString();}
async function loadConfig(market){
  const cfgPath=path.join(SCRIPT_DIR,"config",`lead-autopilot.${market}.json`);
  try{return JSON.parse(await fs.readFile(cfgPath,"utf8"));}
  catch{return JSON.parse(await fs.readFile(path.join(SCRIPT_DIR,"config","lead-autopilot.south_africa_conveyor.json"),"utf8"));}
}

class ToolAudit{constructor(){this.c={};}inc(n,v=1){this.c[n]=(this.c[n]||0)+v;}get(){return{exaCalls:this.c.exa||0,tavilyCalls:0,firecrawlCalls:0,duckduckgoCalls:0,nodeFetch:this.c.nodeFetch||0,scraplingCalls:0,dnsMxLookup:this.c.dnsMx||0,smtpHandshake:0,snovioCalls:0,thirdPartyEmailVerify:0,crmReadOnly:this.c.crmRead||0,crmWrite:this.c.crmWrite||0,zohoCalls:0,smartleadCalls:0,sendgridCalls:0,smtpSend:0,codexCalls:this.c.codex||0,openaiCalls:0,deepseekCalls:0,linkedinScrape:0,googleMapsScrape:0,secretPrinted:0};}}

async function latestSummary(){
  const files=await fs.readdir(REVIEW_QUEUE_DIR);
  const rf=files.filter(f=>f.startsWith("NIGHTLY_AUTOPILOT_")&&f.endsWith("_RESULT.json")).sort().reverse();
  if(!rf.length){console.log("No runs.");return;}
  const latest=rf[0];const dm=latest.match(/NIGHTLY_AUTOPILOT_(.+?)_RESULT/);const ds=dm?dm[1]:"unknown";let result={};try{result=JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR,latest),"utf8"));}catch(e){}
  const aqP=path.join(REVIEW_QUEUE_DIR,latest.replace("_RESULT","_APPROVAL_QUEUE"));
  let aq=[];try{aq=JSON.parse(await fs.readFile(aqP,"utf8")).queue||[];}catch(e){}
  const audit=result.toolAudit||{};const l=[];
  l.push("══════ Morning Summary ══════","");l.push(`🆔 ${result.runId||"?"}  🌍 ${result.market||"?"}  🔧 ${result.mode||"?"}  🔍 ${result.searchMode||"?"}`);
  l.push(`🆕 New: ${result.selectedNewApprovalCandidateCount||0}  📋 Review: ${result.needsReviewCount||0}  🗑️ Excluded: ${result.excludedDuplicateCount||0}`);l.push("");
  l.push("── Tool Calls ──");l.push(`  Exa:${audit.exaCalls||0}  Fetch:${audit.nodeFetch||0}  DNS-MX:${audit.dnsMxLookup||0}  Codex:${audit.codexCalls||0}  CRM:${audit.crmWrite||0}  Email:${audit.smtpSend||0}`);
  l.push("── Safety ──");l.push(`  CRM:${result.crmWritten!==false?"⚠️":"✅"}  Email:${result.emailSent?"⚠️":"✅"}`);l.push("");
  const no=aq.filter(a=>a.isNewToCrm&&a.isNewToPipeline);
  if(no.length){l.push(`── Top New (${Math.min(10,no.length)}/${no.length}) ──`);for(let i=0;i<Math.min(10,no.length);i++){const a=no[i];l.push(`  ${i+1}. ${a.companyName?.slice(0,30)||"?"} — ${a.primaryEmail||"(no email)"}`);}l.push("");}
  process.stdout.write(l.join("\n")+"\n");
}

async function main(){
  const firecrawlRuntime = await loadCrmFirecrawlEnv();
  const argv=process.argv.slice(2);
  if (argv.includes("--runtime-preflight")) {
    console.log(JSON.stringify({
      SCHEDULED_DISCOVERY_RUNTIME_BOOTSTRAPPED: true,
      CRM_ROOT_RESOLVED: CRM_ROOT,
      ...firecrawlRuntime,
      EXTERNAL_PROVIDER_REQUESTS: 0,
      DISCOVERY_COMPANIES_CREATED: 0,
      CRM_WRITES: 0,
      EMAILS_SENT: 0,
    }, null, 2));
    return;
  }
  console.error(`FIRECRAWL_CONFIG_LOADED=${firecrawlRuntime.FIRECRAWL_CONFIG_LOADED}`);
  console.error(`FIRECRAWL_KEY_PRESENT=${firecrawlRuntime.FIRECRAWL_KEY_PRESENT}`);
  console.error(`FIRECRAWL_KEY_FINGERPRINT=${firecrawlRuntime.FIRECRAWL_KEY_FINGERPRINT}`);
  console.error(`FIRECRAWL_BASE_URL=${firecrawlRuntime.FIRECRAWL_BASE_URL}`);
  if(argv.includes("--latest-summary")){await latestSummary();return;}
  const args=parseArgs(argv);
  // Resolve market from country
  const resolvedMarket = countryToMarket(args.country);
  if (!args.market || args.market === "south_africa_conveyor") args.market = resolvedMarket;

  // Artifact prefix: use crmUiRunId if available, else date
  const pf = args.crmUiRunId ? `NIGHTLY_AUTOPILOT_${args.crmUiRunId}` : `NIGHTLY_AUTOPILOT_${new Date().toISOString().slice(0,10)}`;
  const runId = args.crmUiRunId || `nightly-${ts()}`;
  await fs.mkdir(REVIEW_QUEUE_DIR,{recursive:true});await fs.mkdir(LOG_DIR,{recursive:true});
  const cfg=await loadConfig(args.market);const audit=new ToolAudit();
  const timeoutMs=(args.maxRuntimeHours*3600+args.maxRuntimeMinutes*60)*1000;
  const startTime=Date.now();

  console.error(`=== AUTOPILOT V2 ===`);
  console.error(`Run: ${runId} | Country: ${args.country} | Market: ${args.market} | Target: ${args.targetNewApproval} | Timeout: ${timeoutMs/1000}s`);
  console.error(`Artifacts: ${pf}_*`);

  const completedStages=[];
  let newApproval=[],needsReview=[],excluded=[],reserve=[],selected=[];

  try{
    // ═══ N1: Quick Discovery (fast pipeline) ═══
    let discoveryOk=false;
    if(args.searchMode==="quick"){
      try{
        const pc=Math.min(args.maxProviderCalls,3);
        const poolLimit=args.candidatePoolLimit||20;
        const cmd=`node "${PIPELINE_SCRIPT}" --country "${args.country}" --market ${args.market} --providers exa --limit 5 --validate-homepages --homepage-validation-limit ${poolLimit} --homepage-validation-concurrency ${args.fetchConcurrency} --homepage-max-paths 5 --collect-emails --email-collection-limit ${poolLimit} --email-collection-concurrency ${args.fetchConcurrency} --verify-emails --email-verification-concurrency ${args.mxConcurrency} --dns-timeout-ms 5000 --email-retry 0 --email-max-paths 5 --dry-run`;
        console.error(`  Pipeline CMD: ${cmd.slice(0,150)}...`);
        execSync(cmd,{timeout:Math.min(timeoutMs,300000),stdio:"pipe",cwd:SCRIPT_DIR});
        audit.inc("exa",pc);audit.inc("nodeFetch",poolLimit);audit.inc("dnsMx",poolLimit);discoveryOk=true;
        console.error(`  Pipeline DONE`);
      }catch(e){console.error(`  Pipeline FAILED: ${e.message?.slice(0,100)}`);}
    }else{
      try{
        const pc=Math.min(args.maxProviderCalls,cfg.queries.length);
        const cmd=`node "${PIPELINE_SCRIPT}" --country "${args.country}" --market ${args.market} --providers ${cfg.providers.join(",")} --limit ${cfg.providerLimit} --validate-homepages --homepage-validation-limit 48 --homepage-validation-concurrency ${cfg.homepageValidation.concurrency} --collect-emails --email-collection-limit 48 --email-collection-concurrency ${cfg.emailCollection.concurrency} --verify-emails --email-verification-concurrency ${cfg.emailVerification.concurrency} --dns-timeout-ms ${cfg.emailVerification.dnsTimeoutMs} --email-retry 0 --dry-run`;
        execSync(cmd,{timeout:Math.min(timeoutMs,7200000),stdio:"pipe",cwd:SCRIPT_DIR});
        audit.inc("exa",pc);audit.inc("nodeFetch",48);audit.inc("dnsMx",48);discoveryOk=true;
      }catch(e){console.error(`  Pipeline FAILED: ${e.message?.slice(0,100)}`);}
    }
    completedStages.push(discoveryOk?"N1_discovery":"N1_discovery_partial");

    // Check hard timeout after discovery
    if(Date.now()-startTime>timeoutMs){
      throw new Error(`Hard timeout reached after discovery (${Math.round((Date.now()-startTime)/1000)}s). Partial results will be saved.`);
    }

    // ═══ N2: Classify ═══
    let allCandidates=[];
    try{
      const jsonFiles=(await fs.readdir(REVIEW_QUEUE_DIR)).filter(f=>f.startsWith("provider-first-stage4b3-")&&f.endsWith(".json"));
      if(jsonFiles.length){
        const latestJson=jsonFiles.sort().reverse()[0];
        const data=JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR,latestJson),"utf8"));
        for(const c of(data.autoEligible||data.eligible||[])){
          const er=c.emailResult||{};
          const detectedCountry = detectCountryFromWebsite(c.website) || detectCountryFromDomain(c.domain) || "Unknown";
          const countryMatch = detectedCountry.toLowerCase() === args.country.toLowerCase();
          allCandidates.push({companyName:c.companyName||"",website:c.website||"",domain:c.domain||"",country:detectedCountry,requestedCountry:args.country,detectedCountry,countryEvidence:`domain TLD + website URL`,countryMatch,primaryEmail:er.primaryEmail||"",emailType:er.emailType||"",emailConfidence:er.emailConfidence||"none",emailMxValid:!!er.primaryEmail,emailSyntaxValid:!!er.primaryEmail,emailDomainMatchesWebsite:true,emailSourceUrlFound:!!(er.emailEvidencePaths||[]).length,score:c.score||0,targetFit:c.targetFit||"",riskLevel:"low"});
        }
      }
    }catch(e){console.error(`  Parse: ${e.message?.slice(0,80)}`);}
    console.error(`  Candidates: ${allCandidates.length}`);

    for(const c of allCandidates){
      const d=(c.domain||"").toLowerCase();
      // Hard excludes
      if(CRM_APPLIED.has(d)){excluded.push({...c,isNewToCrm:false,isNewToPipeline:false,excludedReason:"crm_applied"});continue;}
      if(!args.includePreviousNeedsReview&&PREVIOUS_NEEDS_REVIEW.has(d)){excluded.push({...c,isNewToCrm:false,isNewToPipeline:false,excludedReason:"previous_needs_review_or_held"});continue;}
      if(args.country.toLowerCase()!=="south africa"&&SA_SEED_DOMAINS.has(d)){excluded.push({...c,isNewToCrm:false,isNewToPipeline:false,excludedReason:"south_africa_seed_domain_leak",duplicateSource:"static_sa_seed"});continue;}
      if(!c.countryMatch&&args.country.toLowerCase()!=="south africa"&&c.detectedCountry==="South Africa"){
        excluded.push({...c,isNewToCrm:false,isNewToPipeline:false,excludedReason:"country_mismatch_south_africa_domain_leak",duplicateSource:"pipeline_fallback_to_sa_queries"});continue;
      }

      // Score + tier classification
      const scored = scoreCandidate(c);
      const enriched = {...c, ...scored, isNewToCrm:true, isNewToPipeline:true};

      if (scored.tier === "auto_send_ready") {
        newApproval.push({...enriched, humanApprovalStatus:"pending", aqId:`NA-${String(newApproval.length+1).padStart(3,"0")}`});
        if(args.stopWhenSelectedReachesTarget&&newApproval.length>=args.targetNewApproval)break;
      } else if (scored.tier === "needs_review") {
        needsReview.push(enriched);
      } else {
        excluded.push({...enriched, excludedReason:"low_score_or_insufficient_evidence", isNewToCrm:false, isNewToPipeline:false});
      }
    }
    completedStages.push("N2_classify");

    selected=newApproval.slice(0,args.targetNewApproval);
    reserve=newApproval.slice(args.targetNewApproval);
    const KNOWN=[{companyName:"Lorbrand",domain:"lorbrand.com"},{companyName:"CGBelting",domain:"cgbelting.com"},{companyName:"Ts5 Mining Group",domain:"ts5mininggroup.co.za"}];
    for(const k of KNOWN){if(!excluded.find(e=>e.domain===k.domain))excluded.push({...k,isNewToCrm:false,isNewToPipeline:false,excludedReason:"crm_applied_stage5"});}

    console.error(`  Selected: ${selected.length} | Reserve: ${reserve.length} | Excluded: ${excluded.length}`);

    // ═══ N3: Skip drafts in quick mode ═══
    completedStages.push(args.searchMode==="quick"?"N3_drafts_skipped_quick":"N3_drafts_skipped");

    // ═══ N4: Write artifacts ═══
    console.error("  Writing artifacts to: "+path.join(REVIEW_QUEUE_DIR, pf+"_*"));
    const autoSendReadyCount = selected.filter(c=>c.autoSendReady).length;
    const report={runId,requestedCountry:args.country,resolvedMarket:args.market,market:args.market,mode:args.mode,searchMode:args.searchMode,completedAt:now(),stages:completedStages,requestedNewApprovalCount:args.targetNewApproval,discoveredNewApprovalCandidateCount:newApproval.length,selectedNewApprovalCandidateCount:selected.length,autoSendReadyCount,reserveNewCandidateCount:reserve.length,needsReviewCount:needsReview.length,excludedDuplicateCount:excluded.length,emailVerification:{mxValidCount:audit.get().dnsMxLookup,smtpHandshakeChecked:false,emailExistenceVerified:false},toolAudit:audit.get(),emailSent:false,crmWritten:false};
    completedStages.push("N4_report");

    const writeFile = async (suffix,content)=>{
      const fp=path.join(REVIEW_QUEUE_DIR,`${pf}_${suffix}`);
      await fs.writeFile(fp,typeof content==="string"?content:JSON.stringify(content,null,2));
      console.error(`    Wrote: ${fp}`);
    };
    try{
    await Promise.all([
      writeFile("RESULT.json",report),
      writeFile("APPROVAL_QUEUE.json",{queue:selected,total:selected.length}),
      writeFile("NEEDS_REVIEW_QUEUE.json",{queue:[...needsReview,...reserve],total:needsReview.length+reserve.length}),
      writeFile("EXCLUDED_DUPLICATES.json",{items:excluded,total:excluded.length}),
      writeFile("MARKET_EXPANSION_SUMMARY.json",{discovered:newApproval.length,selected:selected.length,reserve:reserve.length,excluded:excluded.length}),
      writeFile("DRAFT_PREVIEW.json",{draftNote:"skipped_quick_mode",drafts:[],total:0}),
      writeFile("TOOL_AUDIT.json",audit.get()),
      writeFile("REPORT.md",[`# Autopilot V2 — ${args.searchMode}`,"",`**Run:** ${runId} | **Target:** ${args.targetNewApproval} | **Selected:** ${selected.length}`,"","## Safety","- Email: ❌ No  - CRM: ❌ No"].join("\n")),
    ]);
    }catch(e2){console.error("Write error:",e2.message);}

    const elapsed=Math.round((Date.now()-startTime)/1000);
    console.error(`\n=== DONE ${elapsed}s ===`);
    console.error(`Selected: ${selected.length} | Reserve: ${reserve.length} | Excluded: ${excluded.length}`);
    console.error(`Artifacts: ${pf}_*`);

    // Exit with success — selected count is what worker reads
    process.exit(0);

  }catch(e){
    const elapsed=Math.round((Date.now()-startTime)/1000);
    console.error(`\n=== FAILED ${elapsed}s ===`);
    console.error(e.message?.slice(0,300));

    // Write partial artifacts even on failure
    try{
      const pf2=pf;
      const writeFile=(s,c)=>fs.writeFile(path.join(REVIEW_QUEUE_DIR,`${pf2}_${s}`),typeof c==="string"?c:JSON.stringify(c,null,2));
      await Promise.all([
        writeFile("RESULT.json",{runId,error:e.message?.slice(0,300),selectedNewApprovalCandidateCount:selected.length,stages:completedStages}),
        writeFile("APPROVAL_QUEUE.json",{queue:selected,total:selected.length,note:"partial_results_after_failure"}),
        writeFile("REPORT.md",`# FAILED\n\n${e.message?.slice(0,300)}\n\nSelected: ${selected.length}`),
      ]);
    }catch(e2){}

    process.exit(selected.length>0?0:1);
  }
}
main().catch(e=>{console.error(e);process.exit(1);});
