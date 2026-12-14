((root)=>{
"use strict";
// 주방 배치: the burners and microwaves drawn as equipment, with the menu the AI put on each
// one, how far it has cooked, and what it will put there next. A timeline below shows the
// whole plan, so staff can see how the AI is placing the orders.
const UI=root.KitchenUI;
const {K,P,esc,label,btn}=UI;
const WINDOW=40; // minutes shown on the timeline
const SHORT={side:"사이드"};

const taskName=(s,t)=>UI.taskName(K.findOrder(s,t.order),t,SHORT)??t.label;
// One color per order, so a side on the microwave can be matched with its main on a burner.
// Hues stay between yellow and purple: red is kept for late work.
const hue=id=>40+(id*47)%280;
const tint=(id,extra="")=>'style="--h:'+hue(id)+';'+extra+'"';

// Puts every running and planned task on a numbered lane (화구 1, 2, ...). Running tasks keep
// the equipment number they have; a planned task takes the first lane that is free when it
// starts. The engine never plans more tasks at once than there is equipment. Packing has no
// count, so it gets as many lanes as orders are packed at the same time (at least one).
function lanes(s,p,res){
  const count=s.cap[res],fixed=Number.isInteger(count);
  const lane=()=>({until:-Infinity,items:[]}),out=Array.from({length:fixed?count:1},lane);
  const open=K.all(s).filter(t=>t.res===res&&t.finished===null&&p.timeline[t.id]);
  const place=(lane,t)=>{const x=p.timeline[t.id];lane.items.push({task:t,start:x.start,end:x.end,running:t.started!==null});lane.until=Math.max(lane.until,x.end);};
  const free=start=>out.find(l=>l.until<=start)??(fixed?out.reduce((a,b)=>b.until<a.until?b:a):out[out.push(lane())-1]);
  const running=open.filter(t=>t.started!==null);
  if(fixed)for(const t of running)place(out[Math.min(count,Math.max(1,t.station??1))-1],t);
  const rest=(fixed?open.filter(t=>t.started===null):open).sort((a,b)=>p.timeline[a.id].start-p.timeline[b.id].start||(a.id<b.id?-1:1));
  for(const t of rest)place(free(p.timeline[t.id].start),t);
  for(const lane of out)lane.items.sort((a,b)=>a.start-b.start);
  return out;
}

function nextUp(s,items){
  const next=items.filter(x=>!x.running).slice(0,2);
  if(!next.length)return '<p class="eq-next muted">다음 배치 없음</p>';
  return '<ol class="eq-next">'+next.map(x=>'<li '+tint(x.task.order)+'><time>'+K.clock(x.start)+'</time> #'+x.task.order+' '+esc(taskName(s,x.task))+'</li>').join("")+'</ol>';
}
function progressOf(s,x){
  const total=Math.max(1,x.end-x.start),left=x.task.started+K.taskDuration(s,x.task)-s.now;
  return {pct:Math.min(100,Math.max(0,Math.round((s.now-x.start)/total*100))),left};
}
function leftText(left){return left>0?left+"분 남음":left===0?"지금 완료":(-left)+"분 지남";}
// Buttons on the equipment itself: 완료 for what is on it, 시작 when its next menu's turn has come
// (with AI mode off nothing starts by itself; sides always start by hand).
const finishBtn=(t,text,left)=>btn(text,"eqFinish",t.id,left<=0?"primary eq-btn":"eq-btn","check");
const startBtn=(s,lane,i)=>{
  const first=lane.items[0];
  return first&&first.start<=s.now?btn("#"+first.task.order+" "+taskName(s,first.task)+" 조리 시작","eqStart",first.task.id+"|"+(i+1),"primary eq-btn"):"";
};

function burner(s,lane,i){
  const cur=lane.items.find(x=>x.running);
  const head='<p class="eq-name">화구 '+(i+1)+'</p>';
  if(!cur)return '<article class="eq stove idle">'+head+'<div class="ring" style="--p:0"><div class="pan"><span>비어 있음</span></div></div>'+
    '<p class="eq-state muted">'+(!lane.items.length?"대기 메뉴 없음":lane.items[0].start<=s.now?"지금 올리기 · 올렸으면 ‘조리 시작’":K.clock(lane.items[0].start)+" 배치 예정")+'</p>'+
    startBtn(s,lane,i)+nextUp(s,lane.items)+'</article>';
  const o=K.findOrder(s,cur.task.order),{pct,left}=progressOf(s,cur);
  return '<article class="eq stove '+(left<0?"late":left===0?"due":"on")+'" '+tint(o.id)+'>'+head+
    '<div class="ring" style="--p:'+pct+'"><div class="pan"><b>#'+o.id+'</b><span>'+esc(taskName(s,cur.task))+'</span></div></div>'+
    '<p class="eq-state"><strong>'+leftText(left)+'</strong> · '+esc(label(o))+'</p>'+finishBtn(cur.task,"조리 완료",left)+nextUp(s,lane.items)+'</article>';
}
function microwave(s,lane,i){
  const cur=lane.items.find(x=>x.running);
  const head='<p class="eq-name">전자레인지 '+(i+1)+'</p>';
  if(!cur)return '<article class="eq oven idle">'+head+'<div class="oven-box"><div class="oven-window"><span>비어 있음</span></div><i></i></div>'+
    '<p class="eq-state muted">'+(!lane.items.length?"대기 사이드 없음":lane.items[0].start<=s.now?"지금 넣기 · ‘조리 시작’ 대기":
      K.clock(lane.items[0].start)+" 시작 예정 · 메인보다 "+K.SIDE_LEAD+"분 먼저 끝나게")+'</p>'+startBtn(s,lane,i)+nextUp(s,lane.items)+'</article>';
  const o=K.findOrder(s,cur.task.order),{pct,left}=progressOf(s,cur);
  return '<article class="eq oven '+(left<0?"late":left===0?"due":"on")+'" '+tint(o.id)+'>'+head+
    '<div class="oven-box"><div class="oven-window"><b>#'+o.id+'</b><span>'+esc(taskName(s,cur.task))+'</span></div><i></i></div>'+
    '<div class="eq-bar"><span style="width:'+pct+'%"></span></div>'+
    '<p class="eq-state"><strong>'+leftText(left)+'</strong> · '+esc(label(o))+'</p>'+finishBtn(cur.task,"데우기 완료",left)+nextUp(s,lane.items)+'</article>';
}

function timeline(s,p,rows){
  const from=s.now,to=s.now+WINDOW,late=new Set(s.orders.filter(o=>o.handoff===null&&K.summary(s,o,p).late>0).map(o=>o.id));
  const pos=v=>Math.min(100,Math.max(0,(v-from)/WINDOW*100));
  const ticks=Array.from({length:WINDOW/10+1},(_,i)=>from+i*10);
  const block=x=>{
    if(x.end<=from||x.start>=to)return "";
    const left=pos(x.start),width=Math.max(1.5,pos(x.end)-left);
    const title='#'+x.task.order+' '+taskName(s,x.task)+' · '+K.clock(x.start)+'~'+K.clock(x.end)+(x.running?" 진행 중":" 예정");
    return '<span class="tl-block'+(x.running?" running":"")+(late.has(x.task.order)?" late":"")+'" '+tint(x.task.order,"left:"+left.toFixed(2)+"%;width:"+width.toFixed(2)+"%")+
      ' title="'+esc(title)+'"><b>#'+x.task.order+'</b> '+esc(taskName(s,x.task))+'</span>';
  };
  return '<section class="panel tl" aria-label="앞으로 '+WINDOW+'분 배치 계획"><div class="tl-head"><h2>앞으로 '+WINDOW+'분 배치 계획</h2>'+
    '<p class="tl-legend"><span class="lg running">진행 중</span><span class="lg">예정</span><span class="lg late">약속보다 늦어질 주문</span></p></div>'+
    '<div class="tl-scroll"><div class="tl-grid">'+
    '<div class="tl-row tl-axis"><span class="tl-label"></span><div class="tl-track">'+ticks.map(t=>'<time style="left:'+pos(t)+'%">'+(t===from?"지금":K.clock(t))+'</time>').join("")+'</div></div>'+
    rows.map(([name,lane])=>'<div class="tl-row"><span class="tl-label">'+esc(name)+'</span><div class="tl-track">'+lane.items.map(block).join("")+'</div></div>').join("")+
    '</div></div></section>';
}

UI.kitchen=({s,aiMode,policy},p)=>{
  const burners=lanes(s,p,"burner"),waves=lanes(s,p,"wave"),benches=lanes(s,p,"bench");
  const running=res=>K.all(s).filter(t=>t.res===res&&t.started!==null&&t.finished===null).length;
  const waiting=K.all(s).filter(t=>t.res==="burner"&&t.started===null).length;
  const sides=K.all(s).filter(t=>t.res==="wave"&&t.started===null).length;
  return (aiMode?UI.aiTabs("kitchen",s):"")+
    '<div class="pagehead"><div><h1>주방 배치</h1><p>AI가 화구와 전자레인지에 메뉴를 어떻게 올리고 있는지 보여줘요. 장비마다 바로 ‘시작’과 ‘완료’를 누를 수 있어요.</p></div></div>'+
    '<div class="eq-stats"><span><b>화구</b> '+running("burner")+' / '+s.cap.burner+' 사용</span><span><b>전자레인지</b> '+running("wave")+' / '+s.cap.wave+' 사용</span>'+
    '<span>화구 대기 메뉴 '+waiting+'개</span><span>대기 사이드 '+sides+'개</span></div>'+
    '<p class="eq-rule">배치 규칙 · '+(policy==="fifo"?"먼저 들어온 주문부터":"약속시간이 빠른 주문부터")+' 빈 화구에 올림 · 화구 1개에 메뉴 1개('+K.MENU.tteok.name+' '+K.menuMinutes(s,"tteok")+'분, '+K.MENU.soup.name+' '+K.menuMinutes(s,"soup")+'분) · 사이드는 1개에 전자레인지 1대('+K.menuMinutes(s,"side")+'분), 메인이 끝나기 '+K.SIDE_LEAD+'분 전에 나오도록 시작 · 메뉴가 다 끝나면 몇 건이든 바로 포장 · 같은 주문은 같은 색</p>'+
    '<h2 class="eq-title">화구</h2><div class="eq-row">'+burners.map((l,i)=>burner(s,l,i)).join("")+'</div>'+
    '<h2 class="eq-title">전자레인지</h2><div class="eq-row">'+waves.map((l,i)=>microwave(s,l,i)).join("")+'</div>'+
    timeline(s,p,[...burners.map((l,i)=>["화구 "+(i+1),l]),...waves.map((l,i)=>["전자레인지 "+(i+1),l]),...benches.map((l,i)=>["포장"+(benches.length>1?" "+(i+1):""),l])]);
};
})(globalThis);
