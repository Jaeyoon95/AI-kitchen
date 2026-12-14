((root)=>{
  "use strict";
  const K=typeof module==="object"?require("./engine.js"):root.Kitchen;
  const D=typeof module==="object"?require("./delivery.js"):root.KitchenDelivery;
  const ML=typeof module==="object"?require("./kitchen-ml.js"):root.KitchenML;
  const TABLES=Array.from({length:8},(_,i)=>i+1);
  // hall: eat in at a table · takeout: the customer picks it up at the counter · delivery: a courier takes it.
  const CHANNELS=["hall","takeout","delivery"];
  const PRICES={tteok:14000,soup:5500,side:3500};
  const phase=(o)=>{
    if(o.channel==="hall"&&o.closed!==null) return "done";
    if(o.channel==="delivery"&&o.delivered!==null) return "done";
    // Takeout ends when the customer collects the order at the counter.
    if(o.channel==="takeout"&&o.handoff!==null) return "done";
    if(o.handoff!==null) return o.channel==="hall"?"served":"enroute";
    if(o.tasks.every(t=>t.finished!==null)) return "ready";
    if(o.tasks.some(t=>t.started!==null)) return "work";
    return "new";
  };
  function migrate(s){
    if(!Array.isArray(s.requests))s.requests=[];
    // Packing has no station count any more: it starts as soon as an order's menus are done.
    if(s.cap)delete s.cap.bench;
    // Minutes staff really took, per menu, learned from their 완료 taps (see Kitchen.learn).
    if(!s.learning||typeof s.learning!=="object"||Array.isArray(s.learning))s.learning={};
    if(!Array.isArray(s.accuracy))s.accuracy=[];
    if(s.pause&&!Number.isInteger(s.pause.until))delete s.pause;
    for(const o of s.orders){
      if(o.channel) continue;
      Object.assign(o,{channel:"delivery",table:null,route:null,delivered:null,closed:null,eta:null,note:""});
    }
    return s;
  }
  function check(s,{items,channel,table,route=null,minutes,note=""}){
    if(!CHANNELS.includes(channel))throw Error("홀·포장·배달 중 하나를 선택하세요.");
    if(channel==="hall"&&!TABLES.includes(table))throw Error("테이블을 선택하세요.");
    if(typeof note!=="string"||note.trim().length>80)throw Error("요청사항은 80자까지 입력하세요.");
    if(channel==="delivery"&&route!==null)D.validateRoute(s,route);
    K.validateItems(items,minutes??1);
  }
  // A promise is always more generous than the prediction: being ready early is fine, late is
  // not. The margin grows with how far ahead the prediction reaches, since a longer queue has
  // more that can slip: 15% of the predicted wait, at least 3 minutes.
  const PROMISE_MARGIN=0.15, PROMISE_MIN_MARGIN=3;
  const promiseFor=(now,ready)=>ready+Math.max(PROMISE_MIN_MARGIN,Math.ceil((ready-now)*PROMISE_MARGIN));
  // An order typed in at the counter goes straight to the kitchen. Without a target in minutes
  // the promise is the AI's prediction plus that margin; the prediction is when the order is
  // packed if it is planned after every order already in the kitchen. `quoted` keeps that
  // first prediction, so it can be compared later with when staff actually finished.
  // The plan says when o's food is cooked. The cooking model (kitchen-ml.js, trained on
  // simulated peaks) adds time when the plan misses something, such as how many burners each
  // cook looks after; packing and the rest follow the plan as before.
  function predictReady(s,o,policy){
    const sum=K.summary(s,o,K.plan(s,policy));
    const ai=ML.predict(s,o,sum.cook-s.now);
    return {ready:Math.max(s.now+1,sum.ready+ai.minutes-ai.sched),ai};
  }
  // Like Kitchen.quote, with the model: when these items would be ready if accepted now.
  function quoteItems(s,items,channel,policy="pickup",reserved=null){
    const seq=s.sequence,o=K.add(s,{...items},1,channel,reserved);
    o.promise=Infinity;
    try{return predictReady(s,o,policy).ready;}
    finally{s.orders.splice(s.orders.indexOf(o),1);s.sequence=seq;}
  }
  function register(s, input, reserved=null, policy="pickup"){
    check(s,input);
    const {items,channel,table,route=null,minutes=null,note=""}=input;
    const auto=minutes==null;
    const o=K.add(s,{...items},auto?1:minutes,channel,reserved);
    if(auto)o.promise=Infinity;
    const {ready,ai}=predictReady(s,o,policy);
    o.quoted=ready;
    // Kept so 주문 상세 and 시간 예측 can show what the model was given and what it said.
    o.ai={used:ai.used,sched:ai.sched,model:ai.model,minutes:ai.minutes,inputs:ai.inputs,version:ML.version};
    if(auto)o.promise=promiseFor(s.now,o.quoted);
    o.aiPromise=auto;
    Object.assign(o,{channel,table:channel==="hall"?table:null,route:channel==="delivery"&&route?{...route}:null,
      delivered:null,closed:null,eta:null,note:note.trim()});
    return o;
  }
  // An order that comes in from outside (delivery app, phone, table tablet) first waits as a
  // request. It is not in the kitchen plan until staff accept it; the promise time counts
  // from acceptance. The order number is given now so it stays the same after acceptance.
  // minutes=null: the AI sets the promise when the request is accepted.
  function request(s, input){
    check(s,input);
    if(!Array.isArray(s.requests))s.requests=[];
    const {items,channel,table,route=null,minutes=null,note=""}=input;
    const r={id:++s.sequence,at:s.now,items:{...items},channel,table:channel==="hall"?table:null,
      route:channel==="delivery"&&route?{...route}:null,minutes,note:note.trim()};
    s.requests.push(r);
    return r;
  }
  function takeRequest(s,id){
    const i=(s.requests??[]).findIndex(r=>r.id===id);
    if(i<0)throw Error("이미 처리했거나 없는 주문 요청입니다.");
    return s.requests[i];
  }
  // The promise the request would get if it were accepted now (prediction plus margin).
  function quoteRequest(s,id,policy="pickup"){
    const r=takeRequest(s,id);
    return promiseFor(s.now,quoteItems(s,r.items,r.channel,policy,r.id));
  }
  function acceptRequest(s,id,policy="pickup"){
    const r=takeRequest(s,id);
    const o=register(s,r,r.id,policy);
    o.requested=r.at;
    if(r.simulation)o.simulation=r.simulation;
    s.requests.splice(s.requests.indexOf(r),1);
    return o;
  }
  function rejectRequest(s,id){
    const r=takeRequest(s,id);
    s.requests.splice(s.requests.indexOf(r),1);
    return r;
  }
  // Before accepting, staff can change how long the kitchen needs (like a delivery app's
  // 조리시간 선택). The −/+ buttons move to the previous/next 5 minutes, starting from the
  // AI's prediction when no target was set yet.
  const REQUEST_STEP=5;
  function changeRequestMinutes(s,id,direction,policy="pickup"){
    const r=takeRequest(s,id);
    if(r.minutes==null)r.minutes=Math.max(1,quoteRequest(s,id,policy)-s.now);
    const next=direction<0?Math.ceil(r.minutes/REQUEST_STEP)*REQUEST_STEP-REQUEST_STEP:Math.floor(r.minutes/REQUEST_STEP)*REQUEST_STEP+REQUEST_STEP;
    r.minutes=Math.min(120,Math.max(REQUEST_STEP,next));
    return r.minutes;
  }
  // AI mode accepts every waiting request, oldest first.
  const acceptAll=(s,policy="pickup")=>[...(s.requests??[])].map(r=>acceptRequest(s,r.id,policy));
  function action(s,o,move){
    const current=phase(o);
    if(move==="handoff"&&current==="ready"){
      const quote=D.pickupQuote(s,o);
      K.handoff(s,o.id);
      if(quote)o.eta=quote;
    } else if(move==="close"&&current==="served")o.closed=s.now;
    else if(move==="delivered"&&current==="enroute"){
      if(s.now<=o.handoff)throw Error("픽업 이후로 매장 시간을 진행한 다음 도착 처리하세요.");
      o.delivered=s.now;
    } else throw Error("현재 단계에서 할 수 없는 작업입니다.");
  }
  const total=o=>Object.entries(o.items).reduce((v,[key,n])=>v+PRICES[key]*n,0);
  const tableOrders=(s,table)=>s.orders.filter(o=>o.channel==="hall"&&o.table===table&&phase(o)!=="done");
  // Table checkout: when every order at the table has been served, one payment closes them
  // all and frees the table. Food still in the kitchen must be served first.
  function payTable(s,table){
    const open=tableOrders(s,table);
    if(!open.length)throw Error("결제할 주문이 없는 테이블입니다.");
    if(open.some(o=>phase(o)!=="served"))throw Error("아직 서빙하지 않은 주문이 있어요. 서빙한 뒤 결제하세요.");
    for(const o of open)o.closed=s.now;
    return open.reduce((sum,o)=>sum+total(o),0);
  }
    // The order will miss its promise: give the customer a new one (prediction plus margin).
  // The first promise is kept, so accuracy still counts it as missed.
  function extendPromise(s,id,policy="pickup"){
    const o=K.findOrder(s,id);
    if(!o||o.handoff!==null)throw Error("진행 중인 주문이 아닙니다.");
    const ready=K.summary(s,o,K.plan(s,policy)).ready;
    if(o.firstPromise==null)o.firstPromise=o.promise;
    o.promise=Math.max(o.promise,promiseFor(s.now,ready));
    return o.promise;
  }
  // Delivery apps let a store stop taking orders for a while when it is swamped. While paused,
  // peak-time delivery orders are turned away (counted in pause.blocked); hall and takeout
  // still come in.
  const deliveryPaused=s=>!!s.pause&&s.now<s.pause.until;
  function pauseDelivery(s,minutes=10){
    if(!Number.isInteger(minutes)||minutes<1||minutes>60)throw Error("1~60분 사이로 멈출 수 있어요.");
    s.pause={until:s.now+minutes,blocked:0};
    return s.pause.until;
  }
  const resumeDelivery=s=>{delete s.pause;};
  // The 준비시간 to set in the delivery app now: the promise a one-menu delivery order would
  // get if it came in this minute, rounded up to 5 minutes. Kitchen time only (no driving).
  const deliveryWait=(s,policy="pickup")=>Math.ceil((promiseFor(s.now,quoteItems(s,{tteok:1},"delivery",policy))-s.now)/5)*5;
  const api={phase,register,request,quoteRequest,quoteItems,promiseFor,PROMISE_MARGIN,PROMISE_MIN_MARGIN,extendPromise,deliveryPaused,pauseDelivery,resumeDelivery,deliveryWait,acceptRequest,rejectRequest,acceptAll,changeRequestMinutes,migrate,action,tableOrders,payTable,CHANNELS,TABLES,PRICES,total};
  if(typeof module==="object")module.exports=api;else root.KitchenOrders=api;
})(globalThis);
