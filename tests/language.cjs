const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {stripTypeScriptTypes} = require("node:module");

async function backendTest(){
  const inputs = [], routes = new Map();
  const ids = ["photography","cooking","contentCreation"];
  const config={replyVoices:{},skills:Object.fromEntries(ids.map(skill=>[skill,{tutor:skill,stt:skill==="cooking"?"test":undefined}])),video:{voices:{english:{tutor:"test",learner:"test",ttsLanguageCode:"en-IN"}}}};
  const fakeApp = {get(path,...args){routes.set("GET "+path,args.at(-1));},post(path,...args){routes.set(path,args.at(-1));}};
  const context = vm.createContext({process:{env:{}},Buffer, config, registerQuota:()=>{},historyRoutes:()=>{},QuotaError:Error,rubrics:new Map([["cooking-1",["topic"]]]),scoreSubmission:async()=>({topic:8}), MAX_AUDIO_BYTES:1e6, chatSessions:new Map(), submissions:[], courses:ids.map(id=>({id,lessons:[{id:id+"-1",title:id+" lesson"}]})), chat:async(model,messages)=>{inputs.push({model,messages:structuredClone(messages)});return {text:"reply "+model,usage:{}};},stt:async()=>"voice cooking question",tts:async()=>"audio",getSpend:()=>({}),globalThis:null});
  let source=fs.readFileSync("src/server/routes/tutor.ts","utf8").replace(/^import .*;\s*$/gm,"");
  source=stripTypeScriptTypes(source,{mode:"strip"}).replace(/export /g,"");
  await vm.runInContext(source+"\ntutorRoutes(fakeApp)",Object.assign(context,{fakeApp}));
  const makeReply=()=>({status:200,code(n){this.status=n;return this;},send(value){return value;}});
  const ask=async(skill,message)=>routes.get("/api/tutor")({body:{skill,message,lessonId:skill+"-1",sessionId:"same-tab-session"},log:{error:console.error}},makeReply());
  await ask("photography","photography original question");
  await ask("cooking","cooking original question");
  await ask("cooking","cooking followup");
  await ask("photography","photography followup");
  await routes.get("/api/tutor/voice")({body:{skill:"cooking",audioBase64:"YQ==",sessionId:"same-tab-session",lessonId:"cooking-1"},log:{error:console.error}},makeReply());
  await ask("contentCreation","content original question");
  assert.equal(inputs.length,6);
  assert.equal(inputs[1].model,"cooking");
  assert.equal(inputs[1].messages.length,2);
  assert.equal(inputs[2].messages.length,4);
  assert.equal(inputs[2].messages[1].content,"cooking original question");
  assert.equal(inputs[3].messages[1].content,"photography original question");
  assert(!JSON.stringify(inputs[4].messages).includes("photography original question"));
  assert(JSON.stringify(inputs[4].messages).includes("cooking original question"));
  assert.equal(inputs[5].messages.length,2);
  console.log("PASS backend: same tab session keeps photography, cooking text/voice and content creation histories isolated; follow-ups retained in same skill");
  const hindi=JSON.parse(fs.readFileSync('config/hindi.json'));
  const voices=JSON.parse(fs.readFileSync('config/models.json')).video.voices.hinglish;
  const calls=[];
  Object.assign(context,{hindi,tts:async(...args)=>{calls.push(args);return 'audio';}});
  config.video.voices.hinglish=voices;
  assert.equal(Object.keys(hindi).length,24);
  const clip=(lessonId,line)=>routes.get('/api/lesson-audio')({body:{lessonId,line},log:console},makeReply());
  for(const prefix of ['cc','ph','ck']) for(let i=1;i<=8;i++){
    const id=prefix+'-'+i;
    assert.equal(hindi[id].lines.length,3);
    for(let line=0;line<3;line++){
      await Promise.all([clip(id,line),clip(id,line)]);
      assert.deepEqual(calls.at(-1),[hindi[id].lines[line],line===1?voices.learner:voices.tutor,'hi-IN']);
    }
  }
  for(const [id,n] of [['ck-1',3],['__proto__',0],['ph-1',-1],['cc-2','1']])assert.equal((await clip(id,n)).error,'unknown_lesson_line');
  assert.equal(calls.length,72);
  const body={skill:'cooking',host:'rohan',language:'hi',message:'दाल कैसे बनाऊँ?',aloud:true,audioBase64:"YQ==",sessionId:"test-hindi",lessonId:'cooking-1',text:'खिचड़ी'};
  context.chat=async(model,messages)=>{assert.match(messages[0].content,/Devanagari/);return {text:'खिचड़ी बनाते हैं।'}};
  for(const path of ['/api/tutor','/api/tutor/voice','/api/submissions']){
    const result=await routes.get(path)({body,log:console},makeReply());
    assert.equal(result.reply||result.feedback,'खिचड़ी बनाते हैं।');
    if(result.reply)assert.equal(result.audio,'audio');
  }
  assert.equal(calls.at(-1)[1],voices.learner);
  body.message='मुझे एलर्जी है';
  assert.match((await routes.get('/api/tutor')({body},makeReply())).reply,/प्रशिक्षक/);
  console.log('PASS Hindi voice, chat, submissions, safety, 24 lessons, 72 cached clips and invalid inputs');
}

async function frontendTest(){
  class Elem{
    constructor(){this.options=[{value:"en"},{value:"hi"}];this.children=[];this.dataset={};this.style={};this.attrs={};this.value="";this.disabled=false;this.hidden=false;this.classList={add:()=>{},remove:()=>{}};this.files=[];}
    append(...c){this.children.push(...c);}
    prepend(...c){this.children.unshift(...c);}
    appendChild(c){this.append(c);return c;}
    replaceChildren(...c){this.children=c;}
    get firstChild(){return this.children[0];}
    setAttribute(k,v){this.attrs[k]=v;}
    getAttribute(k){return this.attrs[k];}
    removeAttribute(k){delete this.attrs[k];}
    scrollIntoView(){} focus(){} pause(){} remove(){} 
    querySelector(){return null;}
  }
  const elements=new Map(), get=id=>{if(!elements.has(id))elements.set(id,new Elem());return elements.get(id);};
  const skills=["photography","cooking","contentCreation"].map(id=>Object.assign(new Elem(),{dataset:{skill:id}}));
  const requests=[];let seq=0;
  const context=vm.createContext({document:{getElementById:get,createElement:()=>new Elem(),createElementNS:()=>new Elem(),body:new Elem(),querySelectorAll:selector=>selector.includes(".skill")?skills:[],querySelector:()=>null},crypto:{randomUUID:()=> "session-"+(++seq)},localStorage:{getItem:()=>null,setItem:()=>{}},navigator:{userAgent:"test"},window:{},MediaRecorder:function(){},matchMedia:()=>({matches:false}),addEventListener:()=>{},clearInterval:()=>{},clearTimeout:()=>{},setInterval:()=>{},fetch:async(url,opts)=>{if(opts){const body=JSON.parse(opts.body);requests.push({url,body});return {ok:true,json:async()=> url==="/api/submissions"?{feedback:"feedback"}:{reply:"reply "+body.skill}};}if(url==="/api/spend")return {ok:true,json:async()=>({spentInr:0})};const id=url.split("/").at(-1);return {ok:true,json:async()=>({id,title:id,lessons:[{id:id+"-1",title:"lesson",videoUrl:"test"}]})};}});
  const source=fs.readFileSync("public/app.js","utf8").replace(/start\(\); refreshSpend\(\);[\s\S]*$/,"");
  vm.runInContext(source,context);
  // Disable actual audio and mock only rendering details not relevant to routing.
  get("aloud").checked=false;
  await vm.runInContext('selectCourse("photography")',context);
  get("msg").value="Photography question";
  await get("send").onclick();
  await vm.runInContext('selectCourse("cooking")',context);
  assert.equal(get("chat").children.length,1,"old photography messages must be removed");
  assert(get("chat").children[0].children[1].textContent.includes("Hands busy"));
  get("msg").value="Cooking question";
  await get("send").onclick();
  get("msg").value="Cooking followup";
  await get("send").onclick();
  assert.equal(requests[0].body.skill,"photography");
  assert.equal(requests[1].body.skill,"cooking");
  assert.notEqual(requests[0].body.sessionId,requests[1].body.sessionId);
  assert.equal(requests[1].body.sessionId,requests[2].body.sessionId);
  get("msg").value="Cooking submission"; await get("submit").onclick();
  await vm.runInContext('selectCourse("photography")',context);
  get("msg").value="Photo submission"; await get("submit").onclick();
  assert.equal(requests[3].body.sessionId,requests[4].body.sessionId,"submission owner stays stable");
  assert.equal(requests[4].body.skill,"photography");
  console.log("PASS frontend: new skill opens a fresh conversation, correct skill and unique chat id sent; same-skill follow-ups and submission identity preserved");
  const values={};
  context.localStorage={setItem:(k,v)=>values[k]=v,getItem:k=>values[k]};
  context.location={reload:()=>{}};
  get('language').value='hi';
  get('language').onchange();
  assert.equal(values['skilltutor.language'],'"hi"');
  context.document.documentElement={};
  const second=vm.createContext({...context});
  vm.runInContext(source,second);
  assert.equal(get('language').value,'hi');
  await vm.runInContext('selectCourse("cooking")',second);
  assert.equal(get('courseTitle').textContent,'खाना बनाना');
  second.catalog=JSON.parse(fs.readFileSync('config/hindi.json'));
  await vm.runInContext('course.lessons[0].hindi=catalog["ck-1"];play()',second);
  assert.equal(get('boardTitle').textContent,second.catalog['ck-1'].lines[0]);
  assert.match(get('boardKicker').textContent,/आवाज़ उपलब्ध नहीं/);
  console.log('PASS language preference and caption fallback');
}
(async()=>{await backendTest();await frontendTest()})().catch(e=>{console.error(e);process.exitCode=1});
