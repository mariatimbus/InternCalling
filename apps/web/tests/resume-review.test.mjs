import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
async function load(file,deps={}){const {outputText}=ts.transpileModule(await readFile(new URL(file,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});const exports={};new Function("require","exports",outputText)(name=>{assert.ok(name in deps,name);return deps[name];},exports);return exports;}
const profile=await load("../src/lib/profile-edit.ts"),experience=await load("../src/lib/experience.ts"),urls=await load("../src/lib/resume-link.ts"),skills=await load("../src/lib/profile-skills.ts");
const projects=await load("../src/lib/projects.ts",{"./experience":experience,"./resume-link":urls}),certificates=await load("../src/lib/certificates.ts",{"./experience":experience,"./resume-link":urls}),honours=await load("../src/lib/honours.ts",{"./experience":experience,"./resume-link":urls}),languages=await load("../src/lib/languages.ts",{"./resume-link":urls}),publications=await load("../src/lib/publications.ts",{"./experience":experience,"./resume-link":urls});
const model=await load("../src/lib/resume-review.ts",{"./profile-edit":profile,"./experience":experience,"./projects":projects,"./certificates":certificates,"./honours":honours,"./languages":languages,"./publications":publications,"./profile-skills":skills});
const preview=await load("../src/lib/resume-review-preview-service.ts",{"./resume-review":model});
const onboardingRules=await load("../src/lib/onboarding.ts");
const cvRules=await load("../src/lib/cv-onboarding.ts",{"./onboarding":onboardingRules});
const {ResumeReviewController}=await load("../src/lib/resume-review-controller.ts",{"./resume-review":model});
const signal=()=>new AbortController().signal;
// Most tests check explicit choices, so they start from an unselected draft (selected=false).
async function fixture(selected=false){const service=preview.createResumeReviewPreviewService({delayMs:0});const c=new ResumeReviewController(service,service.getSource(),undefined,0);await c.process();assert.equal(c.state.phase,"review");if(!selected)c.edit(draft=>{Object.assign(draft,model.createReviewDraft(c.state.result));});return {service,c};}
test("CV proposals start selected: changed facts, new skills and complete new entries",async()=>{const {c,service}=await fixture(true),result=c.state.result,draft=c.state.draft;
  for(const key of Object.keys(draft.profile)){const proposed=result.proposed.profile[key];assert.equal(draft.profile[key].apply,!!proposed?.trim()&&proposed.trim()!==result.snapshot.profile[key].trim(),key);}
  const saved=new Set(result.snapshot.skills);for(const row of draft.skills)assert.equal(row.apply,!saved.has(row.name.trim().toLowerCase()),row.name);
  for(const row of draft.collections){const candidate=result.proposed.collections.find(item=>item.key===row.key);if(model.alreadySaved(result,candidate))assert.equal(row.decision,"skip",row.key);}
  assert.ok(draft.collections.some(row=>row.decision==="add"));
  c.prepare();assert.deepEqual(c.state.errors,{});await c.confirm();assert.equal(c.state.phase,"success");assert.ok(service.snapshot().collections.experience.length>=result.snapshot.collections.experience.length);c.dispose();});
function chooseCollection(draft,result,key,decision,targetId=""){const choice=draft.collections.find(row=>row.key===key),candidate=result.proposed.collections.find(row=>row.key===key);choice.decision=decision;choice.targetId=targetId;for(const [field,value]of Object.entries(choice.fields))value.apply=model.providedReviewValue(candidate.values[field]);}
function chooseHeadline(c,text="Corrected introduction"){c.edit(draft=>{draft.profile.headline={apply:true,value:text};});c.prepare();assert.equal(c.state.phase,"confirm");}
test("strict result guards reject missing/invalid structures and unknown fields",async()=>{const {c}=await fixture(),result=c.state.result;assert.equal(model.isParsingResult(result),true);for(const value of [null,{}, {...result,snapshot:null},{...result,proposed:{...result.proposed,profile:{headline:42}}},{...result,proposed:{...result.proposed,collections:[{key:"bad",section:"experience",values:{unexpected:"x"},warnings:[]}]}}])assert.equal(model.isParsingResult(value),false);c.dispose();});
test("all changes start skipped; missing extracted fields never erase existing values",async()=>{const {c,service}=await fixture(),before=service.snapshot();assert.equal(c.state.draft.profile.bio.apply,false);assert.equal(c.state.draft.profile.bio.value,undefined);c.edit(draft=>{draft.profile.headline.apply=true;});c.prepare();assert.deepEqual(c.state.changes.profile,{headline:"Proposed introduction"});await c.confirm();assert.equal(c.state.phase,"success");assert.equal(service.snapshot().profile.bio,before.profile.bio);assert.equal(service.snapshot().profile.university,before.profile.university);assert.deepEqual(service.snapshot().collections,before.collections);c.dispose();});
test("edit/skip and explicit clearing submit only chosen changed fields",async()=>{const {c,service}=await fixture();c.prepare();assert.ok(c.state.errors.review);c.edit(draft=>{draft.profile.headline={apply:true,value:"Corrected"};draft.profile.bio={apply:true,value:""};draft.profile.university={apply:false,value:"Unselected correction"};});c.prepare();assert.deepEqual(c.state.changes.profile,{headline:"Corrected",bio:null});await c.confirm();assert.equal(service.snapshot().profile.bio,"");assert.equal(service.snapshot().profile.university,"Synthetic University");c.dispose();});
test("collection update requires an exact ID and preserves missing fields/revisions/order",async()=>{const {c,service}=await fixture(),result=c.state.result;c.edit(draft=>chooseCollection(draft,result,"project","update"));c.prepare();assert.ok(c.state.errors.project);c.edit(draft=>{draft.collections.find(row=>row.key==="project").targetId="saved-project";});c.prepare();assert.equal(c.state.changes.collections[0].operation,"update");assert.deepEqual(c.state.changes.collections[0].target,{id:"saved-project",revision:1});assert.equal(Object.hasOwn(c.state.changes.collections[0].fields,"description"),false);await c.confirm();const row=service.snapshot().collections.projects[0];assert.equal(row.values.description,"Keep this project description");assert.equal(row.id,"saved-project");assert.equal(row.revision,2);assert.equal(row.position,1);c.dispose();});
test("similar titles never match automatically; add is explicit and cannot overwrite either saved role",async()=>{const {c,service}=await fixture(),result=c.state.result,before=service.snapshot().collections.experience;c.edit(draft=>chooseCollection(draft,result,"role","add"));c.prepare();assert.equal(c.state.changes.collections[0].target,undefined);await c.confirm();assert.deepEqual(service.snapshot().collections.experience.slice(0,2),before);assert.equal(service.snapshot().collections.experience.length,3);assert.equal(service.snapshot().collections.experience[2].values.endDate,null);c.dispose();});
test("all six structured sections validate with partial/unknown dates and ordered authors",async()=>{const {c,service}=await fixture(),result=c.state.result;c.edit(draft=>{for(const row of draft.collections)chooseCollection(draft,result,row.key,"add");});c.prepare();assert.deepEqual(c.state.errors,{});assert.equal(c.state.changes.collections.length,6);await c.confirm();assert.equal(c.state.phase,"success");const saved=service.snapshot();for(const section of model.reviewSections)assert.ok(saved.collections[section].length);assert.equal(saved.collections.publications[0].values.authors,"Author Z\nAuthor A");assert.equal(saved.collections.publications[0].values.publicationDate,"2025-02");assert.equal(saved.collections.certificates[0].values.expirationDate,null);assert.equal(saved.collections.languages[0].values.cefr,null);c.dispose();});
test("selected semantic errors are correctable; unselected invalid proposals are harmless",async()=>{const {c}=await fixture(),result=c.state.result;c.edit(draft=>{draft.profile.graduation_year={apply:true,value:"2024.5"};chooseCollection(draft,result,"publication","add");draft.collections.find(row=>row.key==="publication").fields.doi={apply:true,value:"javascript:bad"};});c.prepare();assert.ok(c.state.errors["profile.graduation_year"]);assert.ok(c.state.errors["publication.doi"]);c.edit(draft=>{draft.profile.graduation_year.apply=false;draft.collections.find(row=>row.key==="publication").fields.doi.apply=false;});c.prepare();assert.equal(c.state.phase,"confirm");c.dispose();});
test("skill normalization deduplicates additions and never removes saved skills",async()=>{const {c,service}=await fixture();c.edit(draft=>{for(const row of draft.skills)row.apply=true;draft.skills.push({key:"duplicate",name:" JAVASCRIPT ",apply:true});});c.prepare();assert.deepEqual(c.state.changes.skills,{add:["javascript"]});await c.confirm();assert.deepEqual(service.snapshot().skills,["python","javascript"]);c.dispose();});
test("Cancel discards review only; processing abort/late result cannot revive it",async()=>{const {c,service}=await fixture(),before=service.snapshot();chooseHeadline(c);c.cancel();assert.equal(c.state.phase,"cancelled");assert.equal(c.state.draft,null);assert.deepEqual(service.snapshot(),before);c.dispose();let resolve;const pending=new Promise(done=>{resolve=done;});const late=new ResumeReviewController({...service,start:async()=>pending},service.getSource(),undefined,0);const process=late.process();late.cancel();resolve({id:"late",source:service.getSource(),profileRevision:"old",status:"ready"});await process;assert.equal(late.state.phase,"cancelled");late.dispose();});
test("processing failure, missing/invalid result and result request failure can retry without writes",async()=>{for(const failure of ["processing","missing","invalid","result"]){const service=preview.createResumeReviewPreviewService({delayMs:0}),before=service.snapshot(),c=new ResumeReviewController(service,service.getSource(),undefined,0);service.failNext(failure);await c.process();assert.ok(c.state.errors.processing);assert.equal(c.state.result,null);assert.deepEqual(service.snapshot(),before);await c.process();assert.equal(c.state.phase,"review");c.dispose();}});
test("definite save failure retains review and supports correction/retry",async()=>{const {c,service}=await fixture(),before=service.snapshot();chooseHeadline(c);const request=c.state.changes.requestId;service.failNext("save");await c.confirm();assert.equal(c.state.phase,"confirm");assert.equal(c.state.uncertain,false);assert.equal(c.state.changes.requestId,request);assert.deepEqual(service.snapshot(),before);await c.confirm();assert.equal(c.state.phase,"success");c.dispose();});
test("lost response retries the same explicit request idempotently without duplicate collection entries",async()=>{const {c,service}=await fixture(),result=c.state.result;c.edit(draft=>chooseCollection(draft,result,"award","add"));c.prepare();const request=c.state.changes.requestId;service.failNext("uncertain");await c.confirm();assert.equal(c.state.phase,"confirm");assert.equal(c.state.uncertain,true);assert.equal(service.snapshot().collections.honours.length,1);c.back();assert.equal(c.state.phase,"confirm");await c.confirm();assert.equal(c.state.phase,"success");assert.equal(c.state.receipt.requestId,request);assert.equal(service.snapshot().collections.honours.length,1);c.dispose();});
test("profile/resume and entry revision conflicts never overwrite current data",async()=>{
  for(const source of ["profile","resume"]){
    const {c,service}=await fixture();chooseHeadline(c);
    if(source==="profile")service.changeProfile();else service.changeResume();
    const before=service.snapshot();await c.confirm();assert.equal(c.state.stale,true);assert.ok(c.state.draft);assert.deepEqual(service.snapshot(),before);await c.confirm();assert.deepEqual(service.snapshot(),before);c.dispose();
  }
  const {c,service}=await fixture(),result=c.state.result;c.edit(draft=>chooseCollection(draft,result,"project","update","saved-project"));c.prepare();const snapshot=service.snapshot();snapshot.collections.projects[0].revision++;assert.throws(()=>model.applyReviewChanges(snapshot,c.state.changes),model.ResumeReviewConflict);c.dispose();
});
test("atomic copy validation prevents partial changes when a later collection fails",async()=>{const {c,service}=await fixture(),before=service.snapshot(),result=c.state.result;c.edit(draft=>{draft.profile.headline={apply:true,value:"Do not partially save"};chooseCollection(draft,result,"award","add");});c.prepare();const invalid=structuredClone(c.state.changes);invalid.collections.push({section:"languages",proposalKey:"bad-language",operation:"add",fields:{name:"",cefr:""}});await assert.rejects(service.confirm(invalid,{signal:signal()}),model.ResumeReviewRejected);assert.deepEqual(service.snapshot(),before);c.dispose();});
test("pending confirmation blocks duplicates/cancellation and unmount ignores late confirmation",async()=>{const service=preview.createResumeReviewPreviewService({delayMs:0});let resolve,calls=0;const wait=new Promise(done=>{resolve=done;});const proxy={...service,confirm:async changes=>{calls++;await wait;return service.confirm(changes,{signal:signal()});}},c=new ResumeReviewController(proxy,service.getSource(),undefined,0);await c.process();chooseHeadline(c);const pending=c.confirm();await c.confirm();c.cancel();assert.equal(calls,1);assert.equal(c.state.phase,"saving");c.dispose();const state=c.state;resolve();await pending;assert.equal(c.state,state);});

const jsx=(type,props)=>({type,props:props??{}}),runtime={jsx,jsxs:jsx};
function nodes(tree){return !tree||typeof tree!=="object"?[]:[tree,...[tree.props?.children].flat(Infinity).flatMap(nodes)];}
const button=(tree,label)=>nodes(tree).find(n=>n.type==="Button"&&n.props.children===label);
async function component(service){const values=[],refs=[],effects=[];let index=0,refIndex=0;const react={useId:()=>"review-fixture",useRef(current){const slot=refIndex++;return refs[slot]??={current};},useEffect(effect){effects.push(effect);},useState(initial){const slot=index++;if(!(slot in values))values[slot]=typeof initial==="function"?initial():initial;return [values[slot],next=>{values[slot]=typeof next==="function"?next(values[slot]):next;}];}};const base=await load("../src/lib/resume-review-controller.ts",{"./resume-review":model});class FastController extends base.ResumeReviewController{constructor(service,source,callback){super(service,source,callback,0);}}const {ResumeReviewFlow}=await load("../src/components/profile/resume-review-flow.tsx",{react,"react/jsx-runtime":runtime,"@/lib/resume-review-controller":{...base,ResumeReviewController:FastController},"@/lib/resume-review":model,"@/lib/profile-edit":profile,"@/lib/profile-skills":skills,"@/lib/cv-onboarding":cvRules,"@/components/ui/input":{Input:"Input"},"@/components/ui/select":{Select:"Select"},"@/components/ui/graduation-year-select":{GraduationYearSelect:"GraduationYearSelect"},"@/components/ui/button":{Button:"Button"},"@/components/ui/field":{Field:"Field",fieldControl:""},"./grouped-skill-picker":{GroupedSkillPicker:"SkillPicker"}});const source=service?.getSource();const render=()=>{index=0;refIndex=0;return ResumeReviewFlow({service,source});};render();const cleanup=effects[0]();return{render,cleanup};}
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
test("component exposes existing/proposed editing and explicit review/confirm, with no early success",async()=>{
  const service=preview.createResumeReviewPreviewService({delayMs:0}),f=await component(service),before=service.snapshot();
  button(f.render(),"Start review").props.onClick();assert.match(JSON.stringify(f.render()),/Processing status/);
  for(let i=0;i<10&&!nodes(f.render()).some(n=>n.props?.path==="profile.headline");i++)await tick();
  let field=nodes(f.render()).find(n=>n.props?.path==="profile.headline");assert.equal(field.props.existing,"Existing introduction");assert.equal(field.props.choice.value,"Proposed introduction");assert.equal(field.props.choice.apply,true);  // CV proposals start selected
  field.props.onChange("Edited by reviewer");field=nodes(f.render()).find(n=>n.props?.path==="profile.headline");field.props.onApply(true);
  button(f.render(),"Review selected changes").props.onClick();assert.ok(button(f.render(),"Confirm selected changes"));assert.deepEqual(service.snapshot(),before);
  button(f.render(),"Back to review").props.onClick();field=nodes(f.render()).find(n=>n.props?.path==="profile.headline");assert.equal(field.props.choice.value,"Edited by reviewer");
  button(f.render(),"Review selected changes").props.onClick();button(f.render(),"Confirm selected changes").props.onClick();assert.equal(button(f.render(),"Confirming...").props.disabled,true);await tick();assert.equal(service.snapshot().profile.headline,"Edited by reviewer");assert.match(JSON.stringify(f.render()),/Confirmation received/);f.cleanup();
});
test("the proposed graduation year is picked from the year list and a CV value outside it shows selected; other proposals stay text",async()=>{
  const years=await load("../src/lib/graduation-years.ts"),{GraduationYearSelect}=await load("../src/components/ui/graduation-year-select.tsx",{"react/jsx-runtime":runtime,"@/lib/graduation-years":years,"./select":{Select:"Select"}});
  const service=preview.createResumeReviewPreviewService({delayMs:0}),f=await component(service);
  button(f.render(),"Start review").props.onClick();
  for(let i=0;i<10&&!nodes(f.render()).some(n=>n.props?.path==="profile.graduation_year");i++)await tick();
  const field=()=>nodes(f.render()).find(n=>n.props?.path==="profile.graduation_year");
  const control=(props=field().props)=>nodes(field().type(props)).find(n=>n.props?.["data-review-path"]==="profile.graduation_year");
  const outside=String(new Date().getFullYear()-30);
  field().props.onChange(outside);
  const select=control();
  assert.equal(select.type,"GraduationYearSelect");
  assert.deepEqual([select.props.name,select.props.label,select.props.value],["profile.graduation_year","Proposed Graduation year",outside]);
  const rendered=GraduationYearSelect(select.props),listed=[rendered.props.children].flat(Infinity).filter(n=>n?.type==="option").map(n=>n.props.value);
  assert.equal(rendered.props.value,outside);assert.ok(listed.includes(outside),"the CV value outside the range is listed and selected");
  assert.equal(control({...field().props,choice:{apply:true,value:2029}}).props.value,"2029","a numeric CV value is selected too");
  assert.equal(control({...field().props,choice:{apply:true,value:undefined}}).props.value,"");
  select.props.onChange({target:{value:"2027"}});assert.equal(field().props.choice.value,"2027","the choice is still the text sent as before");
  const university=nodes(f.render()).find(n=>n.props?.path==="profile.university");
  assert.equal(nodes(university.type(university.props)).find(n=>n.props?.["data-review-path"]==="profile.university").type,"Input");
  f.cleanup();
});
test("skill category discovery modifies review only and Cancel leaves saved profile/skills intact",async()=>{
  const service=preview.createResumeReviewPreviewService({delayMs:0}),f=await component(service),before=service.snapshot();button(f.render(),"Start review").props.onClick();for(let i=0;i<10&&!nodes(f.render()).some(n=>n.type==="SkillPicker");i++)await tick();
  const picker=nodes(f.render()).find(n=>n.type==="SkillPicker");assert.ok(picker);await picker.props.onAdd("typescript");assert.deepEqual(service.snapshot(),before);
  const next=nodes(f.render()).find(n=>n.type==="SkillPicker");assert.ok(next.props.selected.some(row=>row.name==="typescript"));
  button(f.render(),"Cancel review draft").props.onClick();assert.match(JSON.stringify(f.render()),/Review draft discarded/);assert.deepEqual(service.snapshot(),before);f.cleanup();
});
test("unconnected review stays unavailable; synthetic preview is gated and absent from real Profile",async()=>{
  const f=await component();assert.match(JSON.stringify(f.render()),/Not available yet/);assert.equal(button(f.render(),"Start review"),undefined);f.cleanup?.();
  const {default:Page}=await load("../src/app/dev/resume-review/page.tsx",{"next/navigation":{notFound(){throw new Error("404");}},"@/components/dev/resume-review-preview":{ResumeReviewPreview:"Preview"},"react/jsx-runtime":runtime});const old=process.env.NODE_ENV;try{for(const mode of ["production","test"]){process.env.NODE_ENV=mode;assert.throws(()=>Page(),/404/);}process.env.NODE_ENV="development";assert.equal(Page().type,"Preview");}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;}
  const hub=await readFile(new URL("../src/components/profile/profile-hub.tsx",import.meta.url),"utf8");assert.doesNotMatch(hub,/preview-service|synthetic|Preview|ResumeReviewFlow|ResumePdfSection/);
  const library=await readFile(new URL("../src/components/resumes/resume-library.tsx",import.meta.url),"utf8");assert.doesNotMatch(library,/ResumeReviewFlow|services.review|preview-service|synthetic|Preview/);
});

test("unextracted boolean/list/date facts remain null in confirmed collection snapshots",async()=>{
  const {c,service}=await fixture(),result=c.state.result;
  c.edit(draft=>{for(const key of ["role","certificate","language","project"])chooseCollection(draft,result,key,"add");});c.prepare();await c.confirm();assert.equal(c.state.phase,"success");
  const saved=service.snapshot();assert.equal(saved.collections.languages[0].values.native,null);assert.equal(saved.collections.languages[0].values.cefr,null);assert.equal(saved.collections.certificates[0].values.doesNotExpire,null);assert.equal(saved.collections.experience[2].values.current,null);assert.equal(saved.collections.experience[2].values.endDate,null);
  assert.equal(saved.collections.projects[1].values.ongoing,null);assert.equal(model.isReviewSnapshot(saved),true);c.dispose();
});

test("checking a missing blank field explicitly clears it without inventing a boolean value",async()=>{
  const service=preview.createResumeReviewPreviewService({delayMs:0}),f=await component(service);button(f.render(),"Start review").props.onClick();for(let i=0;i<10&&!nodes(f.render()).some(n=>n.props?.path==="profile.bio");i++)await tick();
  const bio=nodes(f.render()).find(n=>n.props?.path==="profile.bio"),rendered=bio.type(bio.props);
  nodes(rendered).find(n=>n.type==="input"&&n.props.type==="checkbox").props.onChange({target:{checked:true}});
  button(f.render(),"Review selected changes").props.onClick();assert.ok(button(f.render(),"Confirm selected changes"));button(f.render(),"Confirm selected changes").props.onClick();await tick();assert.equal(service.snapshot().profile.bio,"");f.cleanup();
});
test("onboarding saves only complete new CV entries, never profile fields or skills",async()=>{const {c,service}=await fixture(),result=c.state.result;const changes=model.sectionChanges(result,"onboarding-1");assert.ok(changes);assert.deepEqual(changes.profile,{});assert.deepEqual(changes.skills,{add:[]});assert.ok(changes.collections.length>0&&changes.collections.every(change=>change.operation==="add"));for(const change of changes.collections){const candidate=result.proposed.collections.find(row=>row.key===change.proposalKey);assert.equal(model.alreadySaved(result,candidate),false);}
  const saved=await service.confirm(changes,{signal:new AbortController().signal});assert.ok(saved.snapshot);c.dispose();});
const onboardingCv=await load("../src/lib/onboarding-cv.ts",{"./resume-review":model});
test("manual onboarding starts each optional section empty and validates only added entries",()=>{
  const entry=onboardingCv.newOnboardingEntry("projects","manual-1");
  assert.equal(entry.section,"projects");assert.equal(entry.include,true);
  assert.deepEqual(onboardingCv.manualEntryDraft(entry).errors,{name:"Enter 1 to 255 characters."});
  const edited={...entry,values:{...entry.values,name:"Portfolio",technologies:"React, TypeScript"}};
  const result=onboardingCv.manualEntryDraft(edited);
  assert.deepEqual(result.errors,{});assert.deepEqual(result.values.technologies,["React","TypeScript"]);
});
test("onboarding shows incomplete CV entries so the student can correct them",async()=>{
  const {c}=await fixture();
  const result=structuredClone(c.state.result);
  result.proposed.collections.push({key:"incomplete-project",section:"projects",values:{name:""},warnings:["Missing title"]});
  assert.ok(onboardingCv.onboardingEntries(result).some(entry=>entry.key==="incomplete-project"));
  c.dispose();
});
test("CV language names and proficiency are separate, including Native",async()=>{
  const {c}=await fixture();
  const result=structuredClone(c.state.result);
  result.proposed.collections.push({key:"english-level",section:"languages",values:{name:"English C2"},warnings:[]});
  result.proposed.collections.push({key:"romanian-native",section:"languages",values:{name:"Romanian Native"},warnings:[]});
  const entries=onboardingCv.onboardingEntries(result);
  const english=entries.find(entry=>entry.key==="english-level"), romanian=entries.find(entry=>entry.key==="romanian-native");
  assert.equal(english.values.name,"English");assert.equal(english.values.cefr,"C2");
  assert.equal(onboardingCv.entryLabel(english),"English");
  assert.equal(romanian.values.name,"Romanian");assert.equal(romanian.values.native,true);
  c.dispose();
});
test("onboarding lists new CV entries ticked, saves them as edited and only when ticked",async()=>{
  const service=preview.createResumeReviewPreviewService({delayMs:0});const c=new ResumeReviewController(service,service.getSource(),undefined,0);await c.process();const result=c.state.result;
  const entries=onboardingCv.onboardingEntries(result);
  assert.ok(entries.length>0);assert.ok(entries.every(entry=>entry.include));
  for(const entry of entries)assert.equal(model.alreadySaved(result,result.proposed.collections.find(row=>row.key===entry.key)),false);
  assert.ok(entries.every(entry=>onboardingCv.entryLabel(entry).length>0));
  // Untick everything: nothing to save, no errors.
  assert.deepEqual(onboardingCv.onboardingChanges(result,entries.map(entry=>({...entry,include:false})),"r1"),{changes:null,errors:{}});
  // Edit one entry: the edited value is what gets saved.
  const [first,...rest]=entries;const field=onboardingCv.entryFields[first.section][0].key;
  const edited=[{...first,values:{...first.values,[field]:"Edited by student"}},...rest];
  const {changes,errors}=onboardingCv.onboardingChanges(result,edited,"r2");
  assert.deepEqual(errors,{});assert.equal(changes.collections.length,entries.length);
  assert.equal(changes.collections.find(row=>row.proposalKey===first.key).fields[field],"Edited by student");
  // A required field emptied is reported against that entry, and nothing is built.
  const broken=onboardingCv.onboardingChanges(result,[{...first,values:{...first.values,[field]:""}}],"r3");
  assert.equal(broken.changes,null);assert.ok(Object.keys(broken.errors).some(key=>key.startsWith(first.key)));
  c.dispose();
});
test("onboarding technologies are typed as text and saved as a list",async()=>{
  const service=preview.createResumeReviewPreviewService({delayMs:0});const c=new ResumeReviewController(service,service.getSource(),undefined,0);await c.process();const result=c.state.result;
  const project=onboardingCv.onboardingEntries(result).find(entry=>entry.section==="projects");
  assert.ok(project,"the preview CV has a new project");{const {changes,errors}=onboardingCv.onboardingChanges(result,[{...project,values:{...project.values,technologies:"React,  Vue , "}}],"r4");
    assert.deepEqual(errors,{});assert.deepEqual(changes.collections[0].fields.technologies,["React","Vue"]);}
  c.dispose();
});
