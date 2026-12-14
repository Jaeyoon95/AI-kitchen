((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,btn,esc,label,svg}=UI;
// A tap on a card that just appeared or moved under the finger is ignored for this long.
const TAP_GUARD_MS=800;

function taskTitle(order,task){
  return UI.taskName(order,task)??UI.menuNames(order);
}
// Where a task stands on the clock. Cooking and microwave run by themselves until the
// expected time; packing is done by hand, so it is always the packer's current job.
function clockState(s,task){
  const total=K.taskDuration(s,task),end=task.started+total,left=end-s.now;
  return {total,end,left,progress:Math.min(100,Math.round((s.now-task.started)/total*100))};
}
const strip=(tone,text)=>'<p class="ai-do '+tone+'">'+esc(text)+'</p>';
// alt: a second, quieter button, e.g. 아까 끝났어요 on a card whose time ran out a while ago.
function card({key,order,place,title,meta,state,instruction,detail,progress,action,id,button,alt}){
  return '<article class="ai-task '+state+'" data-key="'+esc(key)+'"><div class="ai-task-body">'+
    strip(state,instruction)+
    '<h2><b class="ai-order">#'+order.id+'</b> '+esc(title)+'</h2>'+
    '<p class="ai-task-head"><span>'+esc(label(order))+'</span>'+(place?'<span class="ai-place">'+esc(place)+'</span>':'')+(meta?'<span>'+esc(meta)+'</span>':'')+'</p>'+
    (order.note?'<p class="ai-task-note">요청 · '+esc(order.note)+'</p>':'')+
    (progress==null?'':'<div class="ai-progress" aria-hidden="true"><span style="width:'+progress+'%"></span></div>')+
    '<p class="ai-task-time">'+esc(detail)+'</p></div>'+
    '<div class="ai-btns">'+btn(button,action,id,state==="wait"?"ai-btn":"primary ai-btn","check")+
    (alt?btn(alt[0],alt[1],alt[2],"subtle ai-btn ai-alt"):"")+'</div></article>';
}
// Sort order of the right column: overdue, due now, still running.
const urgency=c=>({late:0,now:1,wait:2})[c.state]??3;
const emptySlot=(key,place,text)=>'<article class="ai-task ai-slot-empty" data-key="'+esc(key)+'"><div class="ai-task-body">'+
  '<p class="ai-task-head"><span class="ai-place">'+esc(place)+'</span><span>비어 있음</span></p><p class="ai-task-time">'+esc(text)+'</p></div></article>';

function timedCard(s,order,task,place,verb,doneVerb){
  const c=clockState(s,task),title=taskTitle(order,task);
  const base={key:task.id,order,place,title,action:"finish",id:task.id,button:doneVerb,end:c.end};
  if(c.left>0)return {...base,state:"wait",instruction:verb+" 중 · "+c.left+"분 남음",
    detail:K.clock(c.end)+" 완료 예상 · 끝나면 눌러주세요",progress:c.progress};
  // Well past its time, it may have been done a while ago with nobody tapping: staff say so
  // here, and that tap is kept out of learning (petLateTap). The pet no longer asks it.
  if(-c.left>=UI.PET.FORGOT_MIN)return {...base,state:"late",instruction:verb+" "+(-c.left)+"분 지남 · 바로 확인",
    detail:"아까 끝났는데 못 눌렀으면 ‘아까 끝났어요’",progress:100,alt:["아까 끝났어요","petLateTap",task.id]};
  return {...base,state:c.left===0?"now":"late",instruction:c.left===0?"지금 · "+verb+" 끝 확인":verb+" "+(-c.left)+"분 지남 · 바로 확인",
    detail:"다 됐으면 ‘"+doneVerb+"’를 누르세요",progress:100};
}
function packCard(s,order,task){
  if(task.res==="wave")return timedCard(s,order,task,"전자레인지","전자레인지","데우기 완료");
  const c=clockState(s,task),hall=order.channel==="hall";
  const doneVerb=hall?"상차림 완료":"포장 완료";
  return {key:task.id,order,title:UI.menuNames(order),place:K.RES.bench,action:"finish",id:task.id,button:doneVerb,
    state:c.left<0?"late":"now",instruction:(c.left<0?(-c.left)+"분 지남 · ":"지금 · ")+(hall?"테이블 "+order.table+"번 상차림":"포장하기"),
    detail:"다 했으면 ‘"+doneVerb+"’를 누르세요",progress:null};
}
// A side whose turn has come: staff put it in the microwave and tap 조리 시작.
function sideStartCard(s,order,task){
  return {key:task.id,order,title:taskTitle(order,task),place:"전자레인지",action:"start",id:task.id,button:"조리 시작",
    state:"now",instruction:"지금 · 전자레인지에 넣기",detail:"넣었으면 ‘조리 시작’을 누르세요 · "+K.menuMinutes(s,"side")+"분",progress:null};
}
function handoffCard(s,order){
  const readyAt=Math.max(...order.tasks.map(t=>t.finished)),hall=order.channel==="hall",wait=s.now-readyAt;
  const to=hall?"테이블 "+order.table+"번에 서빙":order.channel==="takeout"?"포장 손님에게 전달":"기사에게 전달";
  return {key:"handoff-"+order.id,order,title:UI.menuNames(order),action:"handoff",id:order.id,
    button:hall?"서빙 완료":"전달 완료",state:wait>=5?"late":"now",
    instruction:(wait>=5?wait+"분 대기 · ":"지금 · ")+to,
    detail:K.clock(readyAt)+"에 준비 완료",progress:null};
}

// Small order tickets under the work cards: every order still in the kitchen, oldest first,
// with each menu's state, so staff can see at a glance what is done and what still waits.
function ticketLine(order,task){
  const name=UI.taskName(order,task)??task.label;
  const [state,text]=task.finished!==null?["done","완료"]:
    task.started===null?["todo","대기"]:
    ["doing",task.res==="burner"?"화구 "+(task.station??"")+" 조리 중":task.res==="wave"?"데우는 중":(order.channel==="hall"?"상차림 중":"포장 중")];
  return '<li class="'+state+'"><span>'+esc(name)+'</span><em>'+esc(text)+'</em></li>';
}
function ticket(s,order){
  // cooking: something of this order is on a burner, in the microwave or being packed right now.
  // Late still wins the top edge, but its running lines stay green.
  const ready=P.phase(order)==="ready",late=!ready&&s.now>order.promise;
  const cooking=!ready&&order.tasks.some(t=>t.started!==null&&t.finished===null);
  return '<li class="ai-ticket'+(ready?" ready":late?" late":cooking?" cooking":"")+'"><p class="ai-ticket-head"><b>#'+order.id+'</b><span>'+esc(label(order))+'</span>'+
    '<span class="ai-ticket-due">'+(ready?esc(UI.readyLabel(order)):"약속 "+K.clock(order.promise))+'</span></p>'+
    // Container prep was removed; orders saved before that may still carry a finished prep step.
    '<ul>'+order.tasks.filter(t=>!t.id.endsWith("-prep")).map(t=>ticketLine(order,t)).join("")+'</ul>'+
    (order.note?'<p class="ai-ticket-note">'+esc(order.note)+'</p>':'')+'</li>';
}
// folded: the bar shrinks to its title line (with any late orders) so the work cards get the room.
function tickets(s,folded){
  const open=s.orders.filter(o=>o.handoff===null).sort((a,b)=>a.accepted-b.accepted||a.id-b.id);
  const late=open.filter(o=>P.phase(o)!=="ready"&&s.now>o.promise).length;
  // The row stays the same element between refreshes (only its contents are replaced),
  // so a row the staff has slid sideways keeps its position.
  return '<section class="ai-tickets'+(folded?" folded":"")+'" aria-labelledby="ai-tickets-title"><div class="ai-tickets-head" data-patch-tickets-head>'+
    '<h2 id="ai-tickets-title" class="ai-col-title">주문표 · 진행 중 '+open.length+'건'+
    (folded&&late?' <span class="ai-col-alert">늦음 '+late+'건</span>':'')+
    (!folded&&open.length>1?' <small>옆으로 밀어서 보기</small>':'')+'</h2>'+
    '<button type="button" class="ai-fold" data-do="ticketsFold" data-v="" aria-expanded="'+!folded+'" aria-controls="ai-ticket-row">'+
    (folded?svg("up")+"주문표 올리기":svg("down")+"주문표 내리기")+'</button></div>'+
    '<ol id="ai-ticket-row" class="ai-ticket-row" tabindex="0" aria-label="진행 중인 주문표" data-patch-tickets>'+
    (open.length?open.map(o=>ticket(s,o)).join(""):'<li class="ai-ticket-empty">진행 중인 주문이 없어요.</li>')+'</ol></section>';
}

// In AI mode the side menu is hidden, so these tabs switch between the work cards and the
// 주방 배치 view (how the AI is placing menus on the equipment).
// The AI screen does not know when hall guests leave, so 홀 테이블 is one tap away: staff take
// payment there and come back. The tab shows how many tables are eating (ready to pay).
const eatingTables=s=>P.TABLES.filter(n=>{const open=P.tableOrders(s,n);return open.length&&open.every(o=>P.phase(o)==="served");}).length;
UI.aiTabs=(current,s)=>{
  const eating=s?eatingTables(s):0;
  return '<nav class="ai-tabs" aria-label="AI 화면">'+
    [["ai","지금 할 일"],["kitchen","AI 주방 배치 보기"],["hall","홀 테이블 · 결제"+(eating?' <b class="ai-tab-count">'+eating+'</b>':'')]].map(([v,name])=>
      '<button type="button" class="ai-tab" data-do="nav" data-v="'+v+'"'+(v===current?' aria-current="page"':'')+'>'+name+'</button>').join("")+'</nav>';
};
UI.eatingTables=eatingTables;
UI.ai=({s,aiActivity,ticketsFolded=false},plan)=>{
  const active=K.workQueue(s,plan,"all").now.filter(task=>task.started!==null);
  const waiting=K.all(s).filter(t=>t.res==="burner"&&t.started===null).length;
  // Burners: one card per burner, always in burner order like the stove itself, so a card
  // never moves under a finger. A menu whose time is up shows it by colour, not by moving.
  const burners=Array.from({length:s.cap.burner},(_,i)=>{
    const task=active.find(t=>t.res==="burner"&&t.station===i+1);
    if(!task)return {slot:i,html:emptySlot("burner-"+(i+1),"화구 "+(i+1),waiting?"곧 다음 메뉴를 배정합니다.":"대기 중인 메뉴가 없습니다.")};
    return {slot:i,...timedCard(s,K.findOrder(s,task.order),task,"화구 "+(i+1),"조리","조리 완료")};
  });
  // Microwave, packing and handoff: work that is due comes first (oldest on top), then the
  // microwave sides that are still heating.
  const right=[
    ...active.filter(t=>t.res!=="burner").map(task=>({at:task.started,...packCard(s,K.findOrder(s,task.order),task)})),
    ...K.all(s).filter(t=>t.res==="wave"&&t.started===null&&plan.timeline[t.id]?.start===s.now)
      .map(task=>({at:s.now,...sideStartCard(s,K.findOrder(s,task.order),task)})),
    ...s.orders.filter(order=>P.phase(order)==="ready").map(order=>({at:Math.max(...order.tasks.map(t=>t.finished)),...handoffCard(s,order)}))
  ].sort((a,b)=>urgency(a)-urgency(b)||a.at-b.at);
  const cards=[...burners,...right].filter(c=>c.state);
  const due=cards.filter(c=>c.state!=="wait").length,cooking=cards.length-due;
  // Orders whose food (mains and sides) is all done but whose packing has not started yet.
  const packWaiting=s.orders.filter(o=>o.handoff===null&&o.tasks.some(t=>t.res==="bench"&&t.started===null)&&
    o.tasks.every(t=>t.res==="bench"||t.finished!==null)).length;
  const used=active.filter(t=>t.res==="burner").length,heating=active.filter(t=>t.res==="wave").length;
  const html=c=>c.html??card(c);
  const column=(id,title,extra,body)=>'<section class="ai-col" aria-labelledby="ai-col-'+id+'"><h2 id="ai-col-'+id+'" class="ai-col-title" data-patch-'+id+'>'+title+extra+'</h2><div class="ai-tasks" data-list="'+id+'">'+body+'</div></section>';
  return '<div class="ai-work">'+UI.aiTabs("ai",s)+'<div class="ai-overview" data-patch>'+
    '<h1 class="ai-count'+(due?" has-due":"")+'">지금 할 일 <span>'+due+'</span></h1>'+
    '<p class="ai-stats"><span class="ai-live"><i aria-hidden="true"></i>AI 자동 배정 중</span><span>조리 중 '+cooking+'</span><span>화구 '+used+' / '+s.cap.burner+'</span><span>전자레인지 '+heating+' / '+s.cap.wave+'</span>'+(waiting?'<span>화구 대기 메뉴 '+waiting+'개</span>':'')+(P.deliveryPaused(s)?'<span class="ai-paused">배달 주문 멈춤 · '+(s.pause.until-s.now)+'분 남음</span>':'')+'</p>'+
    '<p class="ai-activity" role="status">'+esc(aiActivity)+'</p></div>'+
    '<div class="ai-columns">'+
    column("cook","조리 · 화구","",burners.map(html).join(""))+
    column("pack","준비 · 포장 · 인계",packWaiting?' <span class="ai-col-alert">조리 끝, 포장 대기 '+packWaiting+'건</span>':"",
      right.length?right.map(html).join(""):'<p class="ai-empty" data-key="empty">지금 포장하거나 전달할 주문이 없어요.</p>')+
    '</div>'+tickets(s,ticketsFolded)+'</div>';
};

// Update the AI screen in place: a card keeps its element and button while it is the same
// task, so a tap that spans a background refresh is not lost. Cards that appear or move
// under the finger are briefly protected from a second tap.
function reconcile(list,next,now){
  const old=new Map([...list.children].map((el,i)=>[el.dataset.key,{el,i}]));
  const target=el=>[...el.querySelectorAll("button")].map(b=>b.dataset.do+":"+b.dataset.v).join("|");
  const items=[...next.children].map((el,i)=>{
    const cur=old.get(el.dataset.key);
    if(!cur||target(cur.el)!==target(el)){el.dataset.born=now;return el;}
    old.delete(el.dataset.key);
    const body=cur.el.querySelector(".ai-task-body"),nextBody=el.querySelector(".ai-task-body");
    if(body&&nextBody&&body.innerHTML!==nextBody.innerHTML)body.innerHTML=nextBody.innerHTML;
    const nextButtons=[...el.querySelectorAll("button")];
    [...cur.el.querySelectorAll("button")].forEach((button,i)=>{
      const nextButton=nextButtons[i];
      if(button.className!==nextButton.className)button.className=nextButton.className;
      if(button.innerHTML!==nextButton.innerHTML)button.innerHTML=nextButton.innerHTML;
    });
    if(cur.el.className!==el.className)cur.el.className=el.className;
    if(cur.i!==i)cur.el.dataset.born=now;
    return cur.el;
  });
  for(const {el} of old.values())el.remove();
  items.forEach((el,i)=>{if(list.children[i]!==el)list.insertBefore(el,list.children[i]??null);});
}
UI.patchAI=(view,html)=>{
  const current=view.querySelector?.(".ai-work");
  if(typeof document.createElement!=="function"||!current?.isConnected)return false;
  const box=document.createElement("div");box.innerHTML=html;
  const lists=[...box.querySelectorAll("[data-list]")];
  if(lists.some(list=>!current.querySelector('[data-list="'+list.dataset.list+'"]')))return false;
  // The ticket row has no buttons, so it is simply replaced when it changes.
  for(const key of ["data-patch","data-patch-cook","data-patch-pack","data-patch-tickets-head","data-patch-tickets"]){
    const el=current.querySelector("["+key+"]"),next=box.querySelector("["+key+"]");
    if(el&&next&&el.innerHTML!==next.innerHTML)el.innerHTML=next.innerHTML;
  }
  // The ticket bar keeps its element (and sideways scroll); only its folded class follows.
  const bar=current.querySelector(".ai-tickets"),nextBar=box.querySelector(".ai-tickets");
  if(bar&&nextBar&&bar.className!==nextBar.className)bar.className=nextBar.className;
  const now=performance.now();
  for(const list of lists)reconcile(current.querySelector('[data-list="'+list.dataset.list+'"]'),list,now);
  return true;
};
UI.aiTapBlocked=el=>{
  const born=Number(el.closest?.(".ai-task")?.dataset.born);
  return born>0&&performance.now()-born<TAP_GUARD_MS;
};
})(globalThis);
