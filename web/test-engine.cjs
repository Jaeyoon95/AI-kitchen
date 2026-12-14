const {test}=require("node:test");
const assert=require("node:assert/strict");
const K=require("./dist/engine.js");
test("사이드는 메인이 끝나기 3분 전에 나오도록 시작하고, 조리 완료 후 예측이 당겨진다",()=>{
  const s=K.demo(),o=s.orders[1],p=K.plan(s);
  // 떡볶이 2개는 화구 1개에서 한 개씩 15분: 남은 12분 뒤에 1번, 그다음 15분 뒤에 2번.
  assert.equal(p.timeline["102-tteok"].start,s.now+12);
  assert.equal(p.timeline["102-tteok-2"].start,p.timeline["102-tteok"].end);
  // The microwave is free now, but the side waits so it ends 3 minutes before the last main.
  assert.equal(p.timeline["102-side"].end,p.timeline["102-tteok-2"].end-K.SIDE_LEAD);
  assert.ok(p.timeline["102-side"].start>s.now);
  assert.equal(K.summary(s,o,p).late,35);
  assert.throws(()=>K.start(s,"102-tteok"));
  assert.throws(()=>K.start(s,"102-side"));
  s.now+=3;K.finish(s,"101-tteok");K.start(s,"102-tteok");
  const q=K.plan(s);
  assert.equal(q.timeline["102-side"].end,q.timeline["102-tteok-2"].end-K.SIDE_LEAD);
  assert.equal(K.summary(s,o,q).late,26);
});
test("완료만 눌러도 기록되고, 다음 작업도 미리 완료할 수 있지만 포장은 조리가 끝나야 한다",()=>{
  const s=K.fresh();K.configure(s,{burner:1,wave:1},s.staff);
  const a=K.add(s,{tteok:1},20),b=K.add(s,{soup:1},20);
  // b's soup is planned after a's tteok on the single burner, but staff already made it.
  assert.ok(K.plan(s).timeline[b.id+"-soup"].start>s.now);
  assert.throws(()=>K.complete(s,b.id+"-seal"),/어묵탕 완료 후에 포장/);
  K.complete(s,b.id+"-soup");
  const soup=b.tasks[0];
  assert.equal(soup.started,s.now);assert.equal(soup.finished,s.now);assert.equal(soup.worker,"cook1");
  K.complete(s,b.id+"-seal");
  assert.equal(b.tasks[1].finished,s.now);
  K.start(s,a.id+"-tteok");s.now+=8;
  K.complete(s,a.id+"-tteok");
  assert.equal(a.tasks[0].started,s.now-8);assert.equal(a.tasks[0].finished,s.now);
  assert.throws(()=>K.complete(s,a.id+"-tteok"),/이미 끝났/);
  assert.throws(()=>K.complete(s,a.id+"-seal",undefined,"cook1"),/다른 직원/);
});
test("메인 없이 사이드만 있는 주문은 전자레인지가 비면 바로 시작한다",()=>{
  const s=K.fresh(),o=K.add(s,{side:1},10);
  assert.equal(K.plan(s).timeline[o.id+"-side"].start,s.now);
});
test("한 명이 여러 화구를 쓰고, 조리 인원이 늘어도 메뉴 1개는 화구 1개를 고정 시간 동안 쓴다",()=>{
  const s=K.demo(),o=s.orders[1],base=K.summary(s,o,K.plan(s)).cook;
  K.configure(s,{...s.cap,burner:3},s.staff);
  const parallel=K.plan(s);
  assert.deepEqual(["102-tteok","102-tteok-2"].map(id=>parallel.timeline[id].start),[s.now,s.now]);
  assert.equal(parallel.timeline["102-tteok"].worker,"cook1");
  assert.equal(K.summary(s,o,parallel).cook,s.now+15);
  assert.ok(K.summary(s,o,parallel).cook<base);
  K.configure(s,s.cap,{...s.staff,cook:2});
  assert.equal(K.summary(s,o,K.plan(s)).cook,K.summary(s,o,parallel).cook);
});
test("떡볶이 5개는 빈 화구 4개에서 4개를 15분 동시에, 남은 1개를 다음 15분에 조리한다",()=>{
  const s=K.fresh();K.configure(s,{burner:4,wave:1},{cook:1,pack:1});
  const o=K.add(s,{tteok:5},60);
  const meals=o.tasks.filter(t=>t.res==="burner");
  assert.deepEqual(meals.map(t=>t.id),["101-tteok","101-tteok-2","101-tteok-3","101-tteok-4","101-tteok-5"]);
  assert.deepEqual(meals.map(t=>t.duration),[15,15,15,15,15]);
  assert.equal(meals[4].label,"떡볶이 5/5");
  assert.deepEqual(o.tasks.at(-1).deps,meals.map(t=>t.id));
  const p=K.plan(s),at=id=>[p.timeline[id].start-s.now,p.timeline[id].end-s.now];
  assert.deepEqual(["101-tteok","101-tteok-2","101-tteok-3","101-tteok-4"].map(at),[[0,15],[0,15],[0,15],[0,15]]);
  assert.deepEqual(at("101-tteok-5"),[15,30]);
  assert.equal(K.summary(s,o,p).cook,s.now+30);
  // 어묵탕도 1개당 화구 1개를 10분 동안 쓴다.
  const soup=K.add(s,{soup:2},60);
  assert.deepEqual(soup.tasks.filter(t=>t.res==="burner").map(t=>[t.id,t.duration]),[["102-soup",10],["102-soup-2",10]]);
  // Every burner holds at most one menu at any minute.
  const burner=Object.entries(p.timeline).filter(([id])=>!id.endsWith("-seal"));
  for(let m=s.now;m<s.now+30;m++)assert.ok(burner.filter(([,x])=>x.start<=m&&m<x.end).length<=4);
  // The model never stretches a burner menu: its time is fixed.
  s.kitchenModel=true;
  assert.equal(K.add(s,{tteok:3},60).tasks[2].duration,15);
});
test("예전 방식으로 저장된 '×2' 화구 메뉴는 조리 중이어도 1개씩 나누고, 남은 것은 다른 빈 화구로 간다",()=>{
  const s=K.fresh();K.configure(s,{burner:3,wave:1},{cook:1,pack:1});
  const b=K.add(s,{tteok:2},30),a=K.add(s,{tteok:3},30),c=K.add(s,{soup:1},30);
  const legacy=(o,duration)=>{const t={...o.tasks[0],id:o.id+"-tteok",label:"떡볶이",duration};
    delete t.menu;delete t.unit;delete t.units;o.tasks=[t,{...o.tasks.at(-1),deps:[t.id]}];};
  legacy(a,12);legacy(b,18);
  Object.assign(b.tasks[0],{started:s.now-5,worker:"cook1",station:2});
  K.splitPortions(s);
  assert.deepEqual(a.tasks.map(t=>t.id),["102-tteok","102-tteok-2","102-tteok-3","102-seal"]);
  assert.deepEqual(a.tasks.slice(0,3).map(t=>t.duration),[15,15,15]);
  assert.deepEqual(a.tasks[3].deps,["102-tteok","102-tteok-2","102-tteok-3"]);
  // The pan already cooking stays on 화구 2 as portion 1/2; portion 2/2 is a separate burner job.
  assert.deepEqual(b.tasks.map(t=>[t.id,t.duration,t.started]),[["101-tteok",15,s.now-5],["101-tteok-2",15,null],["101-seal",2,null]]);
  assert.equal(b.tasks[0].station,2);assert.equal(b.tasks[0].label,"떡볶이 1/2");
  assert.deepEqual(b.tasks[2].deps,["101-tteok","101-tteok-2"]);
  K.splitPortions(s);
  assert.equal(a.tasks.length,4);assert.equal(b.tasks.length,3);
  // The second portion does not wait for 화구 2: it goes on another burner that is free now.
  K.startAvailable(s,"pickup",t=>t.res==="burner");
  const second=b.tasks[1];
  assert.equal(second.started,s.now);
  assert.notEqual(second.station,2);
  assert.equal(c.tasks[0].started,null);
});
test("직원이 완료를 누른 시간을 메뉴별로 학습해 3번부터 80% 값으로 예측하고, 시연이 끝낸 작업과 실수 기록은 배우지 않는다",()=>{
  const s=K.fresh();K.configure(s,{burner:3,wave:1},{cook:1,pack:1});
  const cook=(minutes,simulated=false)=>{
    const o=K.add(s,{tteok:1},60);K.startAvailable(s,"pickup",()=>true);
    s.now+=minutes;K.finish(s,o.id+"-tteok","all",simulated);return o;
  };
  cook(18);cook(16);
  assert.deepEqual(s.learning.tteok,[18,16]);
  assert.equal(K.learnedMinutes(s,"tteok"),null);
  assert.equal(K.menuMinutes(s,"tteok"),15);
  cook(30,true);
  assert.deepEqual(s.learning.tteok,[18,16]);
  // Tapping 완료 on work that never started records nothing.
  const skipped=K.add(s,{soup:1},60);K.complete(s,skipped.id+"-soup");
  assert.equal(s.learning.soup,undefined);
  cook(17);
  // 16, 17, 18: 80% of taps came within 18 minutes.
  assert.equal(K.learnedMinutes(s,"tteok"),18);
  // Every prediction now uses the learned time: plan, quote and running work.
  const next=K.add(s,{tteok:1},60);
  const p=K.plan(s);
  assert.equal(p.timeline[next.id+"-tteok"].end-p.timeline[next.id+"-tteok"].start,18);
  assert.equal(K.quote(s,{tteok:1}),p.timeline[next.id+"-tteok"].start+18+2);
  // Taps far from the recipe (forgot to tap, or tapped right away) are mistakes, not learned.
  cook(60);cook(3);
  assert.deepEqual(s.learning.tteok,[18,16,17]);
  for(let i=0;i<30;i++)cook(14);
  assert.equal(s.learning.tteok.length,K.LEARN_KEEP);
  assert.equal(K.learnedMinutes(s,"tteok"),14);
  K.forget(s);
  assert.equal(K.menuMinutes(s,"tteok"),15);
});
test("평소보다 크게 늦게 누른 완료는 예측에서 빼고, 늦은 기록이 많으면 실제로 느려진 것으로 본다",()=>{
  const s=K.demo();
  const at=(key,xs)=>{s.learning={[key]:xs};return [K.learnedMinutes(s,key),K.learnSamples(s,key).late];};
  // One forgotten 완료 (29) among 15~16: without the filter the 90% time would be 29.
  assert.deepEqual(at("tteok",[15,16,16,16,16,29]),[16,[29]]);
  assert.deepEqual(s.learning.tteok,[15,16,16,16,16,29],"the tap is kept, only left out");
  // Two of six sides tapped at 9: a third of the taps, still taken as late taps.
  assert.deepEqual(at("side",[4,3,3,2,9,9]),[4,[9,9]]);
  // Under 5 minutes over the usual time is a slow cook, not a late tap.
  assert.deepEqual(at("tteok",[15,16,16,20]),[20,[]]);
  // Half the taps slow: the kitchen really slowed down, so everything counts.
  assert.deepEqual(at("tteok",[15,16,16,26,27,28]),[28,[]]);
  // Counting toward LEARN_MIN still uses every tap.
  assert.deepEqual(at("tteok",[15,16,29]),[16,[29]]);
});
test("직원이 끝낸 주문마다 예측 오차를 기록하고, 늦게 누른 완료는 학습에서 빼되 정확도에는 넣는다",()=>{
  const s=K.fresh();K.configure(s,{burner:2,wave:1},{cook:1,pack:1});
  const order=items=>{const o=K.add(s,items,60);o.quoted=K.summary(s,o,K.plan(s)).ready;K.startAvailable(s,"pickup",()=>true);return o;};
  const a=order({tteok:1});
  s.now+=17;K.finish(s,a.id+"-tteok");K.startAvailable(s,"pickup",()=>true);
  assert.equal(s.accuracy.length,0);
  s.now+=2;K.finish(s,a.id+"-seal");
  assert.deepEqual(s.accuracy,[{id:a.id,ready:a.quoted+2,wait:17,err:2,kept:true}]);
  // Staff forgot to tap: finished now but done long ago. Not learned, still scored.
  const b=order({soup:1});
  s.now+=25;K.finish(s,b.id+"-soup","all",false,false);
  assert.equal(s.learning.soup,undefined);
  K.complete(s,b.id+"-seal");
  assert.equal(s.accuracy.at(-1).id,b.id);
  // Simulated work is neither learned nor scored.
  const c=order({soup:1});
  s.now+=10;K.finish(s,c.id+"-soup","all",true);K.startAvailable(s,"pickup",()=>true);s.now+=2;K.finish(s,c.id+"-seal","all",true);
  assert.equal(s.accuracy.length,2);
  K.forget(s);
  assert.deepEqual(s.accuracy,[]);
});
test("수동 준비시간은 작업 변경 후에도 유지된다",()=>{
  const s=K.demo(),o=s.orders[1];o.override=s.now+30;
  K.finish(s,"101-tteok");
  assert.equal(K.summary(s,o,K.plan(s)).shown,o.override);
  assert.notEqual(K.summary(s,o,K.plan(s)).ready,o.override);
});
test("포장은 조리가 끝나야 시작하고 한 번에 완료하며 완료 후에만 인계가 가능하다",()=>{
  const s=K.fresh(),o=K.add(s,{tteok:1},20);
  assert.throws(()=>K.start(s,"101-seal"));
  assert.throws(()=>K.handoff(s,o.id));
  assert.deepEqual(o.tasks.map(t=>t.id),["101-tteok","101-seal"]);
  K.start(s,"101-tteok");
  s.now+=8;K.finish(s,"101-tteok");
  assert.equal(K.summary(s,o,K.plan(s)).cookActual,s.now);
  K.start(s,"101-seal");s.now+=2;K.finish(s,"101-seal");K.handoff(s,101);
  assert.equal(K.summary(s,o,K.plan(s)).status,"인계 완료");
  assert.throws(()=>K.handoff(s,101));
});
test("‘접수 우선’과 ‘픽업 약속 우선’은 같은 상태에서 별도로 비교된다",()=>{
  const s=K.fresh();K.add(s,{tteok:1},30);const o=K.add(s,{tteok:1},11);
  assert.ok(K.summary(s,o,K.plan(s)).modeledLate<K.summary(s,o,K.plan(s,"fifo")).modeledLate);
});
test("잘못된 메뉴와 사용 중인 장비보다 작은 설정은 거절된다",()=>{
  const s=K.demo();
  assert.throws(()=>K.add(s,{constructor:9},5));
  assert.throws(()=>K.configure(s,{...s.cap,burner:0},s.staff));
  assert.equal(s.orders.length,2);
});
test("저장된 상태를 읽어도 작업 예측이 유지된다",()=>{
  const s=K.demo(),restored=JSON.parse(JSON.stringify(s));
  assert.deepEqual(K.plan(s),K.plan(restored));
});
test("화구·전자레인지 수는 넘지 않고, 포장은 메뉴가 다 끝난 그 시각에 바로 시작한다",()=>{
  for(let n=1;n<=3;n++){
    const s=K.fresh();s.cap.burner=n;s.staff.cook=2;
    for(let i=0;i<8;i++)K.add(s,{tteok:i%3+1,side:1},12+i);
    const p=K.plan(s),tasks=K.all(s);
    for(const at of new Set(Object.values(p.timeline).map(v=>v.start))){
      const live=tasks.filter(t=>p.timeline[t.id].start<=at&&at<p.timeline[t.id].end);
      for(const res of K.LIMITED)assert.ok(live.filter(t=>t.res===res).length<=s.cap[res]);
    }
    for(const o of s.orders){
      const seal=o.tasks.at(-1);
      assert.equal(p.timeline[seal.id].start,Math.max(...seal.deps.map(id=>p.timeline[id].end)));
    }
  }
});
test("메뉴가 같이 끝난 주문은 포장 직원이 한 명이어도 몇 건이든 동시에 포장한다",()=>{
  const s=K.fresh();K.configure(s,{burner:4,wave:3},{cook:1,pack:1});
  assert.deepEqual(s.cap,{burner:4,wave:3});
  const orders=[1,2,3,4].map(i=>K.add(s,{tteok:1},30));
  const p=K.plan(s);
  assert.deepEqual(orders.map(o=>p.timeline[o.id+"-seal"].start),[s.now+15,s.now+15,s.now+15,s.now+15]);
  assert.ok(orders.every(o=>p.timeline[o.id+"-seal"].worker==="pack1"));
  for(const o of orders)K.complete(s,o.id+"-tteok");
  assert.equal(K.startAvailable(s,"pickup",()=>true),4);
  // A packer can be removed while packing: the work goes to the one who stays.
  K.configure(s,s.cap,{cook:1,pack:2});
  K.all(s).find(t=>t.res==="bench"&&t.finished===null).worker="pack2";
  K.configure(s,s.cap,{cook:1,pack:1});
  assert.ok(K.all(s).filter(t=>t.res==="bench"&&t.finished===null).every(t=>t.worker==="pack1"));
});
test("사이드는 1개에 전자레인지 1대를 고정 3분 쓰고, 예전 저장 사이드도 1개씩 나눈다",()=>{
  const s=K.fresh();K.configure(s,{burner:1,wave:3},{cook:1,pack:1});
  s.kitchenModel=true;
  for(let i=0;i<5;i++)K.add(s,{side:1},30);
  const o=K.add(s,{side:3},30);
  assert.deepEqual(o.tasks.filter(t=>t.res==="wave").map(t=>[t.id,t.duration,t.estimate]),
    [[o.id+"-side",3,undefined],[o.id+"-side-2",3,undefined],[o.id+"-side-3",3,undefined]]);
  const legacy=K.add(s,{side:2},30),t={...legacy.tasks[0],duration:6,estimate:{inputs:{},version:"x"}};
  delete t.menu;delete t.unit;delete t.units;
  Object.assign(t,{started:s.now-1,worker:"pack1",station:2});
  legacy.tasks=[t,{...legacy.tasks.at(-1),deps:[t.id]}];
  K.splitPortions(s);
  assert.deepEqual(legacy.tasks.map(t=>[t.id,t.duration,t.started]),[[legacy.id+"-side",3,s.now-1],[legacy.id+"-side-2",3,null],[legacy.id+"-seal",2,null]]);
  assert.equal(legacy.tasks[0].station,2);
});
test("직원 화면은 같은 역할의 다른 직원 작업을 보여 주거나 실행하지 않는다",()=>{
  const s=K.fresh();
  K.configure(s,{...s.cap,burner:2},{...s.staff,cook:2});
  const first=K.add(s,{tteok:1},20), second=K.add(s,{soup:1},25);
  K.add(s,{soup:1},30);
  const p=K.plan(s);
  assert.deepEqual(K.workQueue(s,p,"cook1").now.map(t=>t.order),[first.id]);
  assert.deepEqual(K.workQueue(s,p,"cook2").now.map(t=>t.order),[second.id]);
  assert.ok(K.workQueue(s,p,"cook2").next.every(t=>p.timeline[t.id].worker==="cook2"));
  assert.throws(()=>K.start(s,second.id+"-soup","pickup","cook1"),/다른 직원/);
  K.start(s,second.id+"-soup","pickup","cook2");
  assert.throws(()=>K.finish(s,second.id+"-soup","cook1"),/다른 직원/);
  K.finish(s,second.id+"-soup","cook2");
});
test("복수 업무를 저장하고 진행 중인 업무 또는 유일한 담당자는 제거할 수 없다",()=>{
  const s=K.fresh(), o=K.add(s,{tteok:1},20);
  K.configureDuties(s,"cook1",["cook","prep"]);
  assert.ok(K.dutiesFor(s,"cook1").includes("prep"));
  assert.throws(()=>K.configureDuties(s,"pack1",["prep","handoff"]),/각각 맡을 직원/);
  K.start(s,o.id+"-tteok");
  assert.throws(()=>K.configureDuties(s,"cook1",["prep"]),/완료한 뒤/);
  assert.deepEqual(K.dutiesFor(s,"cook1"),["cook","prep"]);
});
test("조리 중 메뉴는 끝날 때까지 같은 화구 번호를 유지하고, 빈 화구에 다음 메뉴가 들어간다",()=>{
  const s=K.fresh();
  K.configure(s,{burner:3,wave:1},{cook:1,pack:1});
  const a=K.add(s,{tteok:1},20),b=K.add(s,{soup:1},20),c=K.add(s,{tteok:2},20),d=K.add(s,{soup:2},20);
  K.startAvailable(s,"pickup",t=>t.res==="burner");
  const station=id=>K.all(s).find(t=>t.id===id).station;
  assert.deepEqual([a.id+"-tteok",b.id+"-soup",c.id+"-tteok"].map(station),[1,2,3]);
  // c's second 떡볶이 waits for a free burner instead of sharing one.
  assert.equal(station(c.id+"-tteok-2"),undefined);
  s.now+=10;K.finish(s,b.id+"-soup");
  K.startAvailable(s,"pickup",t=>t.res==="burner");
  assert.equal(station(c.id+"-tteok-2"),2);
  assert.deepEqual([station(a.id+"-tteok"),station(c.id+"-tteok")],[1,3]);
  // Saved data from before station numbers existed gets numbers without moving anyone twice.
  for(const t of K.all(s))delete t.station;
  K.assignStations(s);
  assert.deepEqual([a.id+"-tteok",c.id+"-tteok",c.id+"-tteok-2"].map(station).sort(),[1,2,3]);
  K.finish(s,a.id+"-tteok");K.finish(s,c.id+"-tteok-2");
  K.configure(s,{burner:1,wave:1},{cook:1,pack:1});
  assert.equal(station(c.id+"-tteok"),1);
});
test("저장된 주문의 끝나지 않은 용기 준비 단계는 없애고 포장은 조리만 기다린다",()=>{
  const s=K.fresh(),o=K.add(s,{tteok:1},20);
  const prep={...o.tasks[1],id:"101-prep",label:"포장 용기 준비",deps:[]};
  o.tasks.splice(1,0,prep);o.tasks[2].deps.push("101-prep");o.tasks[2].label="최종 포장";
  K.dropPrepSteps(s);
  assert.deepEqual(o.tasks.map(t=>t.id),["101-tteok","101-seal"]);
  assert.equal(o.tasks[1].label,"포장");
  assert.deepEqual(o.tasks[1].deps,["101-tteok"]);
});
test("전자레인지는 포장 직원을 묶지 않아, 포장하는 동안에도 여러 대에 사이드를 동시에 돌린다",()=>{
  const s=K.fresh();
  K.configure(s,{burner:1,wave:3},{cook:1,pack:1});
  const orders=[1,2,3].map(i=>K.add(s,{side:1},10+i));
  const packing=K.add(s,{side:1},30);
  // The fourth order's side is done already and is being packed now.
  packing.tasks[0].started=s.now-5;packing.tasks[0].finished=s.now;
  K.start(s,packing.id+"-seal");
  const p=K.plan(s);
  for(const o of orders){
    const x=p.timeline[o.id+"-side"];
    assert.equal(x.start,s.now,"사이드 #"+o.id+"은 바로 시작");
    assert.equal(x.worker,"pack1");
  }
  assert.equal(K.startAvailable(s,"pickup",()=>true),3);
  assert.deepEqual(K.all(s).filter(t=>t.res==="wave"&&t.finished===null).map(t=>t.station).sort(),[1,2,3]);
  // A second packer can be removed while sides heat: the microwave keeps running for pack1.
  K.configure(s,{burner:1,wave:3},{cook:1,pack:2});
  K.all(s).find(t=>t.res==="wave"&&t.finished===null).worker="pack2";
  K.configure(s,{burner:1,wave:3},{cook:1,pack:1});
  assert.ok(K.all(s).filter(t=>t.res==="wave"&&t.finished===null).every(t=>t.worker==="pack1"));
});
test("메뉴 이름은 떡볶이이고, 예전 이름으로 저장된 주문도 불러오면 떡볶이로 바뀐다",()=>{
  assert.equal(K.MENU.tteok.name,"떡볶이");
  assert.equal(K.LEARN.tteok,"떡볶이");
  const old="\uC5FD\uAE30\uB5A1\uBCF6\uC774"; // the old brand name, spelled as escapes
  const s={orders:[{id:1,tasks:[{id:"1-tteok",label:old+" 1/2",finished:null,deps:[]},{id:"1-tteok-2",label:old+" 2/2",finished:1090,deps:[]},{id:"1-soup",label:"어묵탕",finished:null,deps:[]}]}]};
  K.dropPrepSteps(s);
  assert.deepEqual(s.orders[0].tasks.map(t=>t.label),["떡볶이 1/2","떡볶이 2/2","어묵탕"]);
});
