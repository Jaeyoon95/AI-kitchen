((root)=>{
  "use strict";
  const K=typeof module==="object"?require("./engine.js"):root.Kitchen;
  const {routeDefault}=typeof module==="object"?require("./delivery.js"):root.KitchenDelivery;
  const {register,request,action,phase,TABLES,deliveryPaused}=typeof module==="object"?require("./orders.js"):root.KitchenOrders;
  // Real milliseconds per store minute during the peak demo (1.5 s: an order about every 9 s).
  const RUSH_TICK_MS=1500;
  const RUSH_BOARD_LIMIT=24;
  const MENUS=[
    {tteok:1,side:1},{tteok:2,side:1},{tteok:1,soup:1},{tteok:1},{soup:2},{tteok:2,side:2},{soup:1,side:1}
  ];
  function seed(){
    const s=K.fresh();
    // Demo store: a peak-sized kitchen, so peak orders arrive about every 9 seconds.
    s.cap={burner:4,wave:2};s.staff={cook:2,pack:1};
    // Every promise is the AI's prediction at the moment the order came in.
    const order=(items,channel,table,route=routeDefault())=>{
      const o=register(s,{items,channel,table,route});
      o.simulation={pickupLag:2,travelDelta:3,tableStay:22,seed:true};
      return o;
    };
    s.now=1056;
    const a=order({tteok:1},"delivery",null);
    K.start(s,a.id+"-tteok");
    // Example history: finished by the demo, so it is not learned from.
    s.now+=8;K.finish(s,a.id+"-tteok","all",true);K.start(s,a.id+"-seal");
    s.now+=2;K.finish(s,a.id+"-seal","all",true);action(s,a,"handoff");
    const b=order({soup:1},"hall",2);
    K.start(s,b.id+"-soup");
    s.now+=6;K.finish(s,b.id+"-soup","all",true);K.start(s,b.id+"-seal");
    s.now+=1;K.finish(s,b.id+"-seal","all",true);
    s.now=1077;
    const c=order({tteok:1},"delivery",null,{km:3.1,traffic:1,rain:0,stops:1});K.start(s,c.id+"-tteok");
    s.now=1080;
    order({tteok:2,side:1},"delivery",null,{km:4.3,traffic:2,rain:0,stops:1});
    order({soup:1},"hall",5);
    return s;
  }
  const newRush=()=>({ticks:0,received:0,submitted:0,waiting:0,lastIds:[]});
  const randInt=(random,min,max)=>min+Math.floor(random()*(max-min+1));
  // accept=false: the order arrives as a request that staff accept on the board (AI mode off).
  function makeRushOrder(s,random,accept,policy){
    const occupied=new Set(s.orders.filter(o=>o.channel==="hall"&&phase(o)!=="done").map(o=>o.table));
    const free=TABLES.filter(table=>!occupied.has(table));
    // About 29% eat in (when a table is free), 18% takeout, the rest delivery.
    const pick=random(),hall=pick<.29&&free.length>0,takeout=!hall&&pick>=.29&&pick<.47;
    // Delivery intake is paused: this customer could not order through the app.
    if(!hall&&!takeout&&deliveryPaused(s)){s.pause.blocked=(s.pause.blocked??0)+1;return null;}
    // No target in minutes: the AI sets each promise from its prediction.
    const o=(accept?register:request)(s,{
      items:MENUS[randInt(random,0,MENUS.length-1)],
      channel:hall?"hall":takeout?"takeout":"delivery",
      table:hall?free[randInt(random,0,free.length-1)]:null,
      route:hall||takeout?null:{
        km:randInt(random,12,55)/10,
        traffic:random()<.7?2:1,
        rain:0,
        stops:random()<.23?1:0
      }
    },...(accept?[null,policy]:[]));
    o.simulation={pickupLag:randInt(random,1,5),travelDelta:randInt(random,-2,6),tableStay:randInt(random,18,35)};
    return o.id;
  }
  // Orders per store minute so the burners stay about this busy on average. More than the
  // burners can cook makes every promise longer and longer, however good the prediction is.
  const RUSH_LOAD=0.85;
  const burnerMinutes=items=>Object.entries(items).reduce((sum,[key,n])=>sum+(K.MENU[key].res==="burner"?K.MENU[key].base*n:0),0);
  const AVERAGE_BURNER_MINUTES=MENUS.reduce((sum,items)=>sum+burnerMinutes(items),0)/MENUS.length;
  const rushRate=s=>RUSH_LOAD*s.cap.burner/AVERAGE_BURNER_MINUTES;
  // Poisson arrivals: some minutes bring none, some bring two or three at once.
  function arrivals(rate,random){
    let n=0,p=Math.exp(-rate),sum=p;
    const u=random();
    while(u>sum&&n<10){n++;p*=rate/n;sum+=p;}
    return n;
  }
  function receiveRush(s,rush,amount,random,accept=true,policy="pickup"){
    rush.received+=amount;
    rush.waiting+=amount;
    const available=Math.max(0,RUSH_BOARD_LIMIT-K.pendingOrders(s).length-(s.requests?.length??0));
    const count=Math.min(available,rush.waiting,5);
    if(count)rush.lastIds=Array.from({length:count},()=>makeRushOrder(s,random,accept,policy)).filter(id=>id!==null);
    rush.waiting-=count;
    rush.submitted+=count;
  }
  function finishSimulatedWork(s,operator,confirmInStore){
    const orders=s.orders.filter(o=>o.simulation&&phase(o)!=="done");
    for(const o of orders){
      if(!confirmInStore)for(const t of o.tasks){
        if(t.started!==null&&t.finished===null&&t.worker!==operator&&t.started+K.taskDuration(s,t)<=s.now)K.finish(s,t.id,"all",true);
      }
      const stage=phase(o);
      if(!confirmInStore&&stage==="ready"&&K.handoffWorker(s,o)!==operator){
        const ready=Math.max(...o.tasks.map(t=>t.finished));
        if(s.now>=ready+(o.channel==="hall"?1:o.simulation.pickupLag))action(s,o,"handoff");
      }else if(stage==="served"&&s.now>=o.handoff+o.simulation.tableStay)action(s,o,"close");
      else if(stage==="enroute"&&s.now>=o.handoff+Math.max(1,Math.ceil(o.eta?.minutes??18)+o.simulation.travelDelta))
        action(s,o,"delivered");
    }
  }
  function stepRush(s,rush,{automatic=false,confirmInStore=false,operator="all",policy="pickup",initial=false,random=Math.random,accept=true}={}){
    // The first orders arrive together: one per burner, up to four.
    if(initial){receiveRush(s,rush,Math.min(4,s.cap.burner),random,accept,policy);return;}
    s.now++;
    rush.ticks++;
    if(automatic||confirmInStore)finishSimulatedWork(s,operator,confirmInStore);
    const count=arrivals(rushRate(s),random);
    receiveRush(s,rush,count,random,accept,policy);
    if(automatic){
      const simulated=new Set(s.orders.filter(o=>o.simulation&&o.handoff===null).map(o=>o.id));
      K.startAvailable(s,policy,(t,worker)=>simulated.has(t.order)&&worker!==operator);
    }
  }
  const api={seed,newRush,stepRush,rushRate,RUSH_TICK_MS,RUSH_LOAD};
  if(typeof module==="object")module.exports=api;else root.KitchenDemo=api;
})(globalThis);
