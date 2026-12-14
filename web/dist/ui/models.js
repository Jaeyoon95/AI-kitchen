((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,heading,badge,routes,readRoute,esc}=UI;
const ETA=root.DeliveryETA,Delivery=root.KitchenDelivery,ML=root.KitchenML;
const labels={distance_km:"주행 거리",traffic_index:"교통 상태",rain:"비",snow:"눈",stops_before_dropoff:"경유지",peak:"피크 시각",weekend:"주말",distance_traffic:"거리 × 교통",traffic_peak:"교통 × 피크 시각",distance_rain:"거리 × 비",distance_snow:"거리 × 눈",distance_sq:"장거리 보정"};
// Kitchen times are fixed per menu (see Kitchen.MENU), so only delivery is predicted here.
const kinds={delivery:{label:"배달 예측",scope:"기사 픽업부터 고객 도착까지의 주행·경유 시간입니다. 픽업 전에는 준비 완료에 맞춰 픽업을 가정하고, 픽업하면 기록한 시각을 기준으로 도착 예측을 고정합니다.",baseline:"기존 배달 모델",stress:"피크·악천후"}};
const localStamp=n=>new Date(Date.parse(Delivery.stamp(n))+9*3600000).toISOString().slice(0,16);
UI.modelInputs=s=>({...Delivery.routeDefault(),when:localStamp(s.now)});
UI.modelContext=(s,id,taskId,plan)=>{
  const order=K.findOrder(s,id);
  if(!order)return null;
  const quote=Delivery.quote(s,order,plan);
  return quote&&quote.version&&quote.version===ETA.version?{kind:"delivery",inputs:{...order.route,when:localStamp(quote.pickup)},order:id}:null;
};
UI.modelValues=(kind,form)=>({...readRoute(form),when:form.get("when")});
function inputs(kind,x){
  return routes(x)+'<label class="field">픽업 시각 (한국 시간)<input type="datetime-local" name="when" required value="'+esc(x.when)+'"></label>';
}
function results(kind,x){
  const model=ETA.explain(x,x.when+"+09:00");
  const conditions=(model.factors.peak?'피크 시간':'비피크 시간')+' · '+(model.factors.weekend?'주말':'평일')+' · '+(x.snow?'눈':x.rain?'비':'기본 날씨');
  const values=[{key:"bias",minutes:model.intercept},...model.terms.filter(term=>Math.abs(term.minutes)>=.005)];
  const max=Math.max(1,...values.map(v=>Math.abs(v.minutes)));
  const termNames={...labels,bias:"기본 주행 보정"};
  return '<section class="panel model-result" tabindex="-1" aria-labelledby="model-result-title"><div class="model-result-head"><div><h2 id="model-result-title">픽업 후 주행시간</h2><p>'+conditions+'</p></div><div class="model-total"><strong>'+model.minutes.toFixed(2)+'</strong><span>분</span></div></div>'+
    '<div class="model-breakdown"><div class="model-breakdown-head"><h3>예측시간에 반영된 요인</h3><span>분</span></div><dl>'+values.map(({key,minutes})=>{
      const rounded=Number(minutes.toFixed(2));
      return '<div><dt>'+termNames[key]+'</dt><dd><span class="model-meter" aria-hidden="true"><span class="'+(rounded<0?'negative':'')+'" style="width:'+Math.abs(minutes/max)*100+'%"></span></span><span>'+ (rounded>0?'+':'')+rounded.toFixed(2)+'</span></dd></div>';
    }).join("")+'</dl><p class="model-note">요인 합계 '+model.raw.toFixed(2)+'분 · 표시는 소수 둘째 자리, 도착 시각은 분 단위 올림</p></div></section>';
}
function evaluation(kind){
  const e=ETA.evaluation;
  if(!e)return "";
  const cell=x=>'<td>'+x.mae.toFixed(2)+'분</td><td>'+x.under5Pct.toFixed(2)+'%</td>';
  return '<section class="panel model-eval"><h2>가상 데이터 검증</h2><p class="model-note">릿지 회귀 · 최종 학습 '+e.trainN.toLocaleString('ko-KR')+'건 · 별도 검증 '+e.validation.n.toLocaleString('ko-KR')+'건 · 시험 각 '+e.heldOut.normal.model.n.toLocaleString('ko-KR')+'건</p>'+
    '<table><thead><tr><th scope="col">시험 조건</th><th scope="col">모델</th><th scope="col">평균 절대 오차</th><th scope="col">5분 이상 짧게 예측</th></tr></thead><tbody>'+Object.entries(e.heldOut).map(([key,row])=>
      '<tr><th scope="rowgroup" rowspan="2">'+(key==='normal'?'보통':kinds[kind].stress)+'</th><td>'+kinds[kind].baseline+'</td>'+cell(row.baseline)+'</tr><tr class="model-selected"><td>현재 모델</td>'+cell(row.model)+'</tr>').join('</tbody><tbody>')+
    '</tbody></table><p class="model-note">학습량 후보 '+e.rounds.map(r=>r.n.toLocaleString('ko-KR')+'건').join(' / ')+' · 별도 검증 점수로 선택했습니다. 표는 가상 시나리오에서 측정한 결과입니다.</p></section>';
}
function chat(messages=[]){
  return '<form id="routeChat" class="route-chat"><label class="field" for="route-message">배달 조건 채팅</label>'+
    '<div class="conversation" role="log">'+messages.map(m=>'<p class="speech">'+esc(m.message)+'</p><p class="reply">'+esc(m.reply)+'</p>').join("")+'</div>'+
    '<textarea id="route-message" name="message" maxlength="500" required rows="2" placeholder="3km, 비가 오고 길이 막혀요. 한 곳 경유해요."></textarea>'+
    '<small>말씀하신 조건을 반영하고 나머지는 아래 입력값을 사용합니다.</small><button class="btn subtle">보내고 예측</button><div class="formmsg" role="status"></div></form>';
}
// What the kitchen has learned from staff taps, and how close the AI's promises have been.
const ACCURACY_ORDERS=20;
function learning(s){
  const rows=Object.entries(K.LEARN).map(([key,name])=>{
    const xs=s.learning?.[key]??[],used=K.learnedMinutes(s,key),base=K.recipeMinutes(key),{late}=K.learnSamples(s,key);
    const state=used===null?'기본값 · '+(K.LEARN_MIN-xs.length)+'번 더 누르면 학습':used===base?'학습 · 기본값과 같음':'학습 · 기본보다 '+(used>base?'+':'')+(used-base)+'분';
    return '<tr><th scope="row">'+esc(name)+'</th><td>'+base+'분</td><td>'+xs.length+'번'+(xs.length?' <small>(최근 '+xs.slice(-5).join(", ")+'분)</small>':'')+
      (late.length?'<br><small class="learn-late">늦게 누른 '+late.length+'번 제외 ('+late.join(", ")+'분)</small>':'')+'</td>'+
      '<td><b>'+(used??base)+'분</b></td><td>'+state+'</td></tr>';
  }).join("");
  // Orders staff finished themselves (Kitchen.recordAccuracy), the most recent ones.
  const done=(s.accuracy??[]).slice(-ACCURACY_ORDERS);
  const avg=f=>done.reduce((sum,x)=>sum+f(x),0)/done.length;
  const accuracy=done.length?'<p class="model-note">최근 직원이 처리한 주문 '+done.length+'건 · AI가 처음 예측한 준비 완료와 실제 차이 평균 <b>'+avg(x=>Math.abs(x.err)).toFixed(1)+'분</b>'+
    ' (실제가 '+(avg(x=>x.err)>=0?'늦음 ':'빠름 ')+Math.abs(avg(x=>x.err)).toFixed(1)+'분) · 약속 지킴 '+Math.round(avg(x=>x.kept?100:0))+'%</p>':
    '<p class="model-note">직원이 처리를 마친 주문이 쌓이면 예측과 실제 차이를 여기 보여드려요.</p>';
  return '<section class="panel model-eval learning"><h2>조리시간 학습 · 직원이 완료를 누른 시간</h2>'+
    '<p class="model-note">작업을 시작한 때부터 직원이 ‘완료’를 누른 때까지를 메뉴별로 기록해요. '+K.LEARN_MIN+'번 이상 쌓이면 최근 '+K.LEARN_KEEP+'번 중 '+Math.round(K.LEARN_QUANTILE*100)+'%가 끝난 시간으로 예측해요. 약속시간은 늦지 않게 그 예측에 여유('+Math.round(P.PROMISE_MARGIN*100)+'%, 최소 '+P.PROMISE_MIN_MARGIN+'분)를 더해 잡아요. 기본의 절반보다 짧거나 두 배보다 크게 긴 기록(바로 누름·깜빡함)과 피크타임 시연이 대신 끝낸 작업은 배우지 않아요. '+
    '평소(중간값)보다 '+K.LATE_TAP_MIN+'분 이상, '+Math.round(K.LATE_TAP_SHARE*100)+'% 이상 늦게 누른 기록도 완료를 늦게 누른 것으로 보고 예측에서 빼요. 단 그런 기록이 '+Math.round(K.LATE_TAP_PART*100)+'%를 넘으면 실제로 느려진 것으로 보고 반영해요.</p>'+
    '<table><thead><tr><th scope="col">작업</th><th scope="col">기본</th><th scope="col">실제 기록</th><th scope="col">지금 예측</th><th scope="col">상태</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    accuracy+curve(s.accuracy??[])+'<div class="model-actions">'+UI.btn("학습 기록 지우기","learnReset")+'</div></section>';
}
// Learning curve: one dot per order staff finished, in order, at how many minutes the real
// ready time was from the AI's first prediction (above the line: later than predicted), with
// the average of the last CURVE_WINDOW orders as a line. As the kitchen learns, the line
// should settle near 0 and stay a little below it (the promise margin covers the rest).
const CURVE_WINDOW=5,CURVE_COMPARE=10;
function curve(list){
  if(list.length<2)return '<p class="model-note learn-curve-empty">주문이 2건 이상 끝나면 예측 오차가 어떻게 줄어드는지 그래프로 보여드려요.</p>';
  const W=640,H=210,L=44,R=92,T=14,B=30,n=list.length;
  const errs=list.map(x=>x.err),lo=Math.min(-5,...errs),hi=Math.max(5,...errs);
  const x=i=>L+(n===1?0:(W-L-R)*i/(n-1)),y=v=>T+(H-T-B)*(hi-v)/(hi-lo);
  const step=hi-lo>40?10:5,ticks=[];
  for(let v=Math.ceil(lo/step)*step;v<=hi;v+=step)ticks.push(v);
  const rolling=list.map((_,i)=>{const w=list.slice(Math.max(0,i-CURVE_WINDOW+1),i+1);return w.reduce((a,b)=>a+b.err,0)/w.length;});
  const line=rolling.map((v,i)=>(i?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)).join("");
  // Keep the line's label clear of the "예측과 같음" label when the average sits near 0.
  const endY=y(rolling.at(-1)),avgY=Math.abs(endY-y(0))<14?y(0)+(endY<=y(0)?-14:14):endY;
  const mean=xs=>xs.reduce((a,b)=>a+Math.abs(b.err),0)/xs.length,kept=xs=>Math.round(100*xs.filter(e=>e.kept).length/xs.length);
  const k=Math.min(CURVE_COMPARE,Math.floor(n/2)),first=list.slice(0,k),last=list.slice(-k);
  const compare=k>=2?'<p class="learn-compare">처음 '+k+'건 평균 오차 <b>'+mean(first).toFixed(1)+'분</b> → 최근 '+k+'건 <b>'+mean(last).toFixed(1)+'분</b>'+
    ' · 약속 지킴 '+kept(first)+'% → <b>'+kept(last)+'%</b></p>':'';
  const svg='<svg class="learn-curve" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="주문별 예측 오차와 최근 '+CURVE_WINDOW+'건 평균">'+
    ticks.map(v=>'<line class="'+(v===0?"zero":"grid")+'" x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v)+'" y2="'+y(v)+'"/><text class="tick" x="'+(L-6)+'" y="'+(y(v)+4)+'">'+(v>0?"+":"")+v+'</text>').join("")+
    '<text class="zero-label" x="'+(W-R+6)+'" y="'+(y(0)+4)+'">예측과 같음</text>'+
    '<text class="axis" x="'+L+'" y="'+(H-8)+'">오래된 주문</text><text class="axis end" x="'+(W-R)+'" y="'+(H-8)+'">최근 →</text>'+
    '<text class="axis" x="'+(L+6)+'" y="'+(y(0)-6)+'">↑ 예측보다 늦게</text><text class="axis" x="'+(L+6)+'" y="'+(y(0)+14)+'">↓ 예측보다 일찍</text>'+
    list.map((e,i)=>'<circle class="dot'+(e.kept?"":" missed")+'" cx="'+x(i).toFixed(1)+'" cy="'+y(e.err).toFixed(1)+'" r="4"><title>#'+e.id+' · 예측보다 '+(e.err>0?e.err+'분 늦게':e.err<0?(-e.err)+'분 일찍':'정확히')+' 준비 · '+(e.kept?'약속 지킴':'약속 넘김')+'</title></circle>').join("")+
    '<path class="avg" d="'+line+'"/><text class="avg-label" x="'+(W-R+6)+'" y="'+(avgY+4)+'">최근 '+CURVE_WINDOW+'건 평균</text></svg>';
  return '<div class="learn-curve-box"><h3>학습 곡선 · 예측과 실제 준비 완료 차이</h3>'+compare+svg+
    '<p class="model-note">점 하나가 주문 하나예요(가운데 점선 위는 예측보다 늦게, 아래는 일찍 준비). 속이 빈 점은 약속을 넘긴 주문이에요. 점에 올리면 주문 번호가 보여요.</p></div>';
}
// What the cooking model (kitchen-ml.js) said for the latest order, and how it did on simulated peaks.
UI.aiNote=o=>{
  const ai=o.ai;
  if(!ai)return "";
  if(!ai.used)return '화구 배치 계산 '+ai.sched+'분 · 학습 범위 밖 설정이라 머신러닝 보정 없음';
  const add=ai.minutes-ai.sched;
  return '화구 배치 계산 '+ai.sched+'분 · 머신러닝 '+ai.model+'분 → '+(add>0?'약속에 +'+add+'분':'계산대로');
};
function cookingModel(s){
  const o=[...s.orders].reverse().find(x=>x.ai),e=ML.evaluation,t=e.test,n=x=>x.toLocaleString('ko-KR');
  const row=(name,x,cls="")=>'<tr'+cls+'><th scope="row">'+name+'</th><td>'+x.mae.toFixed(2)+'분</td><td>'+x.late5Pct.toFixed(1)+'%</td></tr>';
  const table=(key,label)=>'<tbody><tr><th scope="rowgroup" colspan="3">'+label+' · '+n(t[key].plan.n)+'건</th></tr>'+
    row("화구 배치 계산",t[key].plan)+row("머신러닝 단독",t[key].model)+row("앱 적용 (둘 중 긴 쪽)",t[key].applied,' class="model-selected"')+'</tbody>';
  const latest=o?'<p class="model-note">주문 #'+o.id+' 접수 때 입력 · '+esc(UI.aiNote(o))+'</p><dl class="ml-inputs">'+
    Object.entries(o.ai.inputs).map(([k,v])=>'<div><dt>'+ML.NAMES[k]+'</dt><dd>'+v+(k==="sched"?'분':'')+'</dd></div>').join('')+'</dl>':
    '<p class="model-note">주문을 받으면 그 주문에 쓴 입력값이 여기 보여요.</p>';
  return '<section class="panel model-eval ml-cook"><h2>조리완료 예측 머신러닝 '+badge("가상 데이터 학습")+'</h2>'+
    '<p class="model-note">화구 배치 계산이 보지 못하는 것(직원 1명이 맡은 화구 수, 화구 대기 메뉴 등)을 보고 조리완료까지 걸릴 시간을 다시 예측해요. 계산보다 짧게는 약속하지 않아서, 머신러닝은 시간을 더하기만 해요.</p>'+
    latest+'<h3>가상 피크타임 시험 결과</h3><p class="model-note">가상 피크타임 '+n(e.sessions)+'번 · 주문 '+n(e.orders)+'건 (학습 '+n(e.split.train)+' · 검증 '+n(e.split.validation)+' · 시험 '+n(e.split.test)+') · 선형 회귀(릿지)</p>'+
    '<table><thead><tr><th scope="col">예측 방법</th><th scope="col">평균 오차</th><th scope="col">5분 이상 늦게 나옴</th></tr></thead>'+
    table("all","전체")+table("busy","직원 1명이 화구 3개 이상")+'</table>'+
    '<p class="model-note">화구 '+ML.ranges.burners.join('~')+'개 · 조리 직원 '+ML.ranges.cooks.join('~')+'명 · 포장 직원 '+ML.ranges.packers.join('~')+'명 · 전자레인지 '+ML.ranges.waves.join('~')+'대 범위에서만 써요. 가상 주방에서 잰 값이라 실제 매장 성능은 아직 몰라요. 모델 '+esc(ML.version)+'</p></section>';
}
UI.models=({s,modelTab,modelCases})=>{
  const kind=modelTab,x=modelCases[kind]?.inputs??UI.modelInputs(s),id=modelCases[kind]?.order;
  return heading("시간 예측","조리시간은 메뉴별 기본값(떡볶이 "+K.MENU.tteok.base+"분, 어묵탕 "+K.MENU.soup.base+"분, 사이드 "+K.MENU.side.base+"분)에서 시작해 직원이 완료를 누른 실제 시간으로 학습해요. 주문 약속은 머신러닝이 주방 상황을 보고 한 번 더 보정해요. 배달은 픽업 후 주행시간을 예측해요.",badge(kind==="delivery"&&ETA.source==="user_csv"?"CSV 기록 학습":"가상 데이터 학습"))+
    learning(s)+cookingModel(s)+'<h2 class="eq-title">배달 예측</h2>'+
    '<div class="segments model-tabs" aria-label="예측 유형">'+Object.entries(kinds).map(([key,value])=>UI.segment(key,value.label,"modelTab",kind)).join('')+'</div>'+
    '<div class="model-grid"><section class="panel model-input"><h2>입력 조건</h2><p class="model-note">'+(id?'주문 #'+id+'에 사용한 입력입니다. 수정 후 별도로 계산할 수 있습니다.':kinds[kind].scope)+'</p>'+
    (kind==="delivery"?chat(modelCases.delivery?.messages):"")+'<form id="modelEstimate">'+inputs(kind,x)+'<div class="model-actions"><button class="btn primary" type="submit">예측 계산</button>'+UI.btn("예시로 초기화","modelReset")+'</div><div class="formmsg" aria-live="polite"></div></form></section>'+
    results(kind,x)+'</div>'+(id?'<p class="model-note model-order-scope">'+kinds[kind].scope+'</p>':'')+evaluation(kind);
};
})(globalThis);
