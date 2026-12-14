((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,btn,badge,source,label,info,readyLabel,eta,arrival,segment,empty,addBtn,reports,esc}=UI;
const GROUPS=[["접수","new"],["준비 중","work"],["준비 완료","ready"]];

function mealItems(o){
  return '<ul class="meal-items">'+Object.entries(o.items).map(([key,quantity])=>{
    const tasks=o.tasks.filter(t=>t.res!=="bench"&&K.menuKey(t)===key);
    const done=tasks.filter(t=>t.finished!==null).length;
    const [state,status]=tasks.length&&done===tasks.length?["done","조리 완료"]:
      tasks.some(t=>t.started!==null)?["active","조리 중"+(tasks.length>1?" "+done+"/"+tasks.length:"")]:["waiting","조리 예정"];
    return '<li class="meal-'+state+'"><span>'+esc(K.MENU[key].name)+' <b>×'+quantity+'</b></span><small>'+status+'</small></li>';
  }).join("")+'</ul>';
}
function delay(s,o,p){
  const minutes=reports(s,o,p);
  if(!minutes)return "";
  const elapsed=Math.max(0,s.now-o.promise);
  return badge((elapsed===minutes?"약속 경과 · ":"지연 예상 · ")+minutes+"분","warn");
}
function orderAction(s,o,operator){
  if(P.phase(o)==="ready"&&(operator==="all"||operator===K.handoffWorker(s,o)))
    return btn(o.channel==="hall"?"서빙 처리":UI.handoffName(o),"handoff",o.id,"primary");
  return btn("상세 보기","detail",o.id);
}
function ticket(s,o,p,operator){
  const ph=P.phase(o),d=info(s,o,p),late=delay(s,o,p),q=eta(s,o,p);
  const deliveryArrival=arrival(o,q);
  return '<article class="ticket '+o.channel+' '+(late?"late":ph==="ready"?"ready":"")+'">'+
    '<div class="tickethead"><button type="button" class="order-number" data-do="detail" data-v="'+o.id+'">#'+o.id+'</button>'+source(o)+'</div>'+
    '<div class="ticketmeta"><span>'+K.clock(o.accepted)+' 접수</span><span>'+Math.max(0,s.now-o.accepted)+'분 경과</span></div>'+
    mealItems(o)+
    (o.note?'<p class="ticket-note">'+esc(o.note)+'</p>':"")+
    '<dl class="ticket-times"><div><dt>'+(d.cookActual===null?"조리 예상":"조리 완료")+'</dt><dd>'+K.clock(d.cook)+'</dd></div>'+
    '<div><dt>'+(d.allDone?"준비 완료":o.override===null?"준비 예상":"준비 수동")+'</dt><dd>'+K.clock(d.shown)+'</dd></div>'+
    '<div><dt>'+(o.channel==="hall"?"제공 목표":"픽업 약속")+'</dt><dd>'+K.clock(o.promise)+'</dd></div>'+
    (deliveryArrival!==null?'<div><dt>'+(o.arrivalOverride==null?"도착 예상":"도착 수동")+'</dt><dd>'+K.clock(deliveryArrival)+'</dd></div>':"")+'</dl>'+
    (late?'<div class="ticket-warning">'+late+(d.reasons.length&&!d.allDone?'<small>'+esc(d.reasons.slice(0,2).join(" · "))+'</small>':"")+'</div>':"")+
    orderAction(s,o,operator)+'</article>';
}
function taskRow(s,p,t,operator,upcoming=false){
  const o=K.findOrder(s,t.order), slot=p.timeline[t.id];
  const active=t.started!==null;
  const meta='#'+o.id+' · '+label(o)+' · '+(operator==="all"?K.workerLabel(slot.worker):K.RES[t.res]);
  // AI mode off: staff start every task by hand (시작) when its turn comes and tap 완료 when it
  // is done, so the minutes in between teach the prediction. A later task can still be completed
  // early if it was already done, once its earlier steps (the food, for packing) are finished.
  const depsDone=t.deps.every(k=>K.all(s).find(x=>x.id===k)?.finished!=null);
  const done=depsDone?btn("완료","complete",t.id,upcoming?"subtle":"primary"):'<small class="task-wait">조리 끝나면 완료</small>';
  const startName=t.res==="bench"?(o.channel==="hall"?"상차림 시작":"포장 시작"):"조리 시작";
  const begin=!active&&!upcoming&&slot.start===s.now?btn(startName,"start",t.id,"primary"):"";
  const next=upcoming?'<span class="task-actions"><time>'+K.clock(slot.start)+' 예정</time>'+done+'</span>':
    begin?'<span class="task-actions">'+begin+btn("완료","complete",t.id,"subtle")+'</span>':done;
  return '<div class="task '+(active?"active-task":"")+'"><div><span class="name">'+esc(t.label)+'</span><small>'+esc(meta)+'</small></div>'+next+'</div>';
}
function assignment(s,p,operator){
  const {now,next}=K.workQueue(s,p,operator);
  const ready=s.orders.filter(o=>P.phase(o)==="ready"&&(operator==="all"||K.handoffWorker(s,o)===operator));
  const duties=operator==="all"?"":K.dutiesFor(s,operator).map(d=>K.DUTIES[d]).join(" · ");
  return '<aside class="work-panel" aria-label="직원 작업" data-scroll-key="work-panel">'+
    '<div class="work-head"><label for="operator">작업 담당</label>'+UI.operators(s,operator)+'</div>'+
    (duties?'<p class="work-duties">'+esc(duties)+'</p>':"")+
    '<section class="work-section"><h2>지금 할 일 <span class="bubble">'+now.length+'</span></h2>'+
    (now.length?now.map(t=>taskRow(s,p,t,operator)).join("")+
      (operator!=="all"?btn("예외 처리","exception",now[0].order,"task-exception"):""):
      empty("지금 완료할 작업이 없어요."))+'</section>'+
    '<section class="work-section"><h2>다음 할 일 <span class="bubble">'+next.length+'</span></h2>'+
    (next.length?next.slice(0,4).map(t=>taskRow(s,p,t,operator,true)).join(""):empty("대기 중인 담당 작업이 없어요."))+'</section>'+
    '<section class="work-section"><h2>인계 대기 <span class="bubble">'+ready.length+'</span></h2>'+
    (ready.length?ready.map(o=>'<div class="task"><div><span class="name">#'+o.id+' · '+readyLabel(o)+'</span><small>'+esc(label(o))+'</small></div>'+orderAction(s,o,operator)+'</div>').join(""):empty("인계할 주문이 없어요."))+'</section></aside>';
}
function listView(s,visible,p,operator){
  if(!visible.length)return '<div class="panel">'+empty("표시할 주문이 없어요.")+'</div>';
  return '<div class="order-list" tabindex="0" aria-label="주문 세부 목록" data-scroll-key="list"><table><thead><tr>'+
    '<th scope="col">주문</th><th scope="col">메뉴</th><th scope="col">준비</th><th scope="col">약속</th><th scope="col">상태</th><th scope="col">처리</th></tr></thead><tbody>'+
    visible.map(o=>{
      const d=info(s,o,p);
      return '<tr><td><button type="button" class="order-number" data-do="detail" data-v="'+o.id+'">#'+o.id+'</button> '+source(o)+'</td>'+
        '<td>'+mealItems(o)+'</td><td>'+K.clock(d.shown)+'</td><td>'+K.clock(o.promise)+'</td>'+
        '<td>'+badge(UI.stageLabel(o),d.allDone?"ready":"neutral")+' '+delay(s,o,p)+'</td><td>'+orderAction(s,o,operator)+'</td></tr>';
    }).join("")+'</tbody></table></div>';
}
// Orders from outside wait here until staff accept them (AI mode accepts them by itself).
function requests(s,policy){
  const list=s.requests??[];
  if(!list.length)return "";
  const card=r=>{
    const waited=Math.max(0,s.now-r.at);
    // Without a target, the promise is the AI's prediction if the request is accepted now.
    const ready=r.minutes==null?P.quoteRequest(s,r.id,policy):s.now+r.minutes,minutes=ready-s.now;
    return '<article class="request-card '+r.channel+'"><div class="tickethead"><b>#'+r.id+'</b>'+source(r)+
      '<span class="request-age'+(waited>=3?" slow":"")+'">'+(waited?waited+"분 전":"방금")+'</span></div>'+
      '<p class="request-menu">'+esc(UI.menuNames(r))+'</p>'+
      '<p class="request-meta">'+K.clock(r.at)+' 요청 · '+UI.money(P.total(r))+'</p>'+
      '<div class="request-time"><span>'+(r.minutes==null?"AI 예측":"직접 지정")+'</span>'+
      '<button type="button" class="btn" data-do="requestSooner" data-v="'+r.id+'" aria-label="#'+r.id+' 준비 목표 줄이기"'+(minutes<=5?" disabled":"")+'>−</button>'+
      '<b>'+minutes+'분</b>'+
      '<button type="button" class="btn" data-do="requestLater" data-v="'+r.id+'" aria-label="#'+r.id+' 준비 목표 늘리기"'+(minutes>=120?" disabled":"")+'>+</button>'+
      '<small>지금 수락하면 약속 '+K.clock(ready)+'</small></div>'+
      (r.note?'<p class="ticket-note">'+esc(r.note)+'</p>':"")+
      '<div class="request-actions">'+btn("거절","reject",r.id,"subtle")+btn("수락","accept",r.id,"primary","check")+'</div></article>';
  };
  return '<section class="requests" aria-labelledby="requests-title"><div class="requests-head"><h2 id="requests-title">주문 요청 <span class="bubble">'+list.length+'</span></h2>'+
    '<small>AI가 지금 주방 상황으로 준비 완료를 예측하고, 늦지 않게 여유를 더해 약속으로 잡아요. 손님과 다르게 정했으면 −/+로 바꾼 뒤 수락하세요.</small></div>'+
    '<div class="request-row">'+list.map(card).join("")+'</div></section>';
}
function board({s,filter,focusStage,operator,boardStyle,policy,rush,running},p){
  const queue=s.orders.filter(o=>["new","work","ready"].includes(P.phase(o)));
  const visible=queue.filter(o=>(filter==="all"||o.channel===filter)&&(focusStage!=="late"||reports(s,o,p)))
    .sort((a,b)=>Number(!!reports(s,b,p))-Number(!!reports(s,a,p))||a.promise-b.promise||a.id-b.id);
  const metric=(name,n,kind,tone="")=>{
    const active=kind==="late"?focusStage==="late":!focusStage&&kind===filter;
    return '<button class="kpi '+tone+'" type="button" data-do="kpi" data-v="'+kind+'" aria-pressed="'+active+'"><span>'+name+'</span><b>'+n+'</b></button>';
  };
  const stream=rush.received?
    '<div class="rush-bar"><div class="rush-line">'+badge(running?"주문 유입 중":"피크타임 중지",running?"ready":"neutral")+
    '<span>들어온 주문 <b>'+rush.received+'건</b></span><span>보드 접수 <b>'+rush.submitted+'건</b></span>'+
    (rush.waiting?'<span class="rush-queue">접수 대기 <b>'+rush.waiting+'건</b></span>':"")+
    (rush.lastIds.length?'<small>최근 접수 #'+rush.lastIds.at(-1)+'</small>':"")+'</div>'+
'</div>':"";
  const cards='<div class="board">'+GROUPS.map(([name,key])=>{
    const items=visible.filter(o=>P.phase(o)===key);
    return '<section class="col stage-'+key+'"><div class="colhead"><h2>'+name+'</h2><span class="bubble">'+items.length+'</span></div>'+
      '<div class="column-orders" data-scroll-key="'+key+'">'+
      (items.length?items.map(o=>ticket(s,o,p,operator)).join(""):empty("주문 없음"))+'</div></section>';
  }).join("")+'</div>';
  return '<div class="pagehead"><div><h1>주문 보드</h1><div class="board-meta">'+
    (policy==="fifo"?"접수순":"약속시간 우선")+'<span>·</span>화구 '+s.cap.burner+'개<span>·</span>근무 '+K.workers(s).length+'명</div></div>'+addBtn()+'</div>'+
    stream+requests(s,policy)+'<div class="kpis" aria-label="주문 필터">'+metric("진행 주문",queue.length,"all")+
    metric("홀",queue.filter(o=>o.channel==="hall").length,"hall")+metric("포장",queue.filter(o=>o.channel==="takeout").length,"takeout")+metric("배달",queue.filter(o=>o.channel==="delivery").length,"delivery")+
    metric("지연",queue.filter(o=>reports(s,o,p)).length,"late","warn")+'</div>'+
    '<div class="workspace"><section class="orders-workspace" aria-label="팀 주문 현황"><div class="boardhead"><h2>주문 현황</h2>'+
    '<div class="segments" aria-label="보기 방식">'+segment("cards","카드","boardStyle",boardStyle)+segment("list","목록","boardStyle",boardStyle)+'</div></div>'+
    (boardStyle==="list"?listView(s,visible,p,operator):cards)+'</section>'+assignment(s,p,operator)+'</div>';
}
UI.board=board;
})(globalThis);
