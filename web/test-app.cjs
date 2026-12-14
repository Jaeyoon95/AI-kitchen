const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {test}=require("node:test");
const vm=require("node:vm");
const Store=require("./dist/storage");
const POS=require("./dist/pos");
const Kitchen=require("./dist/engine");

test("배달 채팅은 입력된 조건만 바꾸고 도착 희망시각과 매장 혼잡은 무시한다",()=>{
  const ctx=vm.createContext({KitchenUI:{}});
  vm.runInContext(readFileSync(join(__dirname,"dist/ui/route-chat.js"),"utf8"),ctx);
  const parse=ctx.KitchenUI.extractRoute;
  const base={km:2.5,stops:0,rain:0,traffic:1,when:"2026-12-04T18:00"};
  const result=parse("수저 3개, 매장 혼잡, 800m, 비가 와요. 두 곳 경유, 도착 희망은 오후 7시",base);
  assert.deepEqual({...result.inputs},{...base,km:.8,rain:1,snow:0,stops:2});
  const snowy=parse("눈이 내려요. 비는 안 와요.",base);
  assert.equal(snowy.inputs.snow,1);
  assert.equal(snowy.inputs.rain,0);
  assert.match(snowy.summary,/날씨 눈/);
  assert.equal(parse("내일 오후 9시 반 픽업",base).inputs.when,"2026-12-05T21:30");
  assert.throws(()=>parse("수저 3개",base),/인식한/);
  assert.throws(()=>parse("거리 60킬로",base),/거리/);
});

const storage=()=>{const values=new Map();return {
  getItem:key=>values.get(key)??null,
  setItem:(key,value)=>values.set(key,value)
};};
function launch(localStorage){
  // Execute the same scripts in the same order as index.html (no test-specific imports).
  const root=join(__dirname,"dist");
  const html=readFileSync(join(root,"index.html"),"utf8");
  const nodes=new Map(), hooks={}, intervals=new Map();
  let timer=0;
  const element=sel=>{
    if(!nodes.has(sel))nodes.set(sel,{
      dataset:{},style:{},innerHTML:"",open:false,textContent:"",
      querySelector:element,querySelectorAll:()=>[],
      addEventListener:(kind,fn)=>hooks[sel+kind]=fn,
      focus(){},showModal(){this.open=true;},close(){this.open=false;hooks[sel+"close"]?.();}
    });
    return nodes.get(sel);
  };
  const document={querySelector:element,querySelectorAll:()=>[],
    addEventListener:(kind,fn)=>hooks[kind]=fn};
  const ctx=vm.createContext({document,localStorage,clearTimeout(){},setTimeout(){},
    setInterval(fn){const id=++timer;intervals.set(id,fn);return id;},clearInterval(id){intervals.delete(id);},
    FormData:class {constructor(form){this.values=form.values;} get(k){return this.values[k]??null;} getAll(k){return this.values[k]??[];}}});
  ctx.window=ctx;
  // Peak-time arrivals are random; 0.5 means no order arrives on a tick at demo rates.
  vm.runInContext("Math.random=()=>0.5",ctx);
  for(const [,file] of html.matchAll(/<script defer src="\.\/([^"?]+)(?:\?[^"]*)?"><\/script>/g)){
    vm.runInContext(readFileSync(join(root,file),"utf8"),ctx,{filename:file});
  }
  return {element,intervals,advance:()=>[...intervals.values()].forEach(fn=>fn()),
    selectOperator:value=>hooks.change({target:{id:"operator",value}}),
    change:(id,value)=>hooks.change({target:{id,value}}),
    click:(a,v="")=>hooks.click({target:{closest:()=>({
      dataset:{do:a,v:String(v)},isConnected:true
    })}}), submit:(id,values,dataset={})=>hooks.submit({preventDefault(){},target:{
      id,values,dataset,querySelector:element
    }})};
}
test("index loads all parts and hall/delivery/settings/history navigate",()=>{
  const ui=launch(storage());
  for(const [view,name] of [["board","주문 보드"],["hall","홀 테이블"],["delivery","배달 관리"],["settings","운영 설정"],["history","완료 내역"],["models","시간 예측"],["kitchen","주방 배치"]]){
    ui.click("nav",view);
    assert.ok(ui.element("#view").innerHTML.includes("<h1>"+name+"</h1>"),view);
  }
});
test("주문 보드 카드와 목록에서 같은 메뉴별 조리 상태를 표시한다",()=>{
  const ui=launch(storage());
  for(const mode of ["cards","list"]){
    ui.click("boardStyle",mode);
    const html=ui.element("#view").innerHTML;
    assert.match(html,/class="meal-active"[^]*?떡볶이[^]*?조리 중/);
    assert.match(html,/class="meal-done"[^]*?어묵탕[^]*?조리 완료/);
    assert.match(html,/class="meal-waiting"[^]*?전자레인지 사이드[^]*?조리 예정/);
  }
});
test("주문 상세에서 배달 예측을 열고 조건을 바꿔 별도로 계산하며, 조리시간은 기본값에서 학습한다",()=>{
  const ui=launch(storage()), html=()=>ui.element("#view").innerHTML;
  ui.click("detail",104);
  assert.doesNotMatch(ui.element("#modal").innerHTML,/조리 예측/);
  // The cooking model's correction is shown on the order itself.
  assert.match(ui.element("#modal").innerHTML,/머신러닝 조리완료: 화구 배치 계산 \d+분/);
  ui.click("modelOrder");
  assert.match(html(),/주문 #104에 사용한 입력/);
  assert.match(html(),/픽업 후 주행시간/);
  assert.match(html(),/가상 데이터 검증/);
  assert.match(html(),/조리시간은 메뉴별 기본값\(떡볶이 15분, 어묵탕 10분, 사이드 3분\)에서 시작해 직원이 완료를 누른 실제 시간으로 학습/);
  assert.doesNotMatch(html(),/조리 예측|data-v="kitchen"/);
});
test("직원이 완료를 누른 시간으로 조리시간을 학습하고, 시간 예측 화면에 학습 상태와 예측 정확도를 보여준다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const s=state();s.orders=[];s.cap={burner:4,wave:1};
  // Staff took 17 minutes, not 15, on three 떡볶이 they finished themselves.
  for(let i=0;i<3;i++){
    const o=POS.register(s,{items:{tteok:1},channel:"takeout",table:null});
    Kitchen.startAvailable(s,"pickup",()=>true);
    s.now+=17;Kitchen.finish(s,o.id+"-tteok");Kitchen.startAvailable(s,"pickup",()=>true);
    s.now+=2;Kitchen.finish(s,o.id+"-seal");
  }
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s}));
  const app=launch(disk),view=()=>app.element("#view").innerHTML;
  app.click("nav","models");
  assert.match(view(),/떡볶이<\/th><td>15분<\/td><td>3번 <small>\(최근 17, 17, 17분\)<\/small><\/td><td><b>17분<\/b><\/td><td>학습 · 기본보다 \+2분/);
  assert.match(view(),/어묵탕<\/th><td>10분<\/td><td>0번<\/td><td><b>10분<\/b><\/td><td>기본값 · 3번 더 누르면 학습/);
  // All three were predicted before three taps were in: 15 + 2 minutes, but each took 19.
  // The promise margin (3 minutes) still covered it, so every promise was kept.
  assert.match(view(),/주문 3건 · AI가 처음 예측한 준비 완료와 실제 차이 평균 <b>2\.0분<\/b> \(실제가 늦음 2\.0분\) · 약속 지킴 100%/);
  // A new order is now promised with the learned 17 minutes.
  app.click("new","takeout");app.click("cart+","tteok");
  app.submit("newOrder",{channel:"takeout",minutes:"",table:"1",note:""});
  const added=state().orders.at(-1);
  assert.equal(added.quoted,state().now+17+2);
  assert.equal(added.promise,added.quoted+3);
  app.click("nav","models");
  // The cooking model shows what it was given for the latest order and how it did on simulated peaks.
  assert.match(view(),/조리완료 예측 머신러닝[^]*가상 데이터 학습[^]*주문 #\d+ 접수 때 입력 · 화구 배치 계산 \d+분 · 머신러닝 \d+분[^]*화구 배치 계산<\/dt><dd>17분/);
  assert.match(view(),/화구 배치 계산<\/th><td>\d\.\d\d분[^]*앱 적용 \(둘 중 긴 쪽\)[^]*직원 1명이 화구 3개 이상/);
  app.click("learnReset");
  assert.deepEqual(state().learning,{});
  assert.match(view(),/떡볶이<\/th><td>15분<\/td><td>0번/);
});
test("hall order, reload, serve and close; delivery arrival produces a record",()=>{
  const disk=storage(), ui=launch(disk), state=()=>Store.load(()=>disk).state;
  ui.click("nav","hall");ui.click("table",3);ui.click("cart+","soup");
  ui.submit("newOrder",{channel:"hall",table:"3",minutes:"20",note:"테스트"});
  assert.equal(state().orders.at(-1).table,3);
  const after=launch(disk);
  after.click("nav","hall");
  assert.match(after.element("#view").innerHTML,/진행 1건/);
  after.click("detail",102);
  assert.match(after.element("#modal").innerHTML,/테이블에 서빙 완료/);
  after.click("handoff",102);after.click("closeOrder",102);
  assert.equal(POS.phase(state().orders[1]),"done");
  const quote=POS.quote(state(),state().orders[0]);
  after.click("detail",101);after.click("tick");after.click("delivered",101);
  const final=state();
  assert.equal(POS.phase(final.orders[0]),"done");
  assert.deepEqual(POS.quote(final,final.orders[0]),quote);
  assert.equal(POS.labels(final).trim().split("\n").length,2);
});
test("포장 주문을 받으면 보드·AI 화면에 포장으로 보이고, 손님에게 전달하면 완료된다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const view=()=>ui.element("#view").innerHTML;
  ui.click("new","takeout");
  assert.match(ui.element("#modal").innerHTML,/<option value="takeout" selected>포장/);
  ui.click("cart+","soup");
  ui.submit("newOrder",{channel:"takeout",table:"1",minutes:"15",note:""});
  const order=state().orders.at(-1);
  assert.equal(order.channel,"takeout");assert.equal(order.table,null);assert.equal(order.route,null);
  assert.match(view(),new RegExp("#"+order.id+"[^]*?badge takeout\">포장<"));
  assert.match(view(),/>포장<\/span><b[^>]*>1</);
  const s=state();
  for(const t of s.orders.at(-1).tasks){t.started=s.now;t.finished=s.now;}
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s}));
  const after=launch(disk);
  after.click("aiMode");
  assert.match(after.element("#view").innerHTML,new RegExp("포장 손님에게 전달[^]*?#"+order.id));
  after.click("handoff",order.id);
  assert.equal(POS.phase(state().orders.find(o=>o.id===order.id)),"done");
  after.click("aiMode");after.click("nav","history");
  assert.match(after.element("#view").innerHTML,new RegExp("#"+order.id+"[^]*?손님 수령"));
});
test("홀 테이블을 누르면 결제 창이 뜨고, 결제 완료하면 그 테이블이 빈 자리가 된다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const order=state().orders.find(o=>o.channel==="hall"&&POS.phase(o)==="ready"),table=order.table;
  const modal=()=>ui.element("#modal").innerHTML,view=()=>ui.element("#view").innerHTML;
  ui.click("nav","hall");
  ui.click("table",table);
  assert.match(modal(),new RegExp("테이블 "+table+" · 결제[^]*결제 금액[^]*서빙 전 주문 1건"));
  assert.doesNotMatch(modal(),/data-do="payTable"/);
  ui.click("handoff",order.id);
  ui.click("nav","hall");
  assert.match(view(),new RegExp("테이블 "+table+" 식사 중"));
  ui.click("table",table);
  assert.match(modal(),/data-do="payTable"[^>]*>[^]*?결제 완료 · [\d,]+원/);
  ui.click("payTable",table);
  assert.equal(POS.phase(state().orders.find(o=>o.id===order.id)),"done");
  assert.match(view(),new RegExp("테이블 "+table+" 빈 자리"));
  ui.click("table",table);
  assert.doesNotMatch(modal(),/data-do="payTable"|결제 금액/);
});
test("AI 모드에서도 홀 테이블 탭으로 바로 가서 결제하고, 결제할 테이블이 없으면 AI 화면으로 돌아온다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const s=state(),hall=s.orders.filter(o=>o.channel==="hall"&&POS.phase(o)!=="done");
  // Serve every open hall order so each of those tables is eating and can pay.
  for(const o of hall){for(const t of o.tasks){if(t.started===null)t.started=s.now;if(t.finished===null)t.finished=s.now;}if(o.handoff===null)o.handoff=s.now;}
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s}));
  const app=launch(disk),view=()=>app.element("#view").innerHTML;
  app.click("aiMode");
  const tables=[...new Set(hall.map(o=>o.table))];
  assert.ok(tables.length>=2);
  assert.match(view(),new RegExp('data-v="hall"[^>]*>홀 테이블 · 결제 <b class="ai-tab-count">'+tables.length+'</b>'));
  app.click("nav","hall");
  assert.match(view(),/class="ai-tabs"[^]*aria-current="page">홀 테이블 · 결제/);
  assert.match(view(),new RegExp("테이블 "+tables[0]+" 식사 중"));
  // Another table still waits, so the hall screen stays.
  app.click("table",tables[0]);app.click("payTable",tables[0]);
  assert.match(view(),new RegExp("테이블 "+tables[0]+" 빈 자리"));
  for(const t of tables.slice(1)){app.click("table",t);app.click("payTable",t);}
  // The last one paid: straight back to 지금 할 일, with AI mode still on.
  assert.match(view(),/class="ai-work"/);
  assert.doesNotMatch(view(),/ai-tab-count/);
  assert.equal(JSON.parse(disk.getItem("ai-kitchen-pos-v2")).aiMode,true);
});
test("AI 도우미는 직원 일만 줄에 말하고, 늦어질 주문·주문 몰림은 사장님 확인에 모아 버튼 한 번으로 처리한다",()=>{
  const disk=storage(),state=()=>Store.load(()=>disk).state;
  launch(disk);
  const s=state();s.orders=[];s.requests=[];s.cap={burner:1,wave:1};
  const first=POS.register(s,{items:{tteok:1},channel:"takeout",table:null,minutes:40});
  Kitchen.startAvailable(s,"pickup",()=>true);
  const tight=POS.register(s,{items:{tteok:1},channel:"takeout",table:null,minutes:20});
  POS.register(s,{items:{tteok:2},channel:"delivery",table:null,route:{km:2,traffic:1,rain:0,stops:0}});
  s.now+=19;
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s,aiMode:false}));
  const app=launch(disk),pet=()=>app.element("#pet");
  assert.equal(pet().hidden,true);
  app.click("aiMode");
  assert.equal(pet().hidden,false);
  // A 완료 that was probably forgotten is asked on its own burner card, not in the strip
  // (it is still spoken): 조리 완료 now, or 아까 끝났어요 for a tap that came late.
  assert.doesNotMatch(pet().innerHTML,/예상보다 \d+분 지났어요/);
  const cook=()=>app.element("#view").innerHTML.split('data-list="cook"')[1].split("</section>")[0];
  assert.match(cook(),new RegExp('ai-task late[^]*?조리 4분 지남[^]*?data-do="finish" data-v="'+first.id+'-tteok"[^]*?data-do="petLateTap" data-v="'+first.id+'-tteok"[^>]*>아까 끝났어요'));
  // The owner's decisions stay off the kitchen strip: only a 사장님 확인 count shows, and the
  // panel opens when someone taps it, never by itself.
  const strip=()=>pet().innerHTML.split('class="pet-tray"')[0],tray=()=>pet().innerHTML.split('class="pet-tray"')[1]??"";
  assert.match(strip(),/^<div class="pet-strip calm">[^]*pet-say">계획대로/);
  assert.doesNotMatch(strip(),/늦어질 것 같아요|주문이 몰리고|petPriority|petPause/);
  assert.match(strip(),/class="pet-owner worry" data-do="petOwner"[^>]*aria-expanded="false"[^>]*>사장님 확인 <b>2<\/b>/);
  assert.equal(tray(),"");
  app.click("petOwner");
  assert.match(tray(),/사장님이 정할 일 2건/);
  assert.match(tray(),new RegExp("#"+tight.id+" 주문\\(떡볶이 ×1\\)이 약속 [0-9:]+보다 \\d+분 늦어질 것 같아요[^]*data-do=\"petPriority\" data-v=\""+tight.id+"\"[^]*주문이 몰리고 있어요"));
  app.click("petPriority",tight.id);
  assert.equal(state().orders.find(o=>o.id===tight.id).priority,true);
  assert.match(pet().innerHTML,/pet-line from-staff">먼저 해 주세요[^]*맨 앞으로 옮겼어요/);
  app.click("petExtend",tight.id);
  const moved=state().orders.find(o=>o.id===tight.id);
  assert.ok(moved.promise>moved.firstPromise);
  // Staff then say on the card that the 떡볶이 was done a while ago: not learned.
  app.click("petLateTap",first.id+"-tteok");
  assert.notEqual(state().orders.find(o=>o.id===first.id).tasks[0].finished,null);
  assert.equal(state().learning.tteok,undefined);
  assert.match(pet().innerHTML,/pet-line from-staff">아까 끝났어요[^]*학습에는 넣지 않을게요/);
  assert.doesNotMatch(cook(),/petLateTap/);
  // Then: too many orders for one burner. Pausing delivery is one tap in the open panel.
  assert.match(tray(),/주문이 몰리고 있어요. 지금 배달 주문을 받으면 준비까지 \d+분/);
  // The owner chooses how long to stop delivery orders (10 minutes unless they pick another).
  assert.match(tray(),/<select id="pet-pause-min"[^>]*>[^]*<option value="10" selected>10분<\/option>[^]*<option value="30">30분/);
  app.change("pet-pause-min","20");
  app.click("petPause");
  assert.equal(state().pause.until,state().now+20);
  assert.match(pet().innerHTML,/pet-line from-staff">배달 20분 멈춰 주세요/);
  assert.match(tray(),/배달 주문을 잠시 멈춰 뒀어요 · 20분 남음[^]*data-do="petResume"/);
  app.click("petOwner");
  assert.equal(tray(),"");
  assert.match(app.element("#view").innerHTML,/배달 주문 멈춤 · 20분 남음/);
  app.click("petVoice");
  assert.equal(JSON.parse(disk.getItem("ai-kitchen-pos-v2")).voice,true);
  app.click("petOpen");
  assert.doesNotMatch(pet().innerHTML,/pet-bubble/);
  assert.match(pet().innerHTML,/pet-strip folded[^]*접어 뒀어요/);
  app.click("petResume");
  // An owner message does not open a folded strip by itself.
  assert.match(pet().innerHTML,/pet-strip folded/);
  app.click("petOpen");
  // 괜찮아요 / 아직이에요: the pet says it holds that message back for 3 minutes.
  app.click("petSnooze","overload");
  assert.match(pet().innerHTML,/pet-line from-staff">아직이에요[^]*3분 뒤에 다시 확인할게요/);
  assert.equal(state().pause,undefined);
  app.click("aiMode");
  assert.equal(pet().hidden,true);
});
test("시간 예측 화면에 주문별 예측 오차 학습 곡선을 그린다",()=>{
  const disk=storage(),state=()=>Store.load(()=>disk).state;
  launch(disk);
  const s=state();
  s.accuracy=[6,5,4,4,3,2,1,0,-1,-2,-1,-2].map((err,i)=>({id:200+i,ready:1100+i,wait:20,err,kept:err<=3}));
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s}));
  const app=launch(disk);app.click("nav","models");
  const view=app.element("#view").innerHTML;
  assert.match(view,/학습 곡선 · 예측과 실제 준비 완료 차이/);
  assert.match(view,/처음 6건 평균 오차 <b>4\.0분<\/b> → 최근 6건 <b>1\.2분<\/b> · 약속 지킴 33% → <b>100%<\/b>/);
  assert.equal((view.match(/<circle class="dot/g)??[]).length,12);
  assert.match(view,/<title>#200 · 예측보다 6분 늦게 준비 · 약속 넘김<\/title>/);
});
test("storage retains policy, migrates legacy data and tolerates unavailable storage",()=>{
  const disk=storage(), legacy=Kitchen.demo();
  disk.setItem("ai-kitchen-shift-lab-v1",JSON.stringify({state:legacy,policy:"fifo"}));
  const loaded=Store.load(()=>disk);
  assert.equal(loaded.policy,"fifo");
  assert.equal(loaded.state.orders[0].channel,"delivery");
  assert.equal(loaded.state.orders[0].tasks[0].started,legacy.orders[0].tasks[0].started);
  assert.ok(Store.save(()=>disk,loaded.state,"pickup"));
  assert.equal(Store.load(()=>disk).policy,"pickup");
  const blocked=()=>{throw Error("blocked");};
  assert.equal(Store.load(blocked).state.orders.length,5);
  assert.equal(Store.save(blocked,legacy,"fifo"),false);
});
test("피크타임을 켜면 주문과 매장 시간이 움직이고 중지하면 타이머가 해제된다",()=>{
  const disk=storage(), ui=launch(disk), state=()=>Store.load(()=>disk).state;
  ui.click("rush");
  assert.equal(ui.intervals.size,1);
  // One order per burner arrives first (the demo store has one burner).
  assert.match(ui.element("#view").innerHTML,/들어온 주문 <b>1건/);
  // AI mode is off, so new orders wait as requests until staff accept them.
  assert.equal(state().orders.length,5);
  assert.equal(state().requests.length,1);
  ui.advance();
  assert.equal(state().now,1081);
  ui.click("rush");
  assert.equal(ui.intervals.size,0);
  ui.advance();
  assert.equal(state().now,1081);
  const resumed=launch(disk);
  assert.match(resumed.element("#rush-toggle").textContent,/피크타임 시작/);
  assert.match(resumed.element("#view").innerHTML,/들어온 주문 <b>1건/);
  resumed.click("rush");
  assert.equal(state().orders.length+state().requests.length,6);
  assert.equal(resumed.intervals.size,1);
});
test("AI 모드를 끄면 차례가 된 작업에 직원이 직접 시작과 완료를 누르고, 그 시간을 학습한다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const task=id=>Kitchen.all(state()).find(t=>t.id===id);
  const panel=()=>ui.element("#view").innerHTML.split('class="work-panel"')[1]??"";
  const now=()=>panel().split("다음 할 일")[0],next=()=>panel().split("다음 할 일")[1].split("인계 대기")[0];
  ui.click("nav","settings");
  // No auto-start switch any more: AI mode on means automatic, off means by hand.
  assert.doesNotMatch(ui.element("#view").innerHTML,/data-do="assist"|작업 자동 시작 켜짐|직접 처리 모드/);
  assert.match(ui.element("#view").innerHTML,/AI 모드를 끄면 아무것도 저절로 시작되지 않아요/);
  ui.submit("config",{burner:"2",wave:"1",cook:"1",pack:"1"});
  // A burner is free, but nothing starts until staff tap 조리 시작.
  assert.equal(task("104-tteok").started,null);
  ui.click("nav","board");
  assert.match(now(),/data-do="start" data-v="104-tteok"[^>]*>조리 시작</);
  ui.click("tick");
  assert.equal(task("104-tteok").started,null);
  ui.click("start","104-tteok");
  const began=state().now;
  assert.equal(task("104-tteok").started,began);
  assert.match(now(),/data-do="complete" data-v="104-tteok"[^>]*>완료</);
  for(let i=0;i<3;i++)ui.click("tick");
  ui.click("complete","104-tteok");
  assert.equal(task("104-tteok").finished,began+15);
  assert.deepEqual(state().learning.tteok,[15]);
  // Work that was already done can still be completed early from 다음 할 일.
  const later=next().match(/data-do="complete" data-v="([^"]+)"/)[1];
  assert.equal(task(later).started,null);
  ui.click("complete",later);
  assert.equal(task(later).finished,state().now);
});
test("주방 배치의 화구·전자레인지 카드에서 담당자와 상관없이 바로 시작하고 완료한다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const task=id=>Kitchen.all(state()).find(t=>t.id===id);
  const view=()=>ui.element("#view").innerHTML;
  ui.selectOperator("pack1");
  ui.click("nav","settings");
  ui.submit("config",{burner:"2",wave:"1",cook:"1",pack:"1"});
  ui.click("nav","kitchen");
  assert.match(view(),/화구 1<\/p>[^]*?data-do="eqFinish" data-v="103-tteok"[^>]*>[^]*?조리 완료/);
  assert.match(view(),/화구 2<\/p>[^]*?지금 올리기[^]*?data-do="eqStart" data-v="104-tteok\|2"[^>]*>#104 [^<]*조리 시작/);
  ui.click("eqStart","104-tteok|2");
  assert.equal(task("104-tteok").started,state().now);
  assert.equal(task("104-tteok").station,2);
  // The packer is chosen on this POS, but the burner is finished from the stove screen anyway.
  ui.click("eqFinish","103-tteok");
  assert.equal(task("103-tteok").finished,state().now);
  assert.match(view(),/화구 2<\/p>[^]*?#104/);
});
test("빈 화구는 AI 모드에서만 우선순위대로 저절로 채운다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const config={burner:"2",wave:"1",cook:"1",pack:"1"};
  const active=()=>Kitchen.all(state()).filter(t=>t.res==="burner"&&t.started!==null&&t.finished===null);
  ui.click("nav","settings");
  // Packing has no station count: settings only ask for burners and microwaves.
  assert.doesNotMatch(ui.element("#view").innerHTML,/name="bench"|포장대/);
  ui.submit("config",config);
  assert.deepEqual(active().map(t=>t.id),["103-tteok"]);
  assert.match(ui.element("#view").innerHTML,/사용 중인 화구 1 \/ 2개 · 화구 담당 1명/);
  ui.click("aiMode");
  assert.deepEqual(active().map(t=>t.id),["103-tteok","104-tteok"]);
  assert.equal(active()[1].started,state().now);
  assert.equal(ui.intervals.size,0);
  ui.click("nav","settings");
  ui.submit("config",{...config,burner:"3",cook:"3"});
  assert.equal(active().length,3);
  // A freed burner takes the next portion right away: 떡볶이 2개 means two burners, one each.
  ui.click("finish","104-tteok");
  assert.deepEqual(active().map(t=>t.id).sort(),["103-tteok","104-tteok-2","105-soup"]);
});
test("AI 모드는 현재 작업만 보여주고 완료를 확인한 뒤 다음 일을 시작한다",()=>{
  const disk=storage(),ui=launch(disk),saved=()=>Store.load(()=>disk);
  ui.click("nav","settings");
  ui.submit("config",{burner:"2",wave:"1",cook:"1",pack:"1"});
  ui.selectOperator("pack1");
  ui.click("aiMode");
  const screen=()=>ui.element("#view").innerHTML;
  assert.match(screen(),/AI 자동 배정 중[^]*화구 2 \/ 2/);
  assert.match(screen(),/조리 · 화구[^]*>화구 1<[^]*>화구 2<[^]*준비 · 포장 · 인계/);
  assert.match(screen(),/조리 중 · \d+분 남음|조리 끝 확인|분 지남/);
  assert.match(screen(),/data-do="finish"[^>]*>[^]*?조리 완료</);
  assert.doesNotMatch(screen(),/다음 할 일|data-do="start"|팀 주문 현황/);
  const task=id=>Kitchen.all(saved().state).find(t=>t.id===id);
  assert.equal(task("104-tteok-2").started,null);
  ui.click("finish","103-tteok");
  assert.notEqual(task("104-tteok-2").started,null);
  assert.equal(task("105-soup").started,null);
  assert.match(screen(),/떡볶이 2\/2/);
  const ticketRow=()=>screen().split("data-patch-tickets>")[1]??"";
  assert.match(screen(),/주문표 · 진행 중 \d+건[^]*class="ai-ticket-row"/);
  assert.match(ticketRow(),/<b>#103<\/b>[^]*?class="done"><span>[^<]+<\/span><em>완료<\/em>/);
  assert.match(ticketRow(),/<b>#104<\/b>[^]*?class="doing"><span>떡볶이 2\/2<\/span><em>화구 \d 조리 중<\/em>/);
  // An order with something cooking right now is marked green (cooking); one still waiting is not.
  assert.match(ticketRow(),/<li class="ai-ticket cooking"><p class="ai-ticket-head"><b>#104<\/b>/);
  assert.match(ticketRow(),/<li class="ai-ticket"><p class="ai-ticket-head"><b>#105<\/b>/);
  assert.match(ticketRow(),/<b>#105<\/b>[^]*?class="todo"><span>어묵탕 ×1<\/span><em>대기<\/em>/);
  assert.match(ticketRow(),/<b>#102<\/b>/);
  ui.click("handoff",102);
  assert.equal(POS.phase(saved().state.orders[1]),"served");
  assert.doesNotMatch(ticketRow(),/<b>#102<\/b>/);
  // 주문표 내리기: the bar folds to its title line, the choice is saved, and it opens again.
  assert.match(screen(),/class="ai-tickets"[^]*data-do="ticketsFold"[^>]*aria-expanded="true"[^>]*>[^]*주문표 내리기/);
  ui.click("ticketsFold");
  assert.match(screen(),/class="ai-tickets folded"[^]*aria-expanded="false"[^>]*>[^]*주문표 올리기/);
  assert.equal(saved().ticketsFolded,true);
  assert.match(launch(disk).element("#view").innerHTML,/class="ai-tickets folded"/);
  ui.click("ticketsFold");
  assert.equal(saved().ticketsFolded,false);
  assert.match(screen(),/class="ai-tickets"[^]*주문표 내리기/);
  ui.click("rush");
  for(let i=0;i<16;i++)ui.advance();
  assert.equal(task("104-tteok").finished,null);
  const after=launch(disk);
  assert.match(after.element("#view").innerHTML,/AI 자동 배정 중/);
  after.click("aiMode");
  assert.match(after.element("#view").innerHTML,/주문 보드/);
});
test("담당자 선택은 저장되고 그 직원의 작업만 개인 작업 영역에 표시된다",()=>{
  const disk=storage(), ui=launch(disk);
  ui.selectOperator("cook1");
  const work=ui.element("#view").innerHTML.split('class="work-panel"')[1];
  assert.match(work,/지금 할 일/);
  assert.match(work,/다음 할 일/);
  assert.doesNotMatch(work,/포장 용기 준비|전자레인지 사이드/);
  assert.equal(Store.load(()=>disk).operator,"cook1");
  ui.click("nav","settings");
  ui.submit("duties",{worker:"cook1",duty:["cook","prep"]});
  assert.deepEqual(Store.load(()=>disk).state.duties.cook1,["cook","prep"]);
});
test("AI 모드를 끄면 들어온 주문은 요청으로 기다리고, 수락해야 주방으로 들어간다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const view=()=>ui.element("#view").innerHTML;
  ui.click("nav","settings");
  ui.submit("config",{burner:"3",wave:"1",cook:"1",pack:"1"});
  ui.click("nav","board");
  ui.click("rush");ui.click("rush");
  const [first,second,...rest]=state().requests;
  assert.equal(first.minutes,null);
  assert.match(view(),new RegExp("주문 요청 <span class=\"bubble\">3<[^]*#"+first.id+"[^]*AI 예측[^]*data-do=\"accept\" data-v=\""+first.id));
  assert.equal(state().orders.some(o=>o.id===first.id),false);
  ui.click("tick");
  const acceptedAt=state().now,predicted=POS.quoteRequest(state(),first.id);
  assert.match(view(),new RegExp("AI 예측[^]*"+(predicted-acceptedAt)+"분</b>[^]*지금 수락하면 약속 "+Kitchen.clock(predicted)));
  ui.click("requestLater",first.id);
  const chosen=state().requests[0].minutes;
  assert.equal(chosen,Math.floor((predicted-acceptedAt)/5)*5+5);
  assert.match(view(),/직접 지정/);
  assert.match(view(),new RegExp(chosen+"분</b>[^]*지금 수락하면 약속 "+Kitchen.clock(acceptedAt+chosen)));
  ui.click("accept",first.id);
  const o=state().orders.find(x=>x.id===first.id);
  assert.equal(o.accepted,acceptedAt);
  assert.equal(o.promise,acceptedAt+chosen);
  assert.equal(o.requested,first.at);
  assert.match(ui.element("#toast").textContent,new RegExp("#"+first.id+"을 수락"));
  ui.click("reject",second.id);
  assert.equal(state().requests.length,rest.length);
  assert.equal(state().orders.some(x=>x.id===second.id),false);
  ui.click("aiMode");
  assert.equal(state().requests.length,0);
  assert.ok(rest.every(r=>state().orders.some(x=>x.id===r.id)));
});
test("AI 모드에서는 피크타임 주문이 요청 없이 자동으로 수락된다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  ui.click("aiMode");ui.click("rush");ui.advance();
  assert.equal(state().requests.length,0);
  assert.equal(state().orders.length,6);
  const added=state().orders.at(-1);
  assert.equal(added.aiPromise,true);
  assert.equal(added.promise,POS.promiseFor(added.accepted,added.quoted));
  assert.ok(added.promise>=added.quoted+3);
});
test("카운터 주문은 준비 목표를 비우면 AI 예측으로, 적으면 그 시간으로 약속을 잡는다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  ui.click("new","takeout");
  assert.match(ui.element("#modal").innerHTML,/name="minutes"[^>]*value=""[^>]*placeholder="비우면 AI 예측"/);
  ui.click("cart+","tteok");
  ui.submit("newOrder",{channel:"takeout",minutes:"",table:"1",note:""});
  const auto=state().orders.at(-1),now=state().now;
  assert.equal(auto.aiPromise,true);
  assert.ok(auto.promise>=now+Kitchen.MENU.tteok.base+2);
  assert.equal(Kitchen.summary(state(),auto,Kitchen.plan(state())).late,0);
  ui.click("new","takeout");ui.click("cart+","soup");
  ui.submit("newOrder",{channel:"takeout",minutes:"30",table:"1",note:""});
  const typed=state().orders.at(-1);
  assert.equal(typed.aiPromise,false);
  assert.equal(typed.promise,now+30);
});
test("AI 모드의 화구 카드는 화구 번호 순서에 고정되고, 시간이 끝난 화구는 색으로 알린다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const s=state();s.cap.burner=2;
  const a=POS.register(s,{items:{soup:1},channel:"takeout",table:null,route:null,minutes:20});
  const b=POS.register(s,{items:{tteok:1},channel:"takeout",table:null,route:null,minutes:20});
  for(const t of s.orders.flatMap(o=>o.tasks))if(t.started!==null&&t.finished===null)t.finished=s.now;
  // 화구 1: a long dish that started now; 화구 2: a short dish whose time is already up.
  Object.assign(b.tasks[0],{started:s.now,station:1,worker:"cook1"});
  Object.assign(a.tasks[0],{started:s.now-12,station:2,worker:"cook1"});
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s,aiMode:true}));
  const html=launch(disk).element("#view").innerHTML.split('data-list="cook"')[1].split("</section>")[0];
  // A card never moves under a finger: 화구 1 stays first even though 화구 2 is done.
  assert.ok(html.indexOf("#"+b.id)<html.indexOf("#"+a.id),"화구 1이 먼저");
  assert.match(html,/ai-task wait[^]*?화구 1[^]*?ai-task late[^]*?화구 2[^]*?조리 완료/);
});
test("주방 배치 탭은 화구·전자레인지마다 올라간 메뉴와 다음 배치, 앞으로의 계획을 보여준다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const s=state();
  ui.click("nav","kitchen");
  const html=ui.element("#view").innerHTML;
  const burners=html.match(/class="eq stove/g)??[],ovens=html.match(/class="eq oven/g)??[];
  assert.equal(burners.length,s.cap.burner);
  assert.equal(ovens.length,s.cap.wave);
  const cooking=Kitchen.all(s).find(t=>t.res==="burner"&&t.started!==null&&t.finished===null);
  assert.match(html,new RegExp("화구 "+cooking.station+"</p><div class=\"ring\"[^]*?#"+cooking.order));
  assert.match(html,/화구 <\/b> ?\d+ \/ \d+ 사용|<b>화구<\/b> \d+ \/ \d+ 사용/);
  assert.match(html,/<b>전자레인지<\/b> \d+ \/ \d+ 사용/);
  assert.match(html,/앞으로 40분 배치 계획[^]*tl-row[^]*화구 1[^]*전자레인지 1[^]*>포장( 1)?</);
  // Every unfinished menu that starts within the 40 minutes shown is somewhere on the plan.
  const plan=Kitchen.plan(s);
  for(const t of Kitchen.all(s).filter(t=>t.res!=="bench"&&t.finished===null&&plan.timeline[t.id].start<s.now+40))
    assert.ok(html.includes("<b>#"+t.order+"</b>"),t.id);
  assert.doesNotMatch(html,/class="ai-tabs"/);
  // A block's color and its place on the timeline must be in one style attribute.
  assert.doesNotMatch(html,/<[^>]*style="[^"]*"[^>]*style="/);
  assert.match(html,/class="tl-block[^"]*" style="--h:\d+;left:[\d.]+%;width:[\d.]+%"/);
});
test("사이드는 AI가 자동으로 시작하지 않고, 직원이 ‘조리 시작’을 누르면 3분이 흐른 뒤 ‘데우기 완료’로 바뀐다",()=>{
  const disk=storage(),ui=launch(disk),state=()=>Store.load(()=>disk).state;
  const s=state();s.cap.wave=2;
  const o=POS.register(s,{items:{side:2},channel:"takeout",table:null,route:null,minutes:20});
  disk.setItem("ai-kitchen-pos-v2",JSON.stringify({...JSON.parse(disk.getItem("ai-kitchen-pos-v2")),state:s,aiMode:true}));
  const app=launch(disk),view=()=>app.element("#view").innerHTML,side=id=>Kitchen.all(state()).find(t=>t.id===id);
  // Both sides are due now, but nothing starts until staff put them in.
  assert.equal(side(o.id+"-side").started,null);
  assert.equal(side(o.id+"-side-2").started,null);
  assert.match(view(),/지금 · 전자레인지에 넣기[^]*?#\d+<\/b> 전자레인지 사이드 1\/2[^]*?data-do="start" data-v="\d+-side"[^>]*>[^]*?조리 시작/);
  assert.match(view(),/<span>전자레인지 0 \/ 2<\/span>/);
  app.click("start",o.id+"-side");
  assert.equal(side(o.id+"-side").started,state().now);
  assert.equal(side(o.id+"-side-2").started,null);
  assert.match(view(),/<span>전자레인지 1 \/ 2<\/span>/);
  assert.match(view(),/전자레인지 중 · 3분 남음[^]*?데우기 완료/);
  assert.match(view(),new RegExp('data-do="start" data-v="'+o.id+'-side-2"'));
  // The kitchen tab tells staff the other microwave is waiting for them.
  app.click("nav","kitchen");
  assert.match(view(),/지금 넣기 · ‘조리 시작’ 대기/);
});
test("AI 모드 화면은 전자레인지 사용 수를 보여주고, 탭으로 주방 배치를 오간다",()=>{
  const disk=storage(),ui=launch(disk),view=()=>ui.element("#view").innerHTML;
  ui.click("aiMode");
  assert.match(view(),/<span>화구 \d+ \/ \d+<\/span><span>전자레인지 \d+ \/ \d+<\/span>/);
  assert.match(view(),/class="ai-tabs"[^]*aria-current="page">지금 할 일/);
  ui.click("nav","kitchen");
  assert.match(view(),/<h1>주방 배치<\/h1>/);
  assert.match(view(),/data-v="kitchen" aria-current="page"/);
  ui.click("nav","ai");
  assert.match(view(),/class="ai-work"/);
});
