import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
let m;
const root = fileURLToPath(new URL('../', import.meta.url));
before(async () => {
  globalThis.window = { setTimeout: () => 0, clearTimeout() {} };
  const out = await build({ stdin: { contents: `export {Generator} from './src/generator'; export {LlmClient} from './src/llm'; export {InboxStore} from './src/store'; export {makeHighlight} from './src/model'; export {parseInboxJson} from './src/inboxData'; export {resolveCardEvidence} from './src/cardEvidence'; export {summarizeExport} from './src/exportSummary'; export {humanWriterSystem,validateHighlightCards} from './src/singlePass'; export {renderedCardReviews} from './src/generation';`, resolveDir: root }, bundle: true, write: false, format: 'cjs', platform: 'node', external: ['obsidian'], logLevel: 'silent' });
  const mod = new Module('single-pass-tests');
  mod.require = id => id === 'obsidian' ? { Notice: class {}, normalizePath: p => p } : Module.createRequire(import.meta.url)(id);
  mod._compile(out.outputFiles[0].text, 'single-pass-tests');
  m = mod.exports;
});
const source = 'The fictional Tovan alarm turns amber when pressure falls below 12 units.';
const response = () => ({ cards: [{ kind: 'qa', front: 'Under what pressure condition does the Tovan alarm turn amber?', back: 'When pressure falls below 12 units.', text: '', evidenceQuotes: [source] }], omitted: [] });
async function fixture() {
  const files = new Map();
  const adapter = { exists: async p => files.has(p), mkdir: async () => {}, read: async p => { assert.ok(files.has(p)); return files.get(p); }, write: async (p,t) => { files.set(p,t); }, rename: async (a,b) => { assert.ok(files.has(a)); assert.equal(files.has(b),false); files.set(b,files.get(a));files.delete(a); }, remove: async p => { files.delete(p); } };
  const store = new m.InboxStore({vault:{adapter}}, 'synthetic'); await store.load();
  const h = m.makeHighlight({sourcePath:'synthetic.md',sourceTitle:'Fictional test',text:source}); store.add(h);
  const settings = { provider:'codex',codexModel:'synthetic',effort:'low',language:'',concurrency:1,notifyWhenReady:false };
  const llm = new m.LlmClient(()=>settings), calls=[];
  const backend = { async complete(req) { calls.push(req); return req.schema.parse(response()); } };
  llm.codex=backend;
  const plugin = {store,settings,llm,refreshStatusBar(){}};
  const g=new m.Generator(plugin,{release:'synthetic-release'});
  return {files,adapter,store,h,settings,llm,calls,backend,plugin,g};
}
async function drain(g) { while(g.pending.size) await Promise.all([...g.pending]); }
test('public generation makes one source-evidenced writing request and publishes drafts for human review', async()=>{
  const f=await fixture();
  try {
    f.g.enqueue(f.h); await drain(f.g);
    assert.deepEqual(f.calls.map(r=>r.label),['flashcards']);
    assert.equal(f.h.status,'ready'); assert.equal(f.h.cards.length,1);
    assert.equal(f.h.cards[0].status,'pending'); assert.equal(f.h.cards[0].critiqueRan,undefined);
    assert.equal(f.h.generation.mode,'human-review');
    assert.deepEqual(f.h.cards[0].humanReview.evidenceQuotes,[source]);
    assert.equal(f.h.cards[0].generation,undefined,'must not fabricate an AI audit');
    const system=f.calls[0].system;
    for (const section of ['twenty_rules','flashcard_writer','prepare','examples','application_contract','output']) assert.match(system,new RegExp(`<${section}(?:>| )`));
    const rules = system.match(/<twenty_rules>\s*([\s\S]*?)\s*<\/twenty_rules>/)?.[1];
    assert.match(rules, /<card_rules>\s*4\. Test one independently gradable target per review/);
    assert.deepEqual([...rules.matchAll(/^(\d+)\. /gm)].map(match => Number(match[1])), [4, 5, 7, 9, 10, 11, 12, 16, 17]);
    const cloze = rules.match(/<example skill="group_independent_clozes">\s*([^\n]+)/)?.[1];
    const views = m.renderedCardReviews({ kind: 'cloze', text: cloze });
    assert.deepEqual(views.map(view => view.ordinal), [1, 2]);
    assert.match(views[0].visibleCue, /bench mode.*25 ms.*field mode/);
    assert.doesNotMatch(views[0].visibleCue, /12 ms/);
    assert.match(views[1].visibleCue, /12 ms.*bench mode.*field mode/);
    assert.doesNotMatch(views[1].visibleCue, /25 ms/);
    assert.match(system,/adapted from Andy Matuschak/i); assert.match(system,/adapted from AnkiMCP/i);
    assert.equal(m.parseInboxJson(f.files.get(f.store.filePath)).ok,true);
    assert.equal(m.resolveCardEvidence(f.h,f.h.cards[0]).state,'resolved');
  } finally {f.store.close();}
});

test('the shipped worked examples pass local validation against their own inputs', () => {
  const system = m.humanWriterSystem({});
  const examples = [...system.matchAll(/<example source="([^"]+)">\s*<input>([^<]+)<\/input>[\s\S]*?<result>([^<]+)<\/result>[\s\S]*?<\/example>/g)];
  assert.equal(examples.length, 4);
  const sources = new Set();
  let omissions = 0, twoReviewNotes = 0;
  for (const [, attribution, text, output] of examples) {
    sources.add(attribution);
    const result = m.validateHighlightCards(JSON.parse(output), { text });
    omissions += result.omitted.length;
    for (const card of result.cards) {
      if (card.kind !== 'cloze') continue;
      const reviews = m.renderedCardReviews(card);
      assert.ok(reviews.length >= 1);
      if (reviews.length === 2) {
        twoReviewNotes++;
        assert.deepEqual(reviews.map(review => review.ordinal), [1, 2]);
        assert.match(reviews[0].visibleCue, /France/);
        assert.match(reviews[1].visibleCue, /Paris/);
        assert.doesNotMatch(reviews[0].visibleCue, /Paris/);
        assert.doesNotMatch(reviews[1].visibleCue, /France/);
      }
    }
  }
  assert.equal(sources.size, 2);
  assert.equal(omissions, 1);
  assert.equal(twoReviewNotes, 1);
});

test('both saved prompt overrides reach the same request and leave the fixed contract in place', async () => {
  const f = await fixture();
  f.settings.systemPrompts = { twentyRules: 'Rules override', flashcardWriter: 'Writer override' };
  try {
    f.g.enqueue(f.h); await drain(f.g);
    assert.deepEqual(f.calls.map(r => r.label), ['flashcards']);
    assert.match(f.calls[0].system, /<twenty_rules>\s*Rules override\s*<\/twenty_rules>/);
    assert.match(f.calls[0].system, /<flashcard_writer>\s*Writer override\s*<\/flashcard_writer>/);
    assert.match(f.calls[0].system, /<application_contract>[\s\S]*Only highlight is answer evidence/);
    assert.match(f.calls[0].system, /<output>[\s\S]*exact evidenceQuotes/);
    assert.equal(f.h.cards[0].status, 'pending');
  } finally { f.store.close(); }
});

function deferred() { let resolve; const promise=new Promise(r=>resolve=r); return {promise,resolve}; }

test('unrelated changes during a snapshot save do not reject the generation checkpoint',async()=>{
 const f=await fixture(),write=f.adapter.write; let injected=false;
 f.adapter.write=async(p,t)=>{ await write(p,t); if(!injected){injected=true; const other=m.makeHighlight({sourcePath:'other.md',sourceTitle:'Other',text:'Unrelated.'});other.status='ready';f.store.add(other);} };
 try {f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.status,'ready');assert.equal(f.calls.length,1);assert.equal(f.h.cards.length,1);await f.store.flush();assert.equal(f.store.hasUnsavedChanges,false);}finally{f.store.close();}
});

test('real persistence failures prevent provider dispatch and preserve existing cards',async()=>{
 const f=await fixture(),error=console.error; f.adapter.write=async()=>{throw Error('synthetic disk full');};console.error=()=>{};
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.calls.length,0);assert.equal(f.h.status,'error');assert.match(f.h.error,/disk full/);assert.equal(f.store.hasUnsavedChanges,true);}finally{console.error=error;f.store.close();}
});

for(const change of ['source','prompt','dismiss','unload']) test(`pending writing cannot publish after ${change} changes`,async()=>{
 const f=await fixture(),entered=deferred(),release=deferred();
 f.backend.complete=async(req)=>{f.calls.push(req);entered.resolve();await release.promise;return response();};
 try{f.g.enqueue(f.h);await entered.promise;
 if(change==='source') f.h.text+=' Changed.';
 if(change==='prompt') f.settings.systemPrompts={flashcardWriter:'Changed instructions'};
 if(change==='dismiss') f.h.status='dismissed';
 const stopping=change==='unload'?f.g.stop():null;
 release.resolve();await drain(f.g);await stopping;
 assert.equal(f.h.cards.length,0);assert.equal(f.calls.length,1);
 assert.equal(f.h.status,change==='dismiss'?'dismissed':change==='unload'?'queued':'error');
 }finally{release.resolve();f.store.close();}
});

for(const bad of ['outside-evidence','malformed-cloze','empty-answer']) test(`invalid output ${bad} is refused without an automatic model retry`,async()=>{
 const f=await fixture();f.backend.complete=async(req)=>{f.calls.push(req);const r=response();
 if(bad==='outside-evidence')r.cards[0].evidenceQuotes=['This statement is not in the highlight.'];
 if(bad==='malformed-cloze')Object.assign(r.cards[0],{kind:'cloze',front:'',back:'',text:'The Tovan alarm {{c1::amber'});
 if(bad==='empty-answer')r.cards[0].back='';return r;};
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.status,'error');assert.equal(f.h.cards.length,0);assert.equal(f.calls.length,1);}finally{f.store.close();}
});

test('unknown writer outcome is not repeated on startup but explicit Retry permits it',async()=>{
 const f=await fixture(); f.g.kick=()=>{};f.g.enqueue(f.h);f.h.generation.writingRequested=true;
 try{await f.g.run(f.h);assert.equal(f.calls.length,0);assert.match(f.h.error,/outcome is unknown/);
 const old=structuredClone(f.h.generation);f.g.retry(f.h);await f.g.run(f.h);assert.equal(f.calls.length,1);assert.deepEqual(f.h.generationHistory,[old]);assert.equal(f.h.status,'ready');}finally{f.store.close();}
});

test('retained writer output resumes without a second paid request or duplicated cards',async()=>{
 const f=await fixture();f.g.kick=()=>{};f.g.enqueue(f.h);f.h.generation.writerOutput=response();f.h.generation.writingRequested=true;
 try{await f.g.run(f.h);assert.equal(f.calls.length,0);assert.equal(f.h.cards.length,1);f.h.status='queued';await f.g.run(f.h);assert.equal(f.h.cards.length,1);
 await f.store.flush();const reloaded=new m.InboxStore({vault:{adapter:f.adapter}},'synthetic');await reloaded.load();assert.deepEqual(reloaded.all()[0].cards,f.h.cards);reloaded.close();}finally{f.store.close();}
});

test('old multi-stage batches stay intact until an explicit retry starts the new writer',async()=>{
 const f=await fixture();f.h.generation={version:1,id:'old',instruction:'',inputKey:'old-key',phase:'blocked',blocked:[{cardId:'old-draft',reasons:['Old storage failure']}],writingRequested:true};
 const old=structuredClone(f.h.generation);
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.calls.length,0);assert.deepEqual(f.h.generation,old);assert.match(f.h.error,/Earlier multi-stage/);
 f.g.retry(f.h);await drain(f.g);assert.equal(f.calls.length,1);assert.deepEqual(f.h.generationHistory,[old]);assert.equal(f.h.cards.length,1);}finally{f.store.close();}
});

test('prompt payload keeps highlight separate from context and makes retired role prompts inert',async()=>{
 const f=await fixture();f.h.noteContext={text:'Context-only threshold: 99 units.',truncated:false};
 f.settings.systemPrompts={method:'RETIRED_METHOD',reader:'RETIRED_READER',writer:'RETIRED_WRITER',grader:'RETIRED_GRADER',principles:'RETIRED_PRINCIPLES',flashcards:'RETIRED_FLASHCARDS'};
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.status,'ready');const req=f.calls[0],data=JSON.parse(req.user);assert.equal(data.highlight,source);assert.equal(data.context.note.text,f.h.noteContext.text);
 assert.ok(!/RETIRED_/.test(req.system));assert.match(req.system,/general.knowledge/i);assert.match(req.system,/Only.*highlight/i);assert.equal(req.retryInvalidResponse,false);assert.equal(req.authorized(),false,'publication changes the authorized batch state');
 }finally{f.store.close();}
});

test('unsupported targets can be omitted without holding independent supported cards',async()=>{
 const f=await fixture();f.backend.complete=async req=>{f.calls.push(req);return {...response(),omitted:[{target:'alarm manufacturer',reason:'The highlight supplies no manufacturer.'}]};};
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.status,'ready');assert.equal(f.h.generation.omitted.length,1);assert.equal(f.h.cards.length,1);assert.equal(f.h.generation.audit,undefined);}finally{f.store.close();}
});

test('failed final publication save rolls back visible drafts but retains the paid writer result',async()=>{
 const f=await fixture(),write=f.adapter.write,error=console.error;let failed=false;
 f.adapter.write=async(p,t)=>{if(!failed&&JSON.parse(t).highlights[0]?.generation?.committed){failed=true;throw Error('synthetic final save failure');}await write(p,t);};console.error=()=>{};
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.status,'error');assert.equal(f.h.cards.length,0);assert.ok(f.h.generation.writerOutput);assert.equal(f.calls.length,1);
 f.g.retry(f.h);await drain(f.g);assert.equal(f.h.status,'ready');assert.equal(f.h.cards.length,1);assert.equal(f.calls.length,1);}finally{console.error=error;f.store.close();}
});

test('two concurrent highlights each require one request and retain separate evidence',async()=>{
 const f=await fixture();f.settings.concurrency=2;const other=m.makeHighlight({sourcePath:'second.md',sourceTitle:'Second',text:source});f.store.add(other);
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.calls.length,2);assert.ok([f.h,other].every(h=>h.status==='ready'&&h.cards.length===1));assert.notEqual(f.h.cards[0].id,other.cards[0].id);}finally{f.store.close();}
});


test('retry preserves old source findings and surfaces them during human export review',async()=>{
 const f=await fixture();
 f.h.generation={version:1,id:'old-source-held',instruction:'',inputKey:'old',phase:'blocked',preparation:{facts:[],plan:[],exclusions:[],omissions:[],conflicts:[{kind:'insufficient',quote:source,reason:'A prior source qualification remains unresolved.'}]}};
 const old=structuredClone(f.h.generation);
 try{f.h.status='error';f.g.retry(f.h);await drain(f.g);assert.equal(f.h.status,'ready');assert.deepEqual(f.h.generationHistory,[old]);
 const summary=m.summarizeExport([f.h],new Set([f.h.cards[0].id]));assert.ok(summary.warnings.some(w=>w.reasons.some(r=>r.includes('prior source qualification'))));
 }finally{f.store.close();}
});

test('durable drafts survive a later ready-status save failure and retry does not rewrite them',async()=>{
 const f=await fixture(),write=f.adapter.write,error=console.error;let failed=false;
 f.adapter.write=async(p,t)=>{const h=JSON.parse(t).highlights[0];if(!failed&&h?.generation?.committed&&h.status==='ready'){failed=true;throw Error('synthetic ready-status save failure');}await write(p,t);};console.error=()=>{};
 try{f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.cards.length,1,'already durable drafts must remain intact');assert.equal(f.h.status,'error');
 const original=structuredClone(f.h.cards[0]);f.g.retry(f.h);await drain(f.g);assert.equal(f.h.status,'ready');assert.equal(f.calls.length,1);assert.deepEqual(f.h.cards[0],original);
 }finally{console.error=error;f.store.close();}
});

for(const change of ['cli-path','existing-card-extra']) test(`pending writing is invalidated by ${change}`,async()=>{
 const f=await fixture(),entered=deferred(),release=deferred();
 if(change==='existing-card-extra')f.h.cards.push({id:'existing',highlightId:f.h.id,kind:'qa',front:'Existing question?',back:'Existing answer',text:'',extra:'old',status:'exported',edited:false,createdAt:'synthetic'});
 f.backend.complete=async req=>{f.calls.push(req);entered.resolve();await release.promise;return response();};
 try{f.g.enqueue(f.h);await entered.promise;if(change==='cli-path')f.settings.codexPath='/changed/codex';else f.h.cards[0].extra='newer edit';release.resolve();await drain(f.g);assert.equal(f.h.status,'error');assert.equal(f.h.cards.length,change==='cli-path'?0:1);}finally{release.resolve();f.store.close();}
});

test('changed human draft wording produces an evidence-review warning, not a fabricated verification badge',async()=>{
 const f=await fixture();try{f.g.enqueue(f.h);await drain(f.g);const c=f.h.cards[0];c.back='A human-edited answer.';
 const summary=m.summarizeExport([f.h],new Set([c.id]));assert.ok(summary.warnings.some(w=>w.reasons.some(r=>/evidence.*changed|wording.*evidence/i.test(r))));
 }finally{f.store.close();}
});

const plan=()=>({targets:[{target:'threshold',conditions:['Tovan'],answer:'below 12 units',retrievalType:'condition',evidenceQuotes:[source]}],omitted:[]});
for(const outcome of ['PASS','FAIL','UNSUPPORTED','missing']) test(`bounded repair and recheck: ${outcome}`, async()=>{
  const f=await fixture();f.h.instruction='Short';
  Object.assign(f.settings,{effort:'high',modelMode:'split',cheapModels:{codex:'retired'},reviewModels:{codex:'small'},repairModels:{codex:'fix'},extractModels:{codex:'extractor'},recheckModels:{codex:'last'}});
  const draft=response(); draft.cards.push({...draft.cards[0],front:'Alarm?'},{...draft.cards[0],front:'Unsupported?'});
  f.backend.complete=async req=>{
    f.calls.push(req);
    if(req.label==='extract')return plan();
    if(req.label==='flashcards')return draft;
    if(req.label==='recheck')return {reviews:outcome==='missing'?[]:[{id:0,status:outcome,reason:outcome==='PASS'?'':'still wrong'}]};
    if(req.label==='review')return req.schema.parse({reviews:['PASS','FAIL','UNSUPPORTED'].map((status,id)=>({id,status,reason:['','Which property?','Missing support'][id]}))});
    return req.schema.parse({repairs:[{index:1,card:{...draft.cards[1],front:'When does the Tovan alarm turn amber?'}}]});
  };
  f.g.enqueue(f.h); await drain(f.g);
  assert.deepEqual(f.calls.map(r=>[r.label,r.model,r.effort]),[
    ['extract','small','low'], ['flashcards','synthetic','high'], ['review','small','low'],
    ['correction','synthetic','high'], ['recheck','small','low'],
  ]);
  assert.match(f.calls[1].system,/False positive:/); assert.match(f.calls[2].system,/False negative:/);
  assert.deepEqual(JSON.parse(f.calls[3].user).failures.map(x=>x.index),[1]);
  assert.equal(f.h.cards[0].front,draft.cards[0].front);
  assert.equal(f.h.cards[0].humanReview.warning,undefined);
  for(const c of f.calls.slice(1)){
    const p=JSON.parse(c.user);assert.match(p.instruction,/Short/);assert.deepEqual(p.targets,plan().targets);assert.equal(p.highlight,source);
  }
  assert.equal(JSON.parse(f.calls[4].user).reviews.length,1);
  assert.equal(f.h.cards.length,outcome==='PASS'?2:1);
  if(outcome==='PASS')assert.equal(f.h.cards[1].front,'When does the Tovan alarm turn amber?');
  assert.match(JSON.stringify(f.h.generation.omitted),/Missing support/);
  await f.store.flush(true);
});

for (const scenario of ['pass','duplicate','unsupported','stale','invalid correction']) test(`review clozes: ${scenario}`,async()=>{
  const f=await fixture(); f.settings.reviewModels={codex:'small'};
  const draft=response(); Object.assign(draft.cards[0],{kind:'cloze',front:'',back:'',text:'Tovan alarm turns {{c1::amber}} below {{c2::12}} units.'});
  f.backend.complete=async req=>{
    f.calls.push(req);
    if(req.label==='extract')return plan();
    if(req.label==='flashcards')return draft;
    if(req.label==='correction')return {repairs:[{index:0,card:{...draft.cards[0],text:'{{c1::absent}}'}}]};
    if(scenario==='stale')f.settings.reviewModels.codex='other';
    const reviews=[0,1].map(id=>({id,status:'PASS',reason:''}));
    if(scenario==='duplicate')reviews[1].id=0;
    if(['unsupported','invalid correction'].includes(scenario))Object.assign(reviews[0],{status:'FAIL',reason:'unclear'});
    if(scenario==='unsupported')Object.assign(reviews[1],{status:'UNSUPPORTED',reason:'missing'});
    return {reviews};
  };
  f.g.enqueue(f.h);await drain(f.g);
  assert.equal(f.calls.length,scenario==='invalid correction'?4:3);
  assert.equal(f.calls[2].effort,'low');
  assert.deepEqual(JSON.parse(f.calls[2].user).reviews.map(r=>r.visibleCue),['Tovan alarm turns [...] below 12 units.','Tovan alarm turns amber below [...] units.']);
  if(scenario!=='pass')assert.equal(f.h.cards.length,0);
  else {assert.equal(f.h.cards[0].text,draft.cards[0].text);assert.equal(!!f.h.cards[0].humanReview.warning,scenario!=='pass');}
});

for (const provider of ['codex','deepseek','opencode']) test(`${provider}: only the active pair controls new generation`,async()=>{
  const f=await fixture();
  f.llm[provider]=f.backend;
  Object.assign(f.settings,{provider,[`${provider}Model`]:'strong',reviewModels:{codex:'unused',deepseek:'unused',[provider]:'  small  '}});
  f.backend.complete=async req=>{
    f.calls.push(req);
    if(req.label==='extract')return plan();
    if(req.label==='flashcards')return response();
    return {reviews:[{id:0,status:'PASS',reason:''}]};
  };
  try {
    f.g.enqueue(f.h);await drain(f.g);
    assert.deepEqual(f.calls.map(c=>c.model),['small','strong','small']);
    assert.equal(f.h.cards.length,1);
  } finally {f.store.close();}
});

test('Cheap off keeps the writer-only path despite old overrides and other providers',async()=>{
  const f=await fixture();
  Object.assign(f.settings,{reviewModels:{codex:' ',opencode:'unused'},extractModels:{codex:'old'},modelMode:'split',cheapModels:{codex:'retired'}});
  try {
    f.g.enqueue(f.h);await drain(f.g);
    assert.deepEqual(f.calls.map(c=>[c.label,c.model]),[['flashcards','synthetic']]);
    assert.equal(f.h.cards.length,1);
  } finally {f.store.close();}
});

test('fabricated extraction still stops the chain',async()=>{
  const f=await fixture();f.settings.reviewModels={codex:'small'};
  f.backend.complete=async req=>{f.calls.push(req);const p=plan();p.targets[0].evidenceQuotes=['absent'];return p;};
  f.g.enqueue(f.h);await drain(f.g);assert.deepEqual(f.calls.map(c=>c.label),['extract']);assert.equal(f.h.cards.length,0);assert.equal(f.h.status,'error');
});

for(const status of ['PASS','UNSUPPORTED','incomplete'])test(`empty extraction: direct writing still requires review (${status})`,async()=>{
  const f=await fixture();f.settings.reviewModels={codex:'small'};
  f.h.heading='Tovan (likely prototype)';f.h.before='Before';f.h.after='After';
  f.backend.complete=async req=>{
    f.calls.push(req);
    if(req.label==='extract')return {targets:[],omitted:[{target:'threshold',reason:'No instruction.'}]};
    if(req.label==='flashcards')return response();
    return {reviews:status==='incomplete'?[]:[{id:0,status,reason:status==='PASS'?'':'Not supported.'}]};
  };
  f.g.enqueue(f.h);await drain(f.g);
  assert.deepEqual(f.calls.map(c=>[c.label,c.model]),[['extract','small'],['flashcards','synthetic'],['review','small']]);
  for(const req of f.calls){const data=JSON.parse(req.user);assert.equal(data.context.heading,f.h.heading);assert.equal(data.context.before,'Before');assert.equal(data.highlight,source);}
  assert.doesNotMatch(f.calls[1].system,/Write only supplied targets/);
  assert.equal(f.h.cards.length,status==='PASS'?1:0);
  assert.equal(f.h.status,status==='incomplete'?'error':'ready');
  if(status==='PASS')assert.deepEqual(f.h.generation.omitted,[]);
});

test('review interruption requires explicit retry and never releases unchecked drafts',async()=>{
  const f=await fixture(); f.settings.reviewModels={codex:'small'};
  let ok=false;
  f.backend.complete=async req=>{
    f.calls.push(req);
    if(req.label==='extract')return plan();
    if(req.label==='flashcards')return response();
    return {reviews:ok?[{id:0,status:'PASS',reason:''}]:[]};
  };
  f.g.enqueue(f.h);await drain(f.g);assert.equal(f.h.status,'error');assert.equal(f.h.cards.length,0);
  f.settings.extractModels={codex:'ignored'}; // Retired overrides must not invalidate saved work.
  ok=true;f.g.enqueue(f.h);await drain(f.g);assert.equal(f.calls.length,3);assert.equal(f.h.cards.length,0);
  f.g.retry(f.h);await drain(f.g);assert.equal(f.h.cards.length,1);assert.equal(f.calls.length,4);
});
