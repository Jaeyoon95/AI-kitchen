((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,esc,money,info,eta,arrival,reports,btn,badge,source,stageLabel,number,routes}=UI;
UI.createOrderDetail=({modal:M,popup})=>{
function detail({s,policy,operator},id,{exception=false}={}){
  const o=K.findOrder(s,id);if(!o)return;
  const p=K.plan(s,policy),d=info(s,o,p),ph=P.phase(o),q=eta(s,o,p),late=reports(s,o,p);
  const shownArrival=arrival(o,q);
  const deliveryBox=o.channel==="delivery"?'<div class="eta"><b>배달 도착 예측</b>'+
    (shownArrival!==null?'<div><strong>'+K.clock(shownArrival)+'</strong> '+(o.arrivalOverride!=null?badge("수동 지정","wait"):"")+'</div>':"")+
    (q?'<p>'+ (o.arrivalOverride!=null?"자동 예측 "+K.clock(q.arrival)+" · ":"")+'픽업 후 '+q.minutes.toFixed(1)+'분. '+
      (o.handoff===null?"준비 완료 즉시 픽업 가정":"픽업 "+K.clock(o.handoff)+" 기준")+'</p>':
      '<p>'+(o.handoff===null?"거리·교통 입력이 있어야 도착을 예측할 수 있습니다.":"픽업 전 배달 정보가 없어 예측을 기록하지 않았습니다.")+'</p>')+
    (q?.version&&q.version===root.DeliveryETA.version?btn("배달 예측 근거","modelOrder"):"")+
    (o.delivered!==null?'<p>실제 도착 '+K.clock(o.delivered)+(q?' · 오차 '+Math.abs(o.delivered-o.handoff-q.minutes).toFixed(1)+'분':'')+'</p>':'')+'</div>':"";
  let move="";
  if(ph==="ready"&&(operator==="all"||K.handoffWorker(s,o)===operator))move=btn(o.channel==="hall"?"테이블에 서빙 완료":o.channel==="takeout"?"손님에게 전달 완료":"기사 픽업 확정","handoff",id,"primary","check");
  if(ph==="served")move=btn("식사 종료 · 테이블 마감","closeOrder",id,"primary","check");
  if(ph==="enroute")move=btn("고객에게 도착 완료","delivered",id,"primary","check");
  const arrivalForm=o.channel==="delivery"&&ph!=="done"?'<form id="arrivalOverride" data-id="'+id+'">'+
    number("고객 도착까지 (지금부터 분)","minutes",Math.min(180,Math.max(1,(shownArrival??s.now+30)-s.now)),1,180)+
    '<div class="formmsg" aria-live="polite"></div><div class="options"><button class="btn">수동 도착시간 적용</button>'+
    (o.arrivalOverride!=null?btn("자동 도착 예측 복원","autoArrival",id):"")+'</div></form>':"";
  const prepForm=!d.allDone?'<div class="options">'+btn(o.priority?"긴급 해제":"긴급 주문 표시","priority",id)+
    (o.override!==null?btn("자동 준비시간 복원","auto",id):"")+'</div><form id="override" data-id="'+id+'">'+
    number("준비 완료까지 (지금부터 분)","minutes",Math.min(120,Math.max(1,d.shown-s.now)),1,120)+
    '<div class="formmsg" aria-live="polite"></div><button class="btn">수동 준비시간 적용</button></form>':"";
  popup("주문 #"+o.id,'<div class="stack"><div class="line"><div>'+source(o)+' '+badge(stageLabel(o))+' '+(late?badge("지연 "+late+"분","warn"):"")+'</div><small>접수 '+K.clock(o.accepted)+'</small></div>'+
    '<section class="panel">'+Object.entries(o.items).map(([k,n])=>'<div class="pair"><span>'+K.MENU[k].name+' ×'+n+'</span><b>'+money(P.PRICES[k]*n)+'</b></div>').join("")+
    '<div class="total pair"><b>메뉴 합계</b><b>'+money(P.total(o))+'</b></div>'+(o.note?'<p class="notice">요청: '+esc(o.note)+'</p>':'')+'</section>'+
    '<div><dl class="detail-times"><div><dt>'+(d.cookActual===null?"조리 예상":"조리 완료")+'</dt><dd>'+K.clock(d.cook)+'</dd></div><div><dt>'+(d.allDone?"준비 완료":o.override===null?"준비 예상":"준비 시간 수동 지정")+'</dt><dd>'+K.clock(d.shown)+'</dd></div><div><dt>목표</dt><dd>'+K.clock(o.promise)+'</dd></div></dl>'+
    (o.ai&&["new","work"].includes(ph)?'<p class="muted ai-note">머신러닝 조리완료: '+esc(UI.aiNote(o))+'</p>':'')+
    (d.reasons.length&&["new","work"].includes(ph)?'<p class="muted">'+esc(d.reasons.join(" · "))+'</p>':'')+deliveryBox+(move?'<div class="options">'+move+'</div>':'')+
    '<div class="formmsg" aria-live="polite"></div></div>'+
    '<section class="panel"><h2>작업 진행</h2>'+o.tasks.map(t=>{const active=t.started!==null&&t.finished===null;const available=t.started===null&&t.deps.every(k=>o.tasks.find(x=>x.id===k)?.finished!=null);const assigned=operator==="all"||p.timeline[t.id].worker===operator;
      return '<div class="task"><div><span class="name">'+esc(t.label)+'</span><small>'+K.RES[t.res]+' · '+(t.finished!==null?"완료 "+K.clock(t.finished):active?"진행 중":"예상 시작 "+K.clock(p.timeline[t.id].start))+'</small></div>'+
        '<div class="task-actions">'+
        (assigned&&(active||available)?btn("완료","complete",t.id,"subtle"):"")+'</div></div>';}).join("")+'</section>'+
    (o.channel==="delivery"&&o.handoff===null?'<details><summary>배달 조건 수정</summary><form id="routeEdit" data-id="'+id+'">'+routes(o.route??P.routeDefault())+'<div class="formmsg" aria-live="polite"></div><button class="btn">배달 조건 저장</button></form></details>':"")+
    (prepForm||arrivalForm?'<details id="exception-panel" '+(exception?"open":"")+'><summary>예외 처리</summary><div class="stack">'+
      prepForm+arrivalForm+'</div></details>':"")+'</div>');
  M.dataset.order=id;
}
return detail;
};
})(globalThis);
