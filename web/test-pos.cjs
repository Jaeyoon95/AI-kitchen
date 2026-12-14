const {test}=require("node:test");
const assert=require("node:assert/strict");
const K=require("./dist/engine"),E=require("./dist/eta"),P=require("./dist/pos");
test("배달 모델이 Python 출력과 일치하며 한국 시간의 피크·주말을 참조한다",()=>{
  const {inputs:x,minutes}=require("./dist/eta-model").fixture;
  const r={km:x.distance_km,traffic:x.traffic_index,rain:x.rain,snow:x.snow,stops:x.stops_before_dropoff};
  const stamp="2026-12-04T09:00:00Z",result=E.explain(r,stamp);
  assert.equal(E.predict(r,stamp),minutes);
  assert.equal(result.factors.peak,1);
  assert.equal(result.factors.weekend,0);
  assert.equal(E.explain(r,"2026-12-04T15:01:00Z").factors.peak,0);
  assert.equal(E.explain(r,"2026-12-05T11:00:00+09:00").factors.weekend,1);
  assert.ok(Math.abs(result.raw-result.intercept-result.terms.reduce((sum,t)=>sum+t.minutes,0))<1e-9);
  const base={...r,snow:0};
  const dry=E.predict(base,stamp),rain=E.predict({...base,rain:1},stamp);
  assert.equal(dry,E.predict({km:r.km,traffic:r.traffic,rain:0,stops:r.stops},stamp));
  assert.ok(dry<rain&&rain<result.minutes);
  assert.throws(()=>E.predict({...r,rain:1},stamp));
  assert.throws(()=>E.predict(r,"2026-12-04T19:00"));
  assert.throws(()=>E.predict({...r,stops:-1},"2026-12-04T11:00:00+09:00"));
});
test("가상 조리 모델 파일은 Python 출력과 일치하지만, 주방 일정은 메뉴별 고정 시간만 쓴다",()=>{
  const Duration=require("./dist/kitchen-duration"), {inputs,minutes}=require("./dist/kitchen-model").fixture;
  // The synthetic model was trained with the old recipe in delivery_eta/train_prototype.py.
  const trained={tteok:{res:"burner",base:8,extra:2}};
  assert.equal(Duration.explain(inputs.menu,inputs,trained[inputs.menu]).minutes,minutes);
  const s=K.fresh();
  K.configure(s,{burner:3,wave:1},{cook:2,pack:1});
  for(let i=0;i<10;i++)K.add(s,{tteok:1,side:1},20);
  s.kitchenModel=true;
  const order=K.add(s,{tteok:2,soup:1,side:2},20);
  assert.deepEqual(order.tasks.map(t=>t.duration),[15,15,10,3,3,2]);
  assert.ok(order.tasks.every(t=>t.estimate===undefined));
});
test("mixed demo includes ready hall, courier enroute, mixed incoming and active cooking",()=>{
  const s=P.seed();
  assert.deepEqual(s.orders.map(P.phase),["enroute","ready","work","new","new"]);
  assert.equal(s.orders[1].tasks.find(t=>t.id.endsWith("-seal")).label,"상차림");
  assert.ok(s.orders.every(o=>!o.tasks.some(t=>t.id.endsWith("-prep"))));
  assert.equal(P.quote(s,s.orders[1]),null);
  assert.ok(P.quote(s,s.orders[3]).arrival>P.quote(s,s.orders[3]).pickup);
});
test("delivery locks quote at pickup, allows actual completion then exports labels only",()=>{
  const s=P.seed(),o=s.orders[0],q=P.quote(s,o);
  assert.equal(q.pickup,o.handoff);
  assert.throws(()=>P.routeUpdate(s,o,{km:1,traffic:1,rain:1,stops:1}));
  const bad=structuredClone(s);bad.now=o.handoff;
  assert.throws(()=>P.action(bad,bad.orders[0],"delivered"));
  s.now+=10;P.action(s,o,"delivered");
  assert.deepEqual(P.quote(s,o),q);
  const csv=P.labels(s).trim().split("\n");
  assert.equal(csv.length,2);assert.equal(csv[1].split(",").length,7);
  assert.match(csv[0],/,snow$/);
  assert.equal(P.phase(o),"done");
});
test("hall serves and closes without ETA or exporting a delivery label",()=>{
 const s=P.seed(),o=s.orders[1];
 assert.throws(()=>P.action(s,o,"close"));
 P.action(s,o,"handoff");assert.equal(P.phase(o),"served");
 P.action(s,o,"close");assert.equal(P.phase(o),"done");
 assert.equal(P.labels(s).trim().split("\n").length,1);
 assert.throws(()=>P.action(s,o,"close"));
});
test("포장 주문은 테이블·배달 예측 없이 조리→포장 후 손님에게 전달하면 끝난다",()=>{
  const s=P.seed(),before=P.labels(s);
  const o=P.register(s,{items:{tteok:1},channel:"takeout",table:3,route:{km:2,traffic:1,rain:0,stops:0},minutes:15});
  assert.equal(o.table,null);assert.equal(o.route,null);
  assert.equal(o.tasks.at(-1).label,"포장");
  assert.equal(P.quote(s,o),null);
  assert.throws(()=>P.action(s,o,"handoff"));
  for(const t of o.tasks){t.started=s.now;t.finished=s.now;}
  assert.equal(P.phase(o),"ready");
  P.action(s,o,"handoff");
  assert.equal(P.phase(o),"done");
  assert.equal(o.eta,null);
  assert.equal(P.labels(s),before);
  assert.throws(()=>P.register(s,{items:{tteok:1},channel:"pickup",table:null,route:null,minutes:15}),/홀·포장·배달/);
});
test("테이블 결제는 모든 주문을 서빙한 뒤에만 되고, 그 테이블 주문을 한 번에 마감한다",()=>{
  const s=P.seed(),o=s.orders[1];
  const extra=P.register(s,{items:{soup:1},channel:"hall",table:o.table,route:null,minutes:20});
  assert.deepEqual(P.tableOrders(s,o.table).map(x=>x.id),[o.id,extra.id]);
  assert.throws(()=>P.payTable(s,o.table),/서빙/);
  P.action(s,o,"handoff");
  assert.throws(()=>P.payTable(s,o.table),/서빙/);
  for(const t of extra.tasks){t.started=s.now;t.finished=s.now;}
  P.action(s,extra,"handoff");
  assert.equal(P.payTable(s,o.table),P.total(o)+P.total(extra));
  assert.equal(P.phase(o),"done");assert.equal(P.phase(extra),"done");
  assert.equal(P.tableOrders(s,o.table).length,0);
  assert.throws(()=>P.payTable(s,o.table),/결제할 주문/);
});
test("legacy browser state migrates without inventing route or dropping work",()=>{
 const s=K.demo(),a=P.migrate(JSON.parse(JSON.stringify(s)));
 assert.equal(a.orders.length,s.orders.length);
 assert.equal(a.orders[0].tasks[0].started,s.orders[0].tasks[0].started);
 assert.equal(P.quote(a,a.orders[0]),null);
});
test("queue policy matches actual work start, rejects invalid orders and totals cart",()=>{
 const s=K.fresh();
 const a=K.add(s,{tteok:1},35),b=K.add(s,{soup:1},5);
 assert.throws(()=>K.start(s,a.id+"-tteok","pickup"));
 K.start(s,a.id+"-tteok","fifo");
 assert.equal(a.tasks[0].started,s.now);
 const route={km:0,traffic:1,rain:0,stops:1};
 assert.throws(()=>P.register(s,{items:{soup:1},channel:"delivery",route,minutes:20}));
 assert.throws(()=>P.register(s,{items:{soup:1},channel:"hall",table:9,minutes:20}));
 assert.equal(P.total(b),5500);
});
test("피크타임은 여러 주문을 계속 받고 처리 한도를 넘은 주문은 접수 대기에 남긴다",()=>{
  // 0.999 brings one order every store minute, far above the demo store's burner rate.
  const s=P.seed(), rush=P.newRush(), random=()=>.999;
  P.stepRush(s,rush,{initial:true,random});
  assert.equal(rush.submitted,1);
  assert.equal(s.now,1080);
  for(let i=0;i<50;i++)P.stepRush(s,rush,{random});
  assert.equal(s.now,1130);
  assert.equal(K.pendingOrders(s).length,24);
  assert.equal(rush.submitted+rush.waiting,rush.received);
  assert.ok(rush.waiting>0);
  const waiting=rush.waiting,received=rush.submitted;
  for(let i=0;i<120;i++)P.stepRush(s,rush,{random:()=>0,automatic:true});
  assert.ok(rush.waiting<waiting&&rush.submitted>received);
  assert.ok(s.orders.some(o=>o.simulation&&!o.simulation.seed&&P.phase(o)==="done"));
});
test("자동 시연은 선택한 직원의 작업과 수동으로 받은 주문을 대신 처리하지 않는다",()=>{
  const s=K.fresh(), rush=P.newRush();
  const o=P.register(s,{items:{tteok:1},channel:"delivery",route:P.routeDefault(),minutes:50});
  P.stepRush(s,rush,{initial:true,random:()=>.5});
  for(let i=0;i<8;i++)P.stepRush(s,rush,{automatic:true,operator:"pack1",random:()=>.95});
  const demo=s.orders.filter(x=>x.simulation);
  assert.ok(demo.some(x=>x.tasks.some(t=>t.worker==="cook1"&&t.started!==null)));
  assert.ok(demo.every(x=>x.tasks.every(t=>t.worker!=="pack1")));
  assert.ok(o.tasks.every(t=>t.started===null));
});
test("수동 도착 시각은 주방 준비시간이나 픽업 시 고정한 모델 예측을 덮어쓰지 않는다",()=>{
  const s=P.seed(), o=s.orders[0], q=P.quote(s,o);
  P.setArrival(s,o,45);
  assert.equal(o.arrivalOverride,s.now+45);
  assert.equal(o.override,null);
  assert.deepEqual(P.quote(s,o),q);
  assert.throws(()=>P.setArrival(s,s.orders[1],45),/배달 주문/);
  P.setArrival(s,o,null);
  assert.equal(o.arrivalOverride,null);
});
test("주문 요청은 수락 전까지 주방 계획에 없고, 수락하면 같은 번호로 그때부터 약속시간을 센다",()=>{
  const s=P.seed(),before=s.orders.length;
  const r=P.request(s,{items:{tteok:1,side:1},channel:"delivery",table:null,route:P.routeDefault(),minutes:18,note:"덜 맵게"});
  assert.equal(s.orders.length,before);
  assert.ok(!K.all(s).some(t=>t.order===r.id));
  K.plan(s);
  s.now+=4;
  const o=P.acceptRequest(s,r.id);
  assert.equal(o.id,r.id);
  assert.equal(o.accepted,s.now);assert.equal(o.promise,s.now+18);assert.equal(o.requested,s.now-4);
  assert.equal(o.note,"덜 맵게");
  assert.equal(s.requests.length,0);
  assert.throws(()=>P.acceptRequest(s,r.id),/이미 처리/);
  const x=P.request(s,{items:{soup:1},channel:"hall",table:3,minutes:15});
  P.rejectRequest(s,x.id);
  assert.ok(!s.orders.some(o=>o.id===x.id));
  assert.throws(()=>P.request(s,{items:{soup:1},channel:"hall",table:99,minutes:15}),/테이블/);
  P.request(s,{items:{soup:1},channel:"takeout",minutes:10});P.request(s,{items:{tteok:1},channel:"takeout",minutes:10});
  assert.equal(P.acceptAll(s).length,2);
  assert.equal(s.requests.length,0);
});
test("AI가 약속을 예측으로 잡으면, 계획대로 일한 가상 피크에서 늦는 주문이 없다 (가상 데이터)",()=>{
  let seed=7;const random=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;
  for(const policy of ["pickup","fifo"]){
    const s=K.fresh();P.migrate(s);s.cap={burner:3,wave:3};
    const rush=P.newRush();
    P.stepRush(s,rush,{initial:true,random,policy});
    K.startAvailable(s,policy,()=>true);
    assert.equal(rush.submitted,3);
    for(let i=0;i<150;i++){P.stepRush(s,rush,{automatic:true,operator:"none",policy,random});K.startAvailable(s,policy,()=>true);}
    const done=s.orders.filter(o=>o.tasks.every(t=>t.finished!==null));
    assert.ok(done.length>=10,policy+" "+done.length);
    assert.ok(s.orders.every(o=>o.aiPromise&&o.promise===P.promiseFor(o.accepted,o.quoted)));
    for(const o of done)assert.ok(Math.max(...o.tasks.map(t=>t.finished))<=o.promise,policy+" #"+o.id);
  }
  // The rate follows the burners: about 85% of what they can cook.
  const s=K.fresh();s.cap.burner=3;
  assert.ok(Math.abs(P.rushRate(s)*60-7.4)<0.1);
});
test("약속은 항상 예측보다 넉넉하다: 예측한 대기의 15%, 최소 3분을 더한다",()=>{
  assert.equal(P.promiseFor(1000,1017),1020);
  assert.equal(P.promiseFor(1000,1040),1046);
  assert.equal(P.promiseFor(1000,1100),1115);
  const s=K.fresh();P.migrate(s);s.cap={burner:2,wave:1};
  for(let i=0;i<5;i++){
    const o=P.register(s,{items:{tteok:2,side:1},channel:"takeout",table:null});
    assert.ok(o.promise>o.quoted,"#"+o.id);
    assert.equal(K.summary(s,o,K.plan(s)).late,0);
  }
  // Staff who type a target keep exactly that target.
  const typed=P.register(s,{items:{soup:1},channel:"takeout",table:null,minutes:25});
  assert.equal(typed.promise,typed.accepted+25);
});
test("늦어질 주문은 약속을 새로 잡고, 배달 주문을 멈추면 피크타임 배달만 막는다",()=>{
  const s=K.fresh();P.migrate(s);s.cap={burner:1,wave:1};
  const a=P.register(s,{items:{tteok:1},channel:"takeout",table:null});
  // a is already on the only burner, so b has to wait for it whatever the promises say.
  K.startAvailable(s,"pickup",()=>true);
  const b=P.register(s,{items:{tteok:1},channel:"takeout",table:null,minutes:20});
  assert.ok(K.summary(s,b,K.plan(s)).late>0);
  const first=b.promise,next=P.extendPromise(s,b.id);
  assert.equal(b.firstPromise,first);
  assert.equal(next,P.promiseFor(s.now,K.summary(s,b,K.plan(s)).ready));
  assert.equal(K.summary(s,b,K.plan(s)).late,0);
  // The 준비시간 for the delivery app: kitchen time only, rounded up to 5 minutes.
  assert.equal(P.deliveryWait(s)%5,0);
  assert.ok(P.deliveryWait(s)>=K.quote(s,{tteok:1},"delivery")-s.now);
  const rush=P.newRush();
  P.pauseDelivery(s,10);
  assert.ok(P.deliveryPaused(s));
  for(let i=0;i<9;i++)P.stepRush(s,rush,{random:()=>.999});
  assert.equal(s.orders.filter(o=>o.channel==="delivery").length,0);
  assert.ok(s.pause.blocked>0);
  s.now+=1;
  assert.equal(P.deliveryPaused(s),false);
  P.stepRush(s,rush,{random:()=>.999});
  assert.ok(s.orders.some(o=>o.channel==="delivery"));
  P.resumeDelivery(s);
  assert.equal(s.pause,undefined);
  assert.throws(()=>P.pauseDelivery(s,0),/1~60분/);
  void a;
});
test("피크타임은 수락을 끄면 요청으로만 받고, 요청도 보드 한도에 센다",()=>{
  const s=P.seed(),rush=P.newRush(),before=s.orders.length;
  P.stepRush(s,rush,{initial:true,random:()=>.999,accept:false});
  assert.equal(s.orders.length,before);
  assert.equal(s.requests.length,1);
  for(let i=0;i<60;i++)P.stepRush(s,rush,{random:()=>.999,accept:false});
  assert.equal(K.pendingOrders(s).length+s.requests.length,24);
});
test("수락 전에 준비 목표를 5분 단위로 바꾸면 그 시간으로 약속시간을 정한다",()=>{
  const s=P.seed();
  const r=P.request(s,{items:{tteok:1},channel:"takeout",minutes:18});
  assert.equal(P.changeRequestMinutes(s,r.id,-1),15);
  assert.equal(P.changeRequestMinutes(s,r.id,-1),10);
  assert.equal(P.changeRequestMinutes(s,r.id,1),15);
  assert.equal(P.changeRequestMinutes(s,r.id,1),20);
  const o=P.acceptRequest(s,r.id);
  assert.equal(o.promise,s.now+20);
  const low=P.request(s,{items:{soup:1},channel:"takeout",minutes:5});
  assert.equal(P.changeRequestMinutes(s,low.id,-1),5);
  const high=P.request(s,{items:{soup:1},channel:"takeout",minutes:120});
  assert.equal(P.changeRequestMinutes(s,high.id,1),120);
  assert.throws(()=>P.changeRequestMinutes(s,999,1),/이미 처리/);
});
test("조리완료 머신러닝은 학습 때와 같은 값을 내고, 주방 계산보다 짧게 약속하지 않으며, 학습 범위 밖에서는 계산을 쓴다",()=>{
  const ML=require("./dist/kitchen-ml");
  // The browser reads the same coefficients as kitchen_ml/train.py and rounds the same way.
  assert.equal(ML.explain(ML.fixture.inputs).minutes,ML.fixture.minutes);
  assert.equal(ML.source,"synthetic");
  const kitchen=(burner,cook)=>{const s=K.fresh();P.migrate(s);s.cap={burner,wave:1};s.staff={cook,pack:1};return s;};
  // One cook looking after six burners that are all queued up: the model adds time to the plan.
  const busy=kitchen(6,1);
  for(let i=0;i<6;i++)P.register(busy,{items:{tteok:2},channel:"takeout",table:null});
  const o=P.register(busy,{items:{tteok:1},channel:"takeout",table:null});
  const plan=K.summary(busy,o,K.plan(busy));
  assert.equal(o.ai.used,true);
  assert.equal(o.ai.inputs.burners,6);
  assert.equal(o.ai.inputs.cooks,1);
  assert.ok(o.ai.inputs.queueBurner>=6);
  assert.ok(o.ai.model>o.ai.sched);
  assert.equal(o.quoted,plan.ready+o.ai.minutes-o.ai.sched);
  assert.equal(o.promise,P.promiseFor(o.accepted,o.quoted));
  // Never shorter than the plan, so the rest of the app does not see it as late at once.
  const calm=kitchen(4,2),c=P.register(calm,{items:{tteok:1},channel:"takeout",table:null});
  assert.ok(c.ai.minutes>=c.ai.sched);
  assert.ok(c.quoted>=K.summary(calm,c,K.plan(calm)).ready);
  assert.equal(K.summary(calm,c,K.plan(calm)).late,0);
  // Seven burners were never in the simulation: the plan's own minutes are kept.
  const big=kitchen(7,2),b=P.register(big,{items:{tteok:1},channel:"takeout",table:null});
  assert.equal(b.ai.used,false);
  assert.equal(b.quoted,K.summary(big,b,K.plan(big)).ready);
  // A request is quoted the same way it is promised once accepted.
  const r=P.request(busy,{items:{tteok:1},channel:"delivery",route:{km:2,traffic:1,rain:0,stops:0}});
  const quote=P.quoteRequest(busy,r.id),accepted=P.acceptRequest(busy,r.id);
  assert.equal(accepted.promise,quote);
});
