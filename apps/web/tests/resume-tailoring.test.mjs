import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const employers=JSON.parse(await readFile(new URL("../../api/src/opportunity_api/ingestion/sources/employers.json",import.meta.url),"utf8"));
async function load(file,deps={}){const {outputText}=ts.transpileModule(await readFile(new URL(file,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});const exports={};new Function("require","exports",outputText)(name=>{if(name.endsWith("/employers.json"))return{default:employers};assert.ok(name in deps,name);return deps[name];},exports);return exports;}
const pdf=await load("../src/lib/resume-pdf.ts"),model=await load("../src/lib/resume-tailoring.ts",{"./resume-pdf":pdf}),preview=await load("../src/lib/resume-tailoring-preview-service.ts",{"./resume-tailoring":model}),controller=await load("../src/lib/resume-tailoring-controller.ts",{"./resume-tailoring":model});
const {ResumeTailoringController}=controller,signal=()=>new AbortController().signal;
async function fixture(overrides={}){const service=preview.createTailoringPreviewService({delayMs:0}),c=new ResumeTailoringController("sample-job",{...service,...overrides},true,0);await c.load();await c.generate();assert.equal(c.state.phase,"review");return{service,c};}
async function reviewed(c){for(const row of c.state.blocks)c.accept(row.id);await c.save();assert.equal(c.state.dirty,false);await c.approve();assert.ok(c.state.approval);}
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));

test("source-grounded fixture reorders existing facts and keeps missing Kubernetes separate",async()=>{const {c,service}=await fixture();assert.equal(c.state.blocks[0].section,"projects");assert.equal(c.state.blocks[1].section,"skills");assert.equal(model.isTailoringDraft(c.state.draft,c.state.context,true),true);assert.ok(c.state.draft.missingRequirements.includes("kubernetes"));assert.ok(c.state.draft.warnings.length);assert.doesNotMatch(c.state.blocks.map(b=>b.text).join(" "),/Kubernetes/i);assert.match(c.state.blocks[0].text,/2024 \(year only\)/);assert.notEqual(c.state.blocks[0].text,model.sourceWording(c.state.blocks[0],c.state.context));assert.deepEqual(service.snapshot().context,preview.fictionalTailoringContext);c.dispose();service.dispose();});
test("edit, accept, reject wording, exclude, reorder and user provenance stay draft-only",async()=>{const {c,service}=await fixture(),before=service.snapshot().context,first=c.state.blocks[0].id;c.wording(first,"User correction");assert.equal(c.state.blocks[0].decision,"pending");assert.equal(c.state.blocks[0].wording,"user");c.rejectWording(first);assert.equal(c.state.blocks[0].text,model.sourceWording(c.state.blocks[0],c.state.context));assert.equal(c.state.blocks[0].decision,"accepted");c.move(first,1);assert.equal(c.state.blocks[1].id,first);c.exclude(first);assert.equal(c.state.blocks[1].decision,"excluded");c.addUser("languages","User-provided language","My own statement");const manual=c.state.blocks.at(-1);assert.equal(manual.origin,"user");assert.deepEqual(manual.sourceRefs,[]);assert.equal(manual.decision,"pending");await c.save();assert.deepEqual(service.snapshot().context,before);assert.ok(c.state.draft.blocks.some(row=>row.origin==="user"));c.dispose();service.dispose();});
test("malformed or stale source references, invalid content and auto-added qualifications are rejected",async()=>{const context=structuredClone(preview.fictionalTailoringContext);assert.equal(model.isTailoringContext(null),false);assert.equal(model.isTailoringContext({...context,source:{...context.source,facts:[null]}}),false);const {c,service}=await fixture();for(const mutate of [b=>{b[0].sourceRefs=[];},b=>{b[0].sourceRefs[0].revision="stale";},b=>{b[0].section="languages";},b=>{b[0].text="  ";},b=>{b.push({...b[0]});}]){const blocks=structuredClone(c.state.blocks);mutate(blocks);assert.ok(Object.keys(model.validateTailoringBlocks(blocks,context)).length);}const draft=structuredClone(c.state.draft);draft.blocks[0]={...draft.blocks[0],origin:"user",wording:"user",sourceRefs:[]};assert.equal(model.isTailoringDraft(draft,context,true),false);c.dispose();service.dispose();});
test("approval requires saved decisions, exact current revision, and invalidates export on any edit",async()=>{const {c,service}=await fixture();await c.approve();assert.equal(c.state.approval,null);assert.match(c.state.error,/Accept/);await reviewed(c);await c.exportPdf();await c.download();assert.equal(c.state.download.content,"fixed-sample");const access=c.state.download.access,oldApproval=c.state.approval;let released=0;const release=access.release;access.release=()=>{released++;release();};c.wording(c.state.blocks[0].id,"A user correction");assert.equal(c.state.approval,null);assert.equal(c.state.exportJob,null);assert.equal(c.state.download,null);assert.equal(released,1);await c.exportPdf();assert.equal(c.state.exportJob,null);c.accept(c.state.blocks[0].id);await c.save();await assert.rejects(service.exportPdf(oldApproval,{signal:signal(),requestId:crypto.randomUUID()}),model.TailoringConflict);await c.approve();assert.notEqual(c.state.approval.draft.revision,oldApproval.draft.revision);c.dispose();service.dispose();});
test("generation and export failures retain data and permit successful retry",async()=>{const service=preview.createTailoringPreviewService({delayMs:0}),c=new ResumeTailoringController("sample-job",service,true,0);await c.load();service.failNext("generate");await c.generate();assert.equal(c.state.draft,null);assert.ok(c.state.error);await c.generate();assert.ok(c.state.draft);await reviewed(c);service.failNext("export");await c.exportPdf();assert.equal(c.state.exportJob,null);assert.ok(c.state.approval);await c.exportPdf();assert.equal(c.state.exportJob.status,"ready");service.failNext("download");await c.download();assert.equal(c.state.download,null);await c.download();assert.ok(c.state.download);c.dispose();service.dispose();});
test("save rejection retains edits; lost save response retries same request exactly once",async()=>{const {c,service}=await fixture();c.accept(c.state.blocks[0].id);service.failNext("save");const edited=structuredClone(c.state.blocks);await c.save();assert.equal(c.state.dirty,true);assert.deepEqual(c.state.blocks,edited);assert.equal(c.state.uncertain,null);service.failNext("save-response");await c.save();assert.equal(c.state.uncertain,"save");const persisted=service.snapshot().drafts[0];assert.equal(persisted.revision,"2");c.wording(c.state.blocks[0].id,"Blocked while uncertain");assert.deepEqual(c.state.blocks,edited);await c.save();assert.equal(c.state.uncertain,null);assert.equal(c.state.draft.revision,"2");assert.deepEqual(service.snapshot().drafts[0],persisted);c.dispose();service.dispose();});
test("approval rejection is actionable and retry never claims early success",async()=>{const {c,service}=await fixture();for(const row of c.state.blocks)c.accept(row.id);await c.save();service.failNext("approve");await c.approve();assert.equal(c.state.approval,null);assert.ok(c.state.error);await c.approve();assert.ok(c.state.approval);c.dispose();service.dispose();});
test("source profile, resume, job and draft revision conflicts preserve local edits and block export",async()=>{for(const kind of ["profile","resume","job","draft"]){const {c,service}=await fixture();c.wording(c.state.blocks[0].id,"Keep local edit");const blocks=structuredClone(c.state.blocks);service.changeRevision(kind);await c.save();assert.equal(c.state.stale,true,kind);assert.deepEqual(c.state.blocks,blocks);assert.equal(c.state.approval,null);await c.exportPdf();assert.equal(c.state.exportJob,null);c.requestAbandon("reload");c.keepEditing();assert.deepEqual(c.state.blocks,blocks);c.requestAbandon("reload");c.confirmAbandon();await tick();assert.equal(c.state.draft,null);assert.equal(c.state.stale,false);c.dispose();service.dispose();}});
test("job changes after approval invalidate download rather than exporting stale approved data",async()=>{const {c,service}=await fixture();await reviewed(c);await c.exportPdf();service.changeRevision("job");await c.download();assert.equal(c.state.download,null);assert.equal(c.state.stale,true);assert.equal(c.state.approval,null);c.dispose();service.dispose();});
test("duplicate pending generation/save/approval/export requests are blocked",async()=>{const service=preview.createTailoringPreviewService({delayMs:5});const calls={};const wrapped={...service};for(const key of ["generate","save","approve","exportPdf"]){wrapped[key]=async(...args)=>{calls[key]=(calls[key]??0)+1;return service[key](...args);};}const c=new ResumeTailoringController("sample-job",wrapped,true,0);await c.load();let pending=c.generate();await c.generate();await pending;assert.equal(calls.generate,1);for(const b of c.state.blocks)c.accept(b.id);pending=c.save();await c.save();await pending;assert.equal(calls.save,1);pending=c.approve();await c.approve();await pending;assert.equal(calls.approve,1);pending=c.exportPdf();await c.exportPdf();await pending;assert.equal(calls.exportPdf,1);c.dispose();service.dispose();});
test("cancel and dispose discard late generation results from retired sessions",async()=>{for(const mode of ["cancel","dispose"]){let release;const wait=new Promise(resolve=>{release=resolve;}),service=preview.createTailoringPreviewService({delayMs:0});const wrapped={...service,generate:async(scope)=>{await wait;return service.generate(scope,{signal:signal(),requestId:crypto.randomUUID()});}};const c=new ResumeTailoringController("sample-job",wrapped,true,0);await c.load();const pending=c.generate();c[mode]();const state=c.state;release();await pending;assert.equal(c.state,state);assert.equal(c.state.draft,null);if(mode==="cancel"){await c.generate();assert.ok(c.state.draft);}c.dispose();service.dispose();}});
test("cancel export preserves approval and allows idempotent retry; cancel download retains ready job",async()=>{const {c,service}=await fixture();await reviewed(c);let release;const wait=new Promise(resolve=>{release=resolve;});const wrapped={...service,exportPdf:async(approval,options)=>{await wait;return service.exportPdf(approval,{...options,signal:signal()});}};const other=new ResumeTailoringController("sample-job",wrapped,true,0);await other.load();await other.generate();await reviewed(other);const pending=other.exportPdf();other.cancel();assert.ok(other.state.approval);release();await pending;assert.equal(other.state.exportJob,null);await other.exportPdf();assert.equal(other.state.exportJob.status,"ready");other.dispose();c.dispose();service.dispose();});
test("late download object URLs are released and never adopted after unmount",async()=>{const {c,service}=await fixture();await reviewed(c);await c.exportPdf();let release,freed=0;const wait=new Promise(resolve=>{release=resolve;});service.download=async()=>{await wait;return{exportId:c.state.exportJob.id,draft:c.state.draft,content:"fixed-sample",access:{kind:"local-preview",url:"blob:sample",release(){freed++;}}};};const wrapped=new ResumeTailoringController("sample-job",service,true,0);await wrapped.load();await wrapped.generate();await reviewed(wrapped);await wrapped.exportPdf();const pending=wrapped.download();wrapped.dispose();release();await pending;assert.equal(freed,1);assert.equal(wrapped.state.download,null);c.dispose();service.dispose();});
test("downloads require exact export identity/revision and safe access; sample is preview-only",()=>{const job={id:"export",approvalId:"approval",draft:{id:"draft",revision:"3"},status:"ready"},value={exportId:"export",draft:job.draft,content:"approved-resume",access:{kind:"authorized",url:"https://example.com/resume",expiresAt:new Date(Date.now()+60000).toISOString()}};assert.equal(model.validTailoringDownload(value,job,false),true);for(const bad of [{...value,draft:{...job.draft,revision:"2"}},{...value,exportId:"other"},{...value,access:{...value.access,url:"https://name:secret@example.com"}},{...value,access:{...value.access,expiresAt:"2020-01-01"}},{...value,content:"fixed-sample"},{...value,draft:null}])assert.equal(model.validTailoringDownload(bad,job,false),false);assert.equal(model.validTailoringDownload({...value,content:"fixed-sample",access:{kind:"local-preview",url:"blob:fixture",release(){}}},job,true),true);});
test("cancelled late download is released, retains ready export, and can retry",async()=>{const service=preview.createTailoringPreviewService({delayMs:0});let release,freed=0,delayed=true;const wait=new Promise(resolve=>{release=resolve;});const wrapped={...service,download:async(id,options)=>{if(!delayed)return service.download(id,options);await wait;return{exportId:id,draft:c.state.exportJob.draft,content:"fixed-sample",access:{kind:"local-preview",url:"blob:late",release(){freed++;}}};}};const c=new ResumeTailoringController("sample-job",wrapped,true,0);await c.load();await c.generate();await reviewed(c);await c.exportPdf();const ready=c.state.exportJob,pending=c.download();c.cancel();assert.equal(c.state.exportJob,ready);assert.ok(c.state.approval);release();await pending;assert.equal(freed,1);assert.equal(c.state.download,null);delayed=false;await c.download();assert.ok(c.state.download);c.dispose();service.dispose();});
test("unexpected generation/export revisions are rejected before adoption",async()=>{const service=preview.createTailoringPreviewService({delayMs:0}),bad={...service,generationStatus:async(id,options)=>{const result=await service.generationStatus(id,options);result.scope.job.revision="stale";return result;}},c=new ResumeTailoringController("sample-job",bad,true,0);await c.load();await c.generate();assert.equal(c.state.draft,null);assert.equal(c.state.stale,true);c.dispose();service.dispose();const f=await fixture();await reviewed(f.c);const wrapped={...f.service,exportPdf:async(approval,options)=>({...await f.service.exportPdf(approval,options),draft:{id:approval.draft.id,revision:"wrong"}})},other=new ResumeTailoringController("sample-job",wrapped,true,0);await other.load();await other.generate();await reviewed(other);await other.exportPdf();assert.equal(other.state.exportJob,null);assert.equal(other.state.stale,true);other.dispose();f.c.dispose();f.service.dispose();});
test("fixed PDF bytes explicitly disclaim edited content and have valid cross-reference offsets",()=>{const pdf=preview.fixedTailoringSamplePdf();assert.match(pdf,/^%PDF-1.4/);assert.match(pdf,/SAMPLE PDF - NOT YOUR EDITED RESUME/);assert.match(pdf,/Fixed sample content only/);const offset=Number(pdf.match(/startxref\n(\d+)/)[1]);assert.equal(pdf.slice(offset,offset+4),"xref");const rows=pdf.slice(offset).split("\n").slice(3,8);rows.forEach((row,index)=>assert.equal(pdf.slice(Number(row.slice(0,10)),Number(row.slice(0,10))+7),`${index+1} 0 obj`));assert.equal(preview.fixedTailoringSamplePdf("Any edited content"),pdf);});

const jsx=(type,props)=>({type,props:props??{}}),runtime={jsx,jsxs:jsx};
function nodes(tree){return !tree||typeof tree!=="object"?[]:[tree,...[tree.props?.children].flat(Infinity).flatMap(nodes)];}
const text=tree=>JSON.stringify(tree),button=(tree,label)=>nodes(tree).find(n=>n.type==="Button"&&n.props.children===label);
async function component(service){const values=[],refs=[],effects=[];let index=0,refIndex=0;const react={useId:()=>"tailor",useRef(current){const slot=refIndex++;return refs[slot]??={current};},useEffect(effect){effects.push(effect);},useState(initial){const slot=index++;if(!(slot in values))values[slot]=typeof initial==="function"?initial():initial;return[values[slot],next=>{values[slot]=typeof next==="function"?next(values[slot]):next;}];}};class Fast extends ResumeTailoringController{constructor(jobId,service,preview){super(jobId,service,preview,0);}}const opportunities=await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) });const {ResumeTailoringFlow}=await load("../src/components/profile/resume-tailoring-flow.tsx",{react,"react/jsx-runtime":runtime,"@/lib/resume-tailoring-controller":{...controller,ResumeTailoringController:Fast},"@/lib/resume-tailoring":model,"@/lib/opportunities":opportunities,"@/lib/document-filename":await load("../src/lib/document-filename.ts"),"@/components/ui/button":{Button:"Button"},"@/components/ui/drawer":{Drawer:"Drawer"},"@/components/ui/input":{Input:"Input"},"@/components/ui/select":{Select:"Select"},"@/components/ui/field":{fieldControl:""}});const render=()=>{index=0;refIndex=0;return ResumeTailoringFlow({jobId:"sample-job",service,preview:true});};render();const cleanup=effects[0]();return{render,cleanup};}
test("component exposes side-by-side text-only sources, editing, selection, approval and fixed sample disclaimer",async()=>{const service=preview.createTailoringPreviewService({delayMs:0}),f=await component(service);await tick();button(f.render(),"Request tailored draft").props.onClick();for(let i=0;i<30&&!nodes(f.render()).some(n=>n.type==="textarea");i++)await tick();let tree=f.render();assert.match(text(tree),/Source information/);assert.match(text(tree),/Proposed wording/);assert.match(text(tree),/Not supported by the source/);const textarea=nodes(tree).find(n=>n.type==="textarea");textarea.props.onChange({target:{value:"<script>User text, not HTML</script>"}});tree=f.render();assert.match(text(tree),/User-provided wording/);assert.equal(nodes(tree).some(n=>n.props.dangerouslySetInnerHTML),false);for(let i=0;i<4;i++){const accept=nodes(f.render()).filter(n=>n.type==="Button"&&n.props.children==="Accept item")[i];accept.props.onClick();}button(f.render(),"Save tailored draft").props.onClick();assert.equal(button(f.render(),"Save tailored draft").props.disabled,true);await tick();button(f.render(),"Approve this revision").props.onClick();await tick();assert.match(text(f.render()),/not an export of your edited draft/);button(f.render(),"Discard local draft").props.onClick();assert.equal(nodes(f.render()).find(n=>n.type==="Drawer").props.open,true);const modal=nodes(f.render()).find(n=>n.type==="Drawer");modal.props.onClose();assert.equal(nodes(f.render()).find(n=>n.type==="Drawer").props.open,false);f.cleanup();service.dispose();});
test("unconnected flow stays safe; real entry lazily mounts live tailoring; preview notice persists",async()=>{const f=await component();assert.match(text(f.render()),/Tailoring is not available yet/);assert.equal(button(f.render(),"Request tailored draft"),undefined);f.cleanup();const {TailoringEntryPoint}=await load("../src/components/jobs/tailoring-entry-point.tsx",{"@/components/jobs/ats-panel":{AtsPanel:"AtsPanel"},react:{useMemo:f=>f(),useState:()=>[true,()=>{}]},"react/jsx-runtime":runtime,"@/lib/profile-services":{createProfileServices:()=>({tailoring:"live-service"})},"@/components/profile/resume-tailoring-flow":{ResumeTailoringFlow:"LiveFlow"}});const entry=TailoringEntryPoint({jobId:"job-id",title:"Role",organization:"Organization"});const flow=nodes(entry).find(n=>n.type==="LiveFlow");assert.equal(flow.props.jobId,"job-id");assert.equal(flow.props.service,"live-service");assert.equal(flow.props.preview,undefined);const {ResumeTailoringPreview}=await load("../src/components/dev/resume-tailoring-preview.tsx",{react:{useState(initial){return[typeof initial==="function"?initial():initial,()=>{}];}},"react/jsx-runtime":runtime,"@/components/ui/button":{Button:"Button"},"@/components/profile/resume-tailoring-flow":{ResumeTailoringFlow:"Flow"},"@/lib/resume-tailoring-preview-service":preview});const tree=ResumeTailoringPreview();assert.ok(nodes(tree).some(n=>n.type==="aside"&&n.props.children==="Demo mode — no AI generation or real account changes. The resume and job below use sample data."));assert.ok(nodes(tree).some(n=>n.type==="Flow"&&n.props.preview));});
test("Jobs briefs keep source and detail links independent and place tailoring in the header controls", async () => {
  const badge = { Badge: "Badge" };
  const detailUi = await load("../src/components/jobs/opportunity-details.tsx", {
    "react/jsx-runtime": runtime, "@/components/ui/badge": badge,
  });
  const dependencies = {
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot(), useState: (value) => [value, () => {}], useEffect: () => {}, useRef: (current) => ({ current }) }, "react/jsx-runtime": runtime,
    "@/components/applications/application-controls": { ApplicationControls: "ApplicationControls" },
    "next/link": { default: "Link" }, "@/components/jobs/job-card": { JobCard: "JobCard" },
    "@/components/jobs/match-score": { MatchScore: "MatchScore" }, "@/components/jobs/company-avatar": { CompanyAvatar: "CompanyAvatar" },
    "@/components/jobs/eligibility-badge": { EligibilityBadge: "EligibilityBadge" }, "@/components/ui/badge": badge,
    "@/components/ui/drawer": { Drawer: "Drawer" }, "@/components/ui/button": { Button: "Button" },
    "@/lib/company-logo": await load("../src/lib/company-logo.ts"), "@/lib/company-slug": await load("../src/lib/company-slug.ts"), "@/lib/organization-logo": { organizationLogo: () => null }, "@/lib/match-reasons": await load("../src/lib/match-reasons.ts"), "@/components/ui/icon": { Icon: "Icon" }, "@/components/ui/flag": { Flag: "Flag", PlaceIcon: "PlaceIcon" }, "@/lib/location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }), "@/lib/document-filename": await load("../src/lib/document-filename.ts"), "@/lib/opportunities": await load("../src/lib/opportunities.ts", { "./location": await load("../src/lib/location.ts", { "./landing-map": await load("../src/lib/landing-map.ts") }) }),
    "@/lib/profile-skills": await load("../src/lib/profile-skills.ts"),
    "@/lib/opportunity-copilot": await load("../src/lib/opportunity-copilot.ts", { "./match-reasons": await load("../src/lib/match-reasons.ts") }),
    "@/components/jobs/tailoring-entry-point": { TailoringEntryPoint: "Entry" },
    "@/components/jobs/extension-autofill": { ExtensionAutofill: "ExtensionAutofill" },
    "@/components/jobs/opportunity-details": detailUi,
    "@/components/jobs/match-requirements": { RequirementList: "RequirementList", MatchChips: "MatchChips" },
    "@/lib/job-description": await load("../src/lib/job-description.ts"),
  };
  const detail = await load("../src/components/jobs/opportunity-detail-view.tsx", dependencies);
  // Nothing is selected on load, so each render picks the first card before reading its brief.
  let slots = [], cursor = 0;
  const jobsReact = { ...dependencies.react, useState(initial) {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = initial;
    return [slots[slot], (next) => { slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }];
  } };
  const jobs = await load("../src/components/workspace/recommended-jobs.tsx", {
    ...dependencies, react: jobsReact, "@/components/jobs/opportunity-detail-view": detail,
  });
  function RecommendedJobs(props) {
    slots = []; cursor = 0;
    nodes(jobs.RecommendedJobs(props)).find((node) => node.type === "JobCard").props.onSelect();
    cursor = 0;
    return jobs.RecommendedJobs(props);
  }
  const description = "Original description\nhttps://example.com/unrelated";
  for (const url of ["https://example.com/apply", "http://example.com/apply", "javascript:alert(1)", "https://user:pass@example.com/apply"]) {
    const job = { id: "job", title: "Role", opportunity_type: "internship", organization: "Stripe", url, description,
      location: "City", skills: [{ id: "skill", name: "Python" }], degree_level: "master", study_year: [1],
      posted_at: "2026-10-08T00:00:00Z", deadline: "2026-11-02", is_active: false };
    const tree = RecommendedJobs({ items: [{ opportunity: job, match: { score: 72, eligibility: "eligible", reasons: ["Reason"] } }] });
    assert.equal(nodes(tree).find((node) => node.type === "JobCard").props.job.companyHref, "/companies/stripe", "Jobs cards link to the workspace company page");
    const briefs = nodes(tree).filter((node) => node.type === detail.OpportunityDetailView);
    assert.equal(briefs.length, 2);
    for (const brief of briefs) {
      const content = nodes(brief.type({ ...brief.props, assessment: {
        match: { score: 72, eligibility: "unknown" }, eligibility: { status: "eligible", reasons: [] },
      } }));
      const source = content.find((node) => node.type === "a");
      assert.equal(Boolean(source), /^https?:\/\/example/.test(url));
      if (source) {
        assert.equal(source.props.rel, "noopener noreferrer");
        assert.equal(source.props.target, "_blank");
        assert.match(text(source), /View official listing/);
        assert.ok(nodes(source).some((node) => node.props.name === "external-link"));
      }
      assert.ok(content.some((node) => node.type === "Link" && node.props.href === "/opportunities/job"));
      assert.ok(content.some((node) => node.type === "Link" && node.props.href === "/companies/stripe"), "inside Jobs the company name links to the workspace company page");
      assert.equal(content.find((node) => node.type === "CompanyAvatar").props.initials, "S");
      assert.ok(content.some((node) => node.props.children === "72/100"));
      assert.ok(content.some((node) => node.props.children === "Eligible"));
      assert.deepEqual(content.filter((node) => node.type === "dt").map((node) => node.props.children),
        ["Degree level", "Study year", "Application deadline", "Published"]);
      assert.ok(content.some((node) => node.props.children === "Closed on InternCalling"));
      const position = (value) => content.findIndex((node) => node.props.children === value);
      assert.ok(position("At a glance") < position("Python"));
      assert.ok(position("Python") < position("View full details"));
      assert.ok(position("View full details") < position("About the opportunity"));
      assert.ok(position("Original description") < position("Match Score"));
      const controls = content.find((node) => node.type === "ApplicationControls");
      assert.equal(controls.props.tailoring.type, "Entry");
      assert.ok(content.indexOf(controls) < position("Match Score"));
      if (source) assert.ok(content.indexOf(controls) < content.indexOf(source));
    }
  }
  const tree = RecommendedJobs({ items: [{ opportunity: { id: "sparse", title: "Sparse", opportunity_type: "internship" }, match: null, status: "saved" }] });
  const brief = nodes(tree).find((node) => node.type === detail.OpportunityDetailView);
  const content = nodes(brief.type(brief.props));
  assert.equal(content.find((node) => node.type === "CompanyAvatar").props.initials, "–");
  assert.equal(brief.props.saveControl.props.status, "saved");
  assert.ok(!content.some((node) => node.type === "a" || node.type === "Entry"));
  assert.ok(content.some((node) => node.props.children === "At a glance"), "the deadline is always listed");
  assert.deepEqual(content.filter((node) => node.type === "dt").map((node) => node.props.children), ["Application deadline"], "only the deadline when nothing else is known");

  const amazon = "https://www.amazon.jobs/en/jobs/12345/example";
  const other = "https://www.amazon.jobs/en/jobs/67890/other";
  const before = "Software Engineer Intern in Berlin.\r\n\r\nRead https://example.invalid/Berlin for context.";
  const after = "Official source: " + other + "\r\nSource last checked: 2026-11-22.";
  const fixtureDescription = before + "\r\nOfficial source: <" + amazon + ">\r\n" + after;
  function listingBrief(description, url, title = "Software Engineer Intern", location = "Berlin") {
    const opportunity = { id: "amazon", title, location, description, url, skills: [], opportunity_type: "internship" };
    const tree = RecommendedJobs({ items: [{ opportunity, match: null }] });
    const brief = nodes(tree).find((node) => node.type === detail.OpportunityDetailView);
    return nodes(brief.type(brief.props));
  }
  function prose(brief) {
    return brief.find((node) => node.type === "div" && String(node.props.className).includes("max-w-prose"));
  }
  // One entry per rendered block (paragraph, heading or list item).
  function blocks(body) {
    return nodes(body).filter((node) => ["p", "li", "h3", "h4"].includes(node.type)).map((node) => renderedText(node.props.children));
  }
  const lines = (value) => value.split(/\r?\n/).filter(Boolean);
  function renderedText(value) {
    if (value == null || typeof value === "boolean") return "";
    if (typeof value === "string" || typeof value === "number") return String(value);
    if (Array.isArray(value)) return value.map(renderedText).join("");
    if (value.props?.["aria-hidden"]) return "";
    return renderedText(value.props?.children);
  }
  const amazonBrief = listingBrief(fixtureDescription, amazon);
  const descriptionNode = prose(amazonBrief);
  assert.deepEqual(blocks(descriptionNode), lines(before + "\r\n" + after));
  assert.deepEqual(nodes(descriptionNode).filter((node) => node.type === "strong").map((node) => node.props.children),
    ["Software Engineer Intern", "Berlin"]);
  assert.match(nodes(descriptionNode).find((node) => node.type === "span").props.className, /metadata-text/);
  assert.deepEqual(amazonBrief.filter((node) => node.type === "a").map((node) => node.props.href), [amazon]);
  assert.match(amazonBrief.find((node) => node.type === "a").props.className, /focus-visible:outline/);
  const inline = "Read Official source: " + amazon + " before applying.";
  assert.deepEqual(blocks(prose(listingBrief(inline, amazon))), [inline]);
  assert.deepEqual(blocks(prose(listingBrief(fixtureDescription, "javascript:alert(0)"))), lines(fixtureDescription));
  const sparse = prose(listingBrief("Details will follow.", amazon));
  assert.deepEqual(blocks(sparse), ["Details will follow."]);
  assert.equal(nodes(sparse).some((node) => node.type === "strong"), false);
  const labelled = ["Responsibilities", "• Discovery: Ask users about the problem.", "• Data & Privacy: Protect user information.",
    "• https://example.invalid/guide", "• Official source: " + other, "• Keep the original wording."].join("\n");
  const formatted = prose(listingBrief(labelled, amazon));
  assert.deepEqual(blocks(formatted), ["Responsibilities", "Discovery: Ask users about the problem.", "Data & Privacy: Protect user information.",
    "https://example.invalid/guide", "Official source: " + other, "Keep the original wording."]);
  assert.deepEqual(nodes(formatted).filter((node) => node.type === "strong").map((node) => node.props.children), ["Discovery:", "Data & Privacy:"]);
  const responsibilities = nodes(formatted).find((node) => ["h3", "h4"].includes(node.type));
  assert.ok(nodes(responsibilities).some((node) => node.type === "Icon" && node.props.name === "jobs"));
});
test("development route returns notFound in production and never imports real persistence",async()=>{const {default:Page}=await load("../src/app/dev/resume-tailoring/page.tsx",{"next/navigation":{notFound(){throw new Error("404");}},"@/components/dev/resume-tailoring-preview":{ResumeTailoringPreview:"Preview"},"react/jsx-runtime":runtime});const old=process.env.NODE_ENV;try{for(const mode of ["production","test"]){process.env.NODE_ENV=mode;assert.throws(()=>Page(),/404/);}process.env.NODE_ENV="development";assert.equal(Page().type,"Preview");}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;}for(const path of ["../src/lib/resume-tailoring-preview-service.ts","../src/components/dev/resume-tailoring-preview.tsx","../src/components/profile/resume-tailoring-flow.tsx"]){const code=await readFile(new URL(path,import.meta.url),"utf8");assert.doesNotMatch(code,/fetch\(|localStorage|IndexedDB|api\/v1|profile\/actions|skills-actions/);}});
