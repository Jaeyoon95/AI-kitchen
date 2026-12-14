// Virtual peak sessions through the real engine (web/dist/engine.js, orders.js).
// Each accepted order is written with what was known when it came in, the engine's own
// food-ready prediction, and the food-ready time it actually got in the simulation.
// The simulated kitchen has things the engine does not model: cook time varies, and a cook
// looking after many burners at once is slower (to start, stir and tap 완료).
// The settings cover what the model may be used for: 1-6 burners, 1-3 microwaves,
// 1-4 cooks and 1-3 packers. kitchen-ml.js falls back to the plan outside these.
// Usage (from the repository root): node kitchen_ml/simulate.cjs [sessions] [out.jsonl]
const path=require("path"),fs=require("fs");
const DIST=path.join(__dirname,"..","web","dist");
const SESSIONS=Number(process.argv[2]||400),OUT=process.argv[3]||path.join(__dirname,"output","orders.jsonl");
fs.mkdirSync(path.dirname(OUT),{recursive:true});
const K=require(path.join(DIST,"engine.js")),O=require(path.join(DIST,"orders.js"));
const MENUS=[{tteok:1,side:1},{tteok:2,side:1},{tteok:1,soup:1},{tteok:1},{soup:2},{tteok:2,side:2},{soup:1,side:1}];
const BASE={tteok:15,soup:10,side:3};

function rng(seed){let x=seed>>>0||1;return ()=>{x^=x<<13;x>>>=0;x^=x>>17;x^=x<<5;x>>>=0;return x/4294967296;};}
const normal=r=>{let u=0,v=0;while(!u)u=r();v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
function poisson(r,l){let n=0,p=Math.exp(-l),s=p;const u=r();while(u>s&&n<12){n++;p*=l/n;s+=p;}return n;}
const pick=(r,a)=>a[Math.floor(r()*a.length)];

const out=fs.createWriteStream(OUT);
let total=0;
for(let id=0;id<SESSIONS;id++){
  const r=rng(1000+id*7919);
  const cap={burner:pick(r,[1,2,3,4,4,5,6]),wave:pick(r,[1,2,2,3])},staff={cook:pick(r,[1,1,2,2,3,4]),pack:pick(r,[1,1,2,3])};
  const load=0.55+r()*0.5; // share of burner capacity the orders ask for
  const s=K.fresh();s.orders=[];K.configure(s,cap,staff);
  const avgBurner=MENUS.reduce((a,m)=>a+(m.tteok||0)*15+(m.soup||0)*10,0)/MENUS.length;
  const rate=load*cap.burner/avgBurner;
  const ends=new Map(),arrivals=[],records=new Map();
  const sample=t=>{ // actual minutes this task will take, fixed when it starts
    const act=K.all(s).filter(x=>x.started!==null&&x.finished===null);
    if(t.res==="burner"){
      const perCook=act.filter(x=>x.res==="burner").length/staff.cook;
      const k=K.menuKey(t);
      return Math.max(BASE[k]-2,Math.round(BASE[k]+normal(r)*0.9+0.8*Math.max(0,perCook-2)+(r()<0.25?1:0)));
    }
    if(t.res==="wave"){const busy=act.filter(x=>x.res!=="burner").length/staff.pack;return Math.max(2,Math.round(3+normal(r)*0.4+0.5*Math.max(0,busy-1.5)));}
    const busy=act.filter(x=>x.res==="bench").length/staff.pack;return Math.max(1,Math.round(2+normal(r)*0.4+0.7*Math.max(0,busy-1)));
  };
  const OPEN=150;
  for(let m=0;m<OPEN+120;m++){
    if(m)s.now++;
    // finish what is actually done
    for(const t of K.all(s))if(t.started!==null&&t.finished===null&&s.now>=ends.get(t.id))K.finish(s,t.id);
    // new orders
    if(m<OPEN){
      const n=m===0?Math.min(4,cap.burner):poisson(r,rate);
      for(let i=0;i<n;i++){
        const items={...pick(r,MENUS)};
        const before=K.all(s);
        const f={
          queueBurner:before.filter(x=>x.res==="burner"&&x.started===null).length,
          activeBurner:before.filter(x=>x.res==="burner"&&x.started!==null&&x.finished===null).length,
          queueWave:before.filter(x=>x.res==="wave"&&x.finished===null).length,
          recent10:arrivals.filter(a=>a>s.now-10).length};
        const o=O.register(s,{items,channel:"takeout",table:null});
        const sched=K.summary(s,o,K.plan(s)).cook-s.now;
        arrivals.push(s.now);
        records.set(o.id,{session:id,orderId:o.id,accepted:s.now,
          tteok:items.tteok||0,soup:items.soup||0,side:items.side||0,
          burners:cap.burner,waves:cap.wave,cooks:staff.cook,packers:staff.pack,load:+load.toFixed(3),
          ...f,basic:Math.max(...Object.entries(items).map(([k,v])=>v?BASE[k]:0)),sched});
      }
    }
    // the AI starts burners and packing; sides start when the plan says so
    const fresh=K.all(s).filter(t=>t.started===null);
    K.startAvailable(s,"pickup",t=>t.res!=="wave");
    const p=K.plan(s);
    for(const t of K.all(s))if(t.res==="wave"&&t.started===null&&p.timeline[t.id]?.start===s.now){try{K.start(s,t.id);}catch{}}
    for(const t of fresh)if(t.started!==null&&!ends.has(t.id))ends.set(t.id,t.started+sample(t));
    if(m>=OPEN&&K.all(s).every(t=>t.finished!==null))break;
  }
  for(const o of s.orders){
    const rec=records.get(o.id);if(!rec)continue;
    const meals=o.tasks.filter(t=>t.res!=="bench");
    if(meals.some(t=>t.finished===null))continue;
    rec.actual=Math.max(...meals.map(t=>t.finished))-rec.accepted;
    out.write(JSON.stringify(rec)+"\n");total++;
  }
}
out.end(()=>console.log("orders",total,"sessions",SESSIONS));
