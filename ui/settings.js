((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,heading,number,btn,info,esc,operators}=UI;
function resourceUsage(s){
  const active=K.all(s).filter(t=>t.started!==null&&t.finished===null);
  const burners=active.filter(t=>t.res==="burner").length;
  const crew=K.workers(s).filter(id=>K.dutiesFor(s,id).includes("cook")).length;
  return "사용 중인 화구 "+burners+" / "+s.cap.burner+"개 · 화구 담당 "+crew+"명";
}
function settings({s,policy,operator},p){
  const getDelay=x=>s.orders.filter(o=>["new","work","ready"].includes(P.phase(o))).filter(o=>info(s,o,x).modeledLate>0).length;
  const duties=operator==="all"?'<p class="muted">이 포스를 사용할 직원을 선택하세요.</p>':
    '<form id="duties"><input type="hidden" name="worker" value="'+esc(operator)+'"><fieldset><legend>담당 업무</legend><div class="duty-choices">'+
    Object.entries(K.DUTIES).map(([key,label])=>'<label><input type="checkbox" name="duty" value="'+key+'" '+(K.dutiesFor(s,operator).includes(key)?"checked":"")+'>'+esc(label)+'</label>').join("")+
    '</div></fieldset><div class="formmsg" aria-live="polite"></div><button class="btn primary">담당 업무 저장</button></form>';
  return heading("운영 설정","매장 장비와 근무 인원을 설정하세요.")+'<div class="settings"><section class="panel stack"><div><h2>주방 자원</h2><p id="resource-usage" class="muted">'+resourceUsage(s)+'</p></div><form id="config"><div class="fields">'+Object.entries(s.cap).map(([k,v])=>number(K.RES[k],k,v,1,6)).join("")+Object.entries(s.staff).map(([k,v])=>number(K.ROLE[k]+" 직원",k,v,1,6)).join("")+'</div>'+
    '<div class="formmsg" aria-live="polite"></div><button class="btn primary">인력·장비 저장</button></form><div><h2>작업 배정</h2><p class="muted">AI 모드에서는 AI가 빈 화구에 다음 메뉴를 우선순위대로 바로 시작하고, 직원은 다 하면 ‘완료’만 누릅니다. '+
    'AI 모드를 끄면 아무것도 저절로 시작되지 않아요. 주문 보드의 할 일에서 차례가 된 작업에 ‘시작’을, 다 하면 ‘완료’를 직원이 직접 누릅니다.</p></div></section>'+
    '<section class="panel stack"><h2>작업 담당</h2><label for="operator">이 포스를 사용하는 직원</label>'+operators(s,operator)+duties+'</section>'+
    '<section class="panel stack"><div><h2>작업 우선순위</h2><p class="muted">같은 주문에서 우선순위별 예상 지연을 비교합니다.</p></div><div class="options">'+btn("약속시간 우선 · "+getDelay(K.plan(s))+"건","policy","pickup",policy==="pickup"?"primary":"")+btn("접수순 · "+getDelay(K.plan(s,"fifo"))+"건","policy","fifo",policy==="fifo"?"primary":"")+'</div>'+
    '<div><h2>시연 타이머</h2><p class="muted">피크타임에는 시간이 자동으로 흐릅니다. 중지한 뒤에는 +5분으로 진행할 수 있어요.</p></div>'+
    '<div><h2>데이터 저장</h2><p class="muted">주문과 설정은 현재 브라우저에 저장됩니다.</p></div>'+
    btn("데모 주문 초기화","reset","","danger")+'</section></div>';
}
UI.settings=settings;
UI.resourceUsage=resourceUsage;
})(globalThis);
