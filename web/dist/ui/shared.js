((root)=>{
"use strict";
const K=root.Kitchen,P=root.POS,$=(q,r=document)=>r.querySelector(q);
const icons={
brand:'<path d="M4 13h16M5 13a7 7 0 0 1 14 0M12 4v2M3 17h18"/>',
board:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',
hall:'<path d="M3 7h18M5 7v12m14-12v12M4 12h16"/>',
truck:'<path d="M2 6h12v11H2zm12 4h4l4 4v3h-8"/><circle cx="6" cy="18" r="2" fill="currentColor"/><circle cx="18" cy="18" r="2" fill="currentColor"/>',
stove:'<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/>',
hist:'<path d="M3 12a9 9 0 1 1 2 6m-2-1v-5h5m4-5v6l3 2"/>',
model:'<path d="M4 4v16h16M7 15l4-4 3 2 5-7"/><circle cx="19" cy="6" r="1"/>',
gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8l3 3M5 19l3-3m8-8 3-3"/>',
plus:'<path d="M12 4v16M4 12h16"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',
check:'<path d="m5 12 4 4L19 6"/>',down:'<path d="m6 9 6 6 6-6"/>',up:'<path d="m6 15 6-6 6 6"/>'};
const svg=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>new Intl.NumberFormat("ko-KR").format(n)+"원";
const STATUS={new:"접수",work:"준비 중",ready:"제공 대기",served:"식사 중",enroute:"배달 중",done:"완료"};
function btn(label,action,val="",style="",ico=""){return '<button type="button" class="btn '+style+'" data-do="'+action+'" data-v="'+esc(val)+'">'+(ico?svg(ico):"")+esc(label)+'</button>';}
const badge=(text,tone="neutral")=>'<span class="badge '+tone+'">'+esc(text)+'</span>';
const source=o=>o.channel==="hall"?badge("홀 "+o.table+"번","hall"):o.channel==="takeout"?badge("포장","takeout"):badge("배달","");
const label=o=>o.channel==="hall"?"홀 "+o.table+"번":o.channel==="takeout"?"포장":"배달";
const menuNames=o=>Object.entries(o.items).map(([key,n])=>K.MENU[key].name+" ×"+n).join(" · ");
// Name of one cooking task: a burner portion shows which one it is (떡볶이 2/3),
// a microwave side shows its quantity. Packing has no menu and returns null.
const taskName=(o,t,short={})=>{
  const key=K.menuKey(t);
  if(!o.items[key])return null;
  const name=short[key]??K.MENU[key].name;
  return t.units>1?name+" "+t.unit+"/"+t.units:name+" ×"+(t.units??o.items[key]);
};
const readyLabel=o=>o.channel==="hall"?"서빙 대기":o.channel==="takeout"?"손님 대기":"기사 대기";
// What handing the finished order over means for each kind of order.
const handoffName=o=>o.channel==="hall"?"서빙":o.channel==="takeout"?"손님 전달":"기사 픽업";
const stageLabel=o=>P.phase(o)==="ready"?readyLabel(o):STATUS[P.phase(o)];
const segment=(k,n,a,v)=>'<button type="button" class="seg" data-do="'+a+'" data-v="'+k+'" aria-pressed="'+(v===k)+'">'+n+'</button>';
const empty=text=>'<p class="empty">'+esc(text)+'</p>';
const heading=(title,sub,extra="")=>'<div class="pagehead"><div><h1>'+title+'</h1><p>'+sub+'</p></div>'+extra+'</div>';
const addBtn=(val="")=>btn("새 주문","new",val,"primary","plus");
function number(label,name,value,min,max,step="1"){
 return '<label class="field">'+label+'<input type="number" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(value)+'" required></label>';
}
const info=(s,o,p)=>K.summary(s,o,p);
const eta=(s,o,p)=>P.quote(s,o,p);
const arrival=(o,q)=>o.arrivalOverride??q?.arrival??null;
const reports=(s,o,p)=>{const d=info(s,o,p),ph=P.phase(o);return !["done","served","enroute"].includes(ph)?Math.max(d.late,s.now-o.promise,0):0;};
function row(s,o,p){
  const q=eta(s,o,p),d=info(s,o,p),ph=P.phase(o);
  const deliveryArrival=arrival(o,q);
  const times=ph==="done"?(o.channel==="hall"?"테이블 마감 "+K.clock(o.closed):o.channel==="takeout"?"손님 수령 "+K.clock(o.handoff):"실제 도착 "+K.clock(o.delivered)):
    deliveryArrival!==null?(o.arrivalOverride==null?"도착 예상 ":"도착 수동 ")+K.clock(deliveryArrival):
    ph==="served"?"서빙 "+K.clock(o.handoff):"준비 "+K.clock(d.shown);
  return '<article class="roworder"><div><b>#'+o.id+'</b>'+source(o)+' '+badge(stageLabel(o),ph==="ready"?"ready":ph==="done"?"done":"neutral")+'<p>'+esc(menuNames(o))+' · '+times+'</p></div>'+btn("상세","detail",o.id)+'</article>';
}
const routes=(route=P.routeDefault())=>'<div class="fields">'+number("주행 거리 (km)","km",route.km,.1,50,.001)+
  '<label class="field">교통<select name="traffic">'+["원활","보통","혼잡"].map((x,i)=>'<option value="'+i+'" '+(route.traffic===i?"selected":"")+'>'+x+'</option>').join("")+'</select></label>'+
  '<label class="field">날씨<select name="weather"><option value="default">기본 (눈·비 없음)</option><option value="rain" '+(route.rain?"selected":"")+'>비</option><option value="snow" '+(route.snow?"selected":"")+'>눈</option></select></label>'+
  number("고객 이전 경유지","stops",route.stops,0,20)+'</div>';
function readRoute(form){
  const route=Object.fromEntries(["km","traffic","stops"].map(key=>[key,Number(form.get(key))]));
  const weather=form.get("weather");
  return {...route,rain:Number(weather==="rain"),snow:Number(weather==="snow")};
}
function operators(s,selected){
  const options=[["all","전체 주방"],...K.workers(s).map(id=>[id,K.workerLabel(id)])];
  return '<select id="operator" aria-label="작업 담당 직원">'+options.map(([id,label])=>
    '<option value="'+esc(id)+'" '+(id===selected?"selected":"")+'>'+esc(label)+'</option>').join("")+'</select>';
}
root.KitchenUI={K,P,$,svg,esc,money,btn,badge,source,label,menuNames,taskName,info,readyLabel,handoffName,eta,arrival,stageLabel,segment,empty,heading,addBtn,reports,row,number,routes,readRoute,operators};
})(globalThis);
