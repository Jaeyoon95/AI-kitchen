/* Shared deterministic scheduler used by the browser and the Node tests. */
((root) => {
  "use strict";
  // Packing ("bench") has no station limit: an order is packed as soon as its menus are done.
  const RES = { burner: "화구", wave: "전자레인지", bench: "포장" };
  const LIMITED = ["burner","wave"];
  const ROLE = { cook: "조리", pack: "포장" };
  const DUTIES = {prep:"사이드 준비(전자레인지)", cook:"조리", pack:"포장·상차림", handoff:"픽업·서빙"};
  const DEFAULT_DUTIES = {cook:["cook"], pack:["prep","pack","handoff"]};
  const MAX_PENDING_ORDERS = 100;
  // A microwave side should come out about this many minutes before the order's main dish,
  // not as soon as the microwave is free, so it is still warm when the order is packed.
  const SIDE_LEAD = 3;
  // Every menu is made one portion per station for a fixed time: two 떡볶이 take two burners
  // for 15 minutes each, two sides take two microwaves for 3 minutes each.
  const MENU = {
    tteok: {name: "떡볶이", role:"cook", res:"burner", base:15},
    soup: {name: "어묵탕", role:"cook", res:"burner", base:10},
    side: {name: "전자레인지 사이드", role:"pack", res:"wave", base:3}
  };
  const fresh = () => ({now:1080, sequence:100, cap:{burner:1,wave:1}, staff:{cook:1,pack:1}, orders:[], learning:{}, accuracy:[]});
  const clock = n => String(Math.floor(n/60)%24).padStart(2,"0")+":"+String(n%60).padStart(2,"0")+(n>=1440?" (+일)":"");
  const all = s => s.orders.flatMap(o=>o.tasks);
  const workers = s => Object.entries(s.staff).flatMap(([role,n])=>Array.from({length:n},(_,i)=>role+(i+1)));
  const dutiesFor = (s, id) => s.duties?.[id] ?? DEFAULT_DUTIES[id.startsWith("cook")?"cook":"pack"];
  const cooks = s => workers(s).filter(id=>dutiesFor(s,id).includes("cook"));
  // Menu key of a cooking task: "tteok" for both 101-tteok and 101-tteok-2.
  const menuKey = t => t.menu ?? t.id.slice(String(t.order).length+1).replace(/-\d+$/,"");
  // Learning from staff taps. Each time staff tap 완료 on work that was started, the minutes from
  // start to that tap are kept per menu (and for packing). Once LEARN_MIN taps are in, the time
  // that LEARN_QUANTILE of the last LEARN_KEEP taps came within replaces the recipe time in
  // every prediction, so promises follow how fast this kitchen really works. A median would be
  // missed by half of all tasks, and an order is late if any of its menus is. Taps made by the
  // demo simulation are not kept.
  const LEARN_KEEP = 20, LEARN_MIN = 3, LEARN_QUANTILE = 0.9, PACK_MINUTES = 2;
  const LEARN = {tteok:"떡볶이", soup:"어묵탕", side:"전자레인지 사이드", pack:"포장·상차림"};
  const learnKey = t => t.res==="bench" ? "pack" : menuKey(t);
  // A tap far later than the usual one (the median of the kept taps) is taken as a 완료 tapped
  // late, not slow cooking: with few taps the 90% time is the slowest tap, so one forgotten tap
  // would lift every promise. Late means at least LATE_TAP_MIN minutes and LATE_TAP_SHARE over
  // the median. If more than LATE_TAP_PART of the taps are that slow, the kitchen really got
  // slower and they all count. Taps are only left out of the prediction, never deleted.
  const LATE_TAP_MIN = 5, LATE_TAP_SHARE = 0.4, LATE_TAP_PART = 1/3;
  function learnSamples(s,key){
    const xs=Array.isArray(s.learning?.[key])?s.learning[key].filter(n=>Number.isInteger(n)&&n>0):[];
    const sorted=[...xs].sort((a,b)=>a-b),mid=sorted[Math.floor((sorted.length-1)/2)];
    const limit=mid+Math.max(LATE_TAP_MIN,Math.ceil(mid*LATE_TAP_SHARE));
    const late=xs.filter(n=>n>limit);
    return late.length&&late.length<=xs.length*LATE_TAP_PART?{kept:xs.filter(n=>n<=limit),late}:{kept:xs,late:[]};
  }
  function learnedMinutes(s,key){
    const {kept,late}=learnSamples(s,key);
    if(kept.length+late.length<LEARN_MIN)return null;
    const sorted=kept.sort((a,b)=>a-b);
    return Math.max(1,sorted[Math.ceil(LEARN_QUANTILE*sorted.length)-1]);
  }
  const recipeMinutes = key => key==="pack" ? PACK_MINUTES : MENU[key].base;
  const menuMinutes = (s,key) => learnedMinutes(s,key) ?? recipeMinutes(key);
  const taskDuration = (s,t) => learnedMinutes(s,learnKey(t)) ?? t.duration;
  // A tap far from the recipe time is a mistake (tapped right away, or forgot to tap until
  // much later), not how long the work takes, so it is not learned.
  const plausible=(key,minutes)=>{const base=recipeMinutes(key);return minutes>=Math.max(1,Math.floor(base/2))&&minutes<=base*2+3;};
  function learn(s,t){
    if(t.started===null||t.finished===null||t.finished<=t.started)return;
    const key=learnKey(t);
    if(!Object.hasOwn(LEARN,key)||!plausible(key,t.finished-t.started))return;
    if(!s.learning||typeof s.learning!=="object")s.learning={};
    s.learning[key]=[...(s.learning[key]??[]),t.finished-t.started].slice(-LEARN_KEEP);
  }
  // How close each AI prediction was: when an order staff worked on is all done, its real
  // ready time is kept next to the minutes the AI first predicted, so the 시간 예측 screen can
  // show the error shrinking as the kitchen learns. "kept" is judged against the first promise
  // given to the customer, even if it was moved later.
  const ACCURACY_KEEP = 300;
  function recordAccuracy(s,o){
    if(!o||o.scored||!Number.isFinite(o.quoted)||o.tasks.some(t=>t.finished===null||t.auto))return;
    const ready=Math.max(...o.tasks.map(t=>t.finished));
    o.scored=true;
    if(!Array.isArray(s.accuracy))s.accuracy=[];
    s.accuracy=[...s.accuracy,{id:o.id,ready,wait:o.quoted-o.accepted,err:ready-o.quoted,kept:ready<=(o.firstPromise??o.promise)}].slice(-ACCURACY_KEEP);
  }
  const forget = s => {s.learning={};s.accuracy=[];return s;};
  const workerLabel = id => (id.startsWith("cook") ? "조리" : "준비·포장") + " " + id.match(/\d+$/)?.[0];
  const taskDuty = t => t.id.endsWith("-prep") || t.res==="wave" ? "prep" : t.role;
  const pendingOrders = s => s.orders.filter(o=>o.handoff===null);
  const findOrder = (s,id) => s.orders.find(o=>o.id===id);
  function validateItems(items, minutes){
    const entries=Object.entries(items??{});
    if (!entries.length || entries.some(([key,n])=>!Object.hasOwn(MENU,key)||!Number.isInteger(n)||n<1||n>9)
      || !Number.isInteger(minutes)||minutes<1||minutes>120)
      throw Error("메뉴 수량 1~9, 픽업 1~120분을 확인하세요.");
    return entries;
  }
  // `reserved` is an order number handed out earlier, when the order came in as a request
  // that staff accepted later; otherwise the next number is used.
  function add(s, items, minutes, channel="delivery", reserved=null) {
    const entries=validateItems(items,minutes);
    if(pendingOrders(s).length>=MAX_PENDING_ORDERS)throw Error("미인계 주문이 100건입니다. 기존 주문을 먼저 처리하세요.");
    const id=reserved??++s.sequence;
    const task=(key,label,role,res,duration,deps=[])=>({id:id+"-"+key,order:id,label,role,res,duration,deps,started:null,finished:null,worker:null});
    const meals=entries.flatMap(([key,n])=>portions(task,key,n));
    // Packing is one step: when the food is packed (or plated for the hall), staff taps 완료 once.
    const pack=task("seal",channel==="hall"?"상차림":"포장","pack","bench",2,meals.map(t=>t.id));
    const o={id,items,accepted:s.now,promise:s.now+minutes,override:null,priority:false,handoff:null,tasks:[...meals,pack]};
    s.orders.push(o);
    return o;
  }
  // One task per portion: 101-tteok, 101-tteok-2, ... each holding its own burner.
  function portions(task,key,n){
    const m=MENU[key];
    return Array.from({length:n},(_,i)=>({...task(i?key+"-"+(i+1):key,m.name+(n>1?" "+(i+1)+"/"+n:""),m.role,m.res,m.base),menu:key,unit:i+1,units:n}));
  }
  function plan(s, policy="pickup") {
    const timeline={}, reasons={}, orders=new Map(s.orders.map(o=>[o.id,o]));
    const tasks=all(s), staff=workers(s).map(id=>({id,duties:dutiesFor(s,id)}));
    const crew=staff.filter(w=>w.duties.includes("cook")).map(w=>w.id);
    const unfinished=tasks.filter(t=>t.finished===null);
    const pending=unfinished.filter(t=>t.started===null);
    for(const t of tasks) if(t.started!==null) timeline[t.id]={start:t.started,end:t.finished??Math.max(s.now+1,t.started+taskDuration(s,t)),worker:t.worker};
    // Each AI promise was predicted with its order planned after every order accepted before
    // it. To keep those promises, an AI-promised order never counts as due earlier than one
    // accepted before it; otherwise a small order quoted into a gap would jump the queue.
    const due=new Map();let latest=-Infinity;
    for(const o of s.orders.filter(o=>o.aiPromise).sort((a,b)=>a.accepted-b.accepted||a.id-b.id)){
      latest=Math.max(latest,o.promise);due.set(o.id,latest);
    }
    const rank=(t,now)=>{const o=orders.get(t.order); return [Number(!o.priority),
      ...(policy==="fifo"?[]:[Number(now-o.accepted<15),due.get(o.id)??o.promise]),o.accepted,o.id,Number(t.id.endsWith("-prep")),t.id];};
    // Earliest start of a side so it ends SIDE_LEAD minutes before the order's burner menus.
    // Unknown (Infinity) until every burner menu of the order is on the timeline.
    const release=t=>{
      if(t.res!=="wave")return -Infinity;
      const mains=orders.get(t.order).tasks.filter(x=>x.res==="burner");
      if(!mains.length)return -Infinity;
      if(mains.some(x=>!timeline[x.id]))return Infinity;
      return Math.max(...mains.map(x=>timeline[x.id].end))-SIDE_LEAD-taskDuration(s,t);
    };
    // No task ties up a worker. Loading a microwave takes seconds, and packing starts the moment
    // an order's menus are done, however many orders finish together. Only burners and
    // microwaves are limited; the worker shown is the least loaded one with that duty.
    const team={burner:crew,wave:staff.filter(w=>w.duties.includes("prep")).map(w=>w.id),
      bench:staff.filter(w=>w.duties.includes("pack")).map(w=>w.id)};
    let now=s.now;
    while(pending.length) {
      const used={burner:0,wave:0,bench:0};
      const load=Object.fromEntries(Object.entries(team).map(([res,ids])=>[res,new Map(ids.map(id=>[id,0]))]));
      const leastLoaded=res=>team[res].reduce((best,id)=>!best||load[res].get(id)<load[res].get(best)?id:best,null);
      const reserve=(t,worker)=>{used[t.res]++;load[t.res].set(worker,(load[t.res].get(worker)??0)+1);};
      for(const t of unfinished){const x=timeline[t.id];if(x&&x.start<=now&&now<x.end)reserve(t,x.worker);}
      const ready=pending.filter(t=>t.deps.every(k=>timeline[k]?.end<=now)).sort((a,b)=>{
        const x=rank(a,now), y=rank(b,now);
        for(let i=0;i<x.length;i++) if(x[i]!==y[i]) return x[i]<y[i]?-1:1;
        return 0;
      });
      // Burner menus go first: they use cooks, not packers, so this changes no one else's turn,
      // and it puts this minute's mains on the timeline before their sides are timed.
      ready.sort((a,b)=>Number(b.res==="burner")-Number(a.res==="burner"));
      for(const t of ready){
        if(release(t)>now)continue;
        const worker=leastLoaded(t.res);
        const unavailable=LIMITED.includes(t.res)&&used[t.res]>=s.cap[t.res];
        const why=reasons[t.order]??(reasons[t.order]=new Set());
        if(unavailable) why.add(RES[t.res]+" 대기");
        if(!worker) why.add(ROLE[t.role]+" 인력 대기");
        if(!unavailable && worker){
          timeline[t.id]={start:now,end:now+taskDuration(s,t),worker};
          reserve(t,worker);pending.splice(pending.indexOf(t),1);
        }
      }
      if(pending.length){
        const next=Math.min(...unfinished.map(t=>timeline[t.id]?.end).filter(t=>t>now),
          ...pending.map(release).filter(t=>t>now&&Number.isFinite(t)));
        if(!Number.isFinite(next)) throw Error("작업에 필요한 장비 또는 인력이 없습니다.");
        now=next;
      }
    }
    return {timeline,reasons};
  }
  // When an order taken now would be ready (packed). It is planned after every order already
  // in the kitchen, with today's staff and equipment, then removed again.
  function quote(s,items,channel="delivery",policy="pickup",reserved=null){
    const seq=s.sequence,o=add(s,items,1,channel,reserved);
    o.promise=Infinity;
    try{return summary(s,o,plan(s,policy)).ready;}
    finally{s.orders.splice(s.orders.indexOf(o),1);s.sequence=seq;}
  }
  function summary(s,o,p) {
    const meals=o.tasks.filter(t=>!t.id.endsWith("-prep")&&!t.id.endsWith("-seal"));
    const allDone=o.tasks.every(t=>t.finished!==null);
    const cook=Math.max(...meals.map(t=>p.timeline[t.id].end));
    const ready=Math.max(...o.tasks.map(t=>p.timeline[t.id].end));
    const shown=allDone?ready:o.override??ready;
    return {cook,ready,shown,late:Math.max(0,shown-o.promise),modeledLate:Math.max(0,ready-o.promise),
      cookActual:meals.every(t=>t.finished!==null)?cook:null, allDone,
      status:o.handoff!==null?"인계 완료":allDone?"픽업 대기":o.tasks.some(t=>t.started!==null)?"준비 중":"접수",
      reasons:[...(p.reasons[o.id]??[])]};
  }
  function commitStart(s,t,x) {
    if(!t||t.started!==null||x?.start!==s.now) throw Error("지금 시작할 수 있는 작업이 아닙니다.");
    t.started=s.now;t.worker=x.worker;
    assignStations(s);
  }
  // Each running task keeps its equipment number (화구 1, 2, ...) until it is finished,
  // so the screen can show a fixed slot per burner instead of a reflowing list.
  // Older saved orders had a separate "용기·식기 준비" step. Drop it while unfinished so
  // packing waits only for the food.
  const OLD_TTEOK="\uC5FD\uAE30\uB5A1\uBCF6\uC774";
  function dropPrepSteps(s){
    const renamed={"최종 포장":"포장","상차림 확인":"상차림"};
    for(const o of s.orders){
      for(const t of o.tasks)if(t.id.endsWith("-seal")&&t.finished===null&&renamed[t.label])t.label=renamed[t.label];
      // The menu was renamed to plain 떡볶이; orders saved before that keep the old brand name.
      for(const t of o.tasks)if(t.label?.startsWith(OLD_TTEOK))t.label="떡볶이"+t.label.slice(OLD_TTEOK.length);
      if(!o.tasks.some(t=>t.id.endsWith("-prep")&&t.finished===null))continue;
      o.tasks=o.tasks.filter(t=>!(t.id.endsWith("-prep")&&t.finished===null));
      const ids=new Set(o.tasks.map(t=>t.id));
      for(const t of o.tasks)t.deps=t.deps.filter(id=>ids.has(id));
    }
    return s;
  }
  // Orders saved before the one-portion-per-station rule kept a whole menu (떡볶이 ×2) as one
  // task with its own time. Split every unfinished one into fixed-time portions. A menu already
  // on a burner or microwave keeps it for its first portion; the rest wait for any free one.
  function splitPortions(s){
    for(const o of s.orders){
      const old=o.tasks.filter(t=>t.res!=="bench"&&t.finished===null&&t.units===undefined&&MENU[menuKey(t)]);
      if(!old.length)continue;
      const make=(key,label,role,res,duration,deps=[])=>({id:o.id+"-"+key,order:o.id,label,role,res,duration,deps,started:null,finished:null,worker:null});
      const swap=new Map(old.map(t=>{
        const parts=portions(make,menuKey(t),o.items[menuKey(t)]??1);
        if(t.started!==null)Object.assign(parts[0],{started:t.started,worker:t.worker,station:t.station});
        return [t.id,parts];
      }));
      o.tasks=o.tasks.flatMap(t=>swap.get(t.id)??[t]);
      for(const t of o.tasks)t.deps=t.deps.flatMap(id=>swap.has(id)?swap.get(id).map(x=>x.id):[id]);
    }
    return s;
  }
  function assignStations(s){
    for(const res of LIMITED){
      const active=all(s).filter(t=>t.res===res&&t.started!==null&&t.finished===null)
        .sort((a,b)=>a.started-b.started||(a.id<b.id?-1:1));
      const taken=new Set();
      for(const t of active){
        if(Number.isInteger(t.station)&&t.station>=1&&t.station<=s.cap[res]&&!taken.has(t.station))taken.add(t.station);
        else t.station=null;
      }
      for(const t of active)if(t.station===null){let n=1;while(taken.has(n))n++;t.station=n;taken.add(n);}
    }
    return s;
  }
  // station: the burner or microwave staff actually used (화구 3). Kept if that one is free;
  // otherwise the first free number is given, as when no station is named.
  function start(s,id,policy="pickup",operator="all",station=null) {
    const t=all(s).find(x=>x.id===id);
    const x=plan(s,policy).timeline[id];
    if(x&&operator!=="all"&&x.worker!==operator)throw Error("다른 직원에게 배정된 작업입니다.");
    commitStart(s,t,x);
    const taken=all(s).some(o=>o!==t&&o.res===t.res&&o.started!==null&&o.finished===null&&o.station===station);
    if(LIMITED.includes(t.res)&&Number.isInteger(station)&&station>=1&&station<=s.cap[t.res]&&!taken)t.station=station;
  }
  function startAvailable(s,policy,allow){
    const {timeline}=plan(s,policy);
    const ready=all(s).filter(t=>t.started===null&&timeline[t.id].start===s.now&&allow(t,timeline[t.id].worker));
    for(const t of ready)commitStart(s,t,timeline[t.id]);
    return ready.length;
  }
  // simulated: the demo finished it, not a person, so it teaches nothing.
  // learnTime=false: staff say it was done a while ago (they forgot to tap), so the minutes are
  // not how long it took; the order still counts for prediction accuracy.
  function finish(s,id,operator="all",simulated=false,learnTime=!simulated){
    const t=all(s).find(x=>x.id===id);
    if(!t||t.started===null||t.finished!==null) throw Error("진행 중 작업만 완료할 수 있습니다.");
    if(operator!=="all"&&t.worker!==operator)throw Error("다른 직원이 진행 중인 작업입니다.");
    t.finished=s.now;
    if(simulated){t.auto=true;return;}
    if(learnTime)learn(s,t);
    recordAccuracy(s,findOrder(s,t.order));
  }
  // Staff only tap 완료. A task that was never started (or that was planned for later but
  // already done) is recorded as started and finished now. Earlier steps must be done:
  // food cannot be packed before it is cooked.
  function complete(s,id,policy="pickup",operator="all"){
    const t=all(s).find(x=>x.id===id);
    if(!t||t.finished!==null)throw Error("이미 끝났거나 없는 작업입니다.");
    if(t.started!==null)return finish(s,id,operator);
    const waiting=t.deps.map(k=>all(s).find(x=>x.id===k)).filter(x=>x&&x.finished===null);
    if(waiting.length)throw Error(waiting.map(x=>x.label).join("·")+" 완료 후에 "+t.label+"을 완료할 수 있어요.");
    const worker=plan(s,policy).timeline[id]?.worker??null;
    if(operator!=="all"&&worker!==operator)throw Error("다른 직원에게 배정된 작업입니다.");
    t.started=s.now;t.finished=s.now;t.worker=worker;
    recordAccuracy(s,findOrder(s,t.order));
  }
  function handoff(s,id){
    const o=findOrder(s,id);
    if(!o||o.handoff!==null||o.tasks.some(t=>t.finished===null)) throw Error("준비가 완료된 주문만 인계할 수 있습니다.");
    o.handoff=s.now;
  }
  // Only burners and microwaves have a count; a packing count from older callers is ignored.
  function configure(s, given, staff){
    const cap=Object.fromEntries(LIMITED.map(key=>[key,given[key]]));
    if([...Object.values(cap),...Object.values(staff)].some(n=>!Number.isInteger(n)||n<1||n>6)) throw Error("장비와 담당 인원은 항목별 1~6으로 설정하세요.");
    const active=all(s).filter(t=>t.started!==null&&t.finished===null);
    for(const key of LIMITED) if(active.filter(t=>t.res===key).length>cap[key]) throw Error("사용 중인 장비 수보다 적게 설정할 수 없습니다.");
    validateDuties({...s,staff});
    s.cap=cap;s.staff=staff;
    reassignBurners(s);
    assignStations(s);
  }
  // Work in progress keeps going when its worker leaves; someone else with that duty takes it over.
  function reassignBurners(s){
    const team=duty=>workers(s).filter(id=>dutiesFor(s,id).includes(duty));
    for(const t of all(s)){
      if(t.started===null||t.finished!==null)continue;
      const ids=team(taskDuty(t));
      if(ids.length&&!ids.includes(t.worker))t.worker=ids[0];
    }
  }
  function validateDuties(s){
    const coverage=new Set(workers(s).flatMap(id=>dutiesFor(s,id)));
    if(Object.keys(DUTIES).some(key=>!coverage.has(key)))throw Error("준비·조리·포장·인계를 각각 맡을 직원이 필요합니다.");
  }
  function configureDuties(s,id,duties){
    if(!workers(s).includes(id)||!duties.length||duties.some(key=>!Object.hasOwn(DUTIES,key)))throw Error("직원과 담당 업무를 선택하세요.");
    const next={...s.duties,[id]:[...new Set(duties)]};
    if(all(s).some(t=>t.worker===id&&t.finished===null&&!next[id].includes(taskDuty(t))))
      throw Error("진행 중인 업무는 완료한 뒤 변경하세요.");
    validateDuties({...s,duties:next});
    s.duties=next;
  }
  function workQueue(s,p,operator){
    const tasks=all(s).filter(t=>t.finished===null&&(operator==="all"||p.timeline[t.id].worker===operator));
    tasks.sort((a,b)=>Number(b.started!==null)-Number(a.started!==null)||p.timeline[a.id].start-p.timeline[b.id].start);
    return {
      now:tasks.filter(t=>t.started!==null||p.timeline[t.id].start===s.now),
      next:tasks.filter(t=>t.started===null&&p.timeline[t.id].start>s.now)
    };
  }
  function handoffWorker(s,o){
    const available=workers(s).filter(id=>dutiesFor(s,id).includes("handoff"));
    return available[o.id%available.length];
  }
  function demo(){
    const s=fresh();
    const o=add(s,{tteok:1},13);
    start(s,o.tasks[0].id);
    s.now+=3;
    add(s,{tteok:2,side:1},9);
    return s;
  }
  const api={RES,LIMITED,ROLE,DUTIES,MENU,SIDE_LEAD,clock,all,workers,dutiesFor,workerLabel,findOrder,pendingOrders,fresh,add,validateItems,plan,quote,summary,
    start,startAvailable,finish,complete,assignStations,dropPrepSteps,splitPortions,menuKey,handoff,handoffWorker,configure,configureDuties,workQueue,demo,taskDuration,ACCURACY_KEEP,recordAccuracy,LEARN,LEARN_KEEP,LEARN_MIN,LEARN_QUANTILE,LATE_TAP_MIN,LATE_TAP_SHARE,LATE_TAP_PART,learnKey,learnSamples,learnedMinutes,recipeMinutes,menuMinutes,forget};
  if(typeof module==="object") module.exports=api;
  else root.Kitchen=api;
})(globalThis);
