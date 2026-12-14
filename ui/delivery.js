((root)=>{
"use strict";
const {K,P,heading,addBtn,row,empty}=root.KitchenUI;
function station(o){
  const phase=P.phase(o);
  if(phase==="ready"||phase==="enroute")return phase;
  const live=o.tasks.filter(t=>t.started!==null&&t.finished===null);
  if(live.some(t=>t.res==="burner"))return "burner";
  if(live.some(t=>t.res==="wave"))return "wave";
  if(live.length)return "bench";
  return "waiting";
}
root.KitchenUI.delivery=({s},p)=>{
  const list=s.orders.filter(o=>o.channel==="delivery"&&P.phase(o)!=="done");
  const active=K.all(s).filter(t=>t.started!==null&&t.finished===null);
  const equipment=K.LIMITED.map(key=>'<span>'+K.RES[key]+' <b>'+active.filter(t=>t.res===key).length+' / '+s.cap[key]+'</b></span>').join("");
  const groups=[["waiting","다음 작업 대기"],["burner","화구 조리 중"],["wave","전자레인지 조리 중"],["bench","준비·포장 작업 중"],["ready","기사 픽업 대기"],["enroute","배달 중"]];
  return heading("배달 관리","주문별 현재 작업과 픽업 상태",addBtn("delivery"))+
    '<div class="station-line"><strong>전체 주방 장비</strong>'+equipment+'<small>사용 중 / 보유</small></div><div class="delivery-grid">'+groups.map(([key,name])=>{
      const orders=list.filter(o=>station(o)===key).reverse();
      return '<section class="panel"><h2>'+name+' <span class="bubble">'+orders.length+'</span></h2>'+(orders.length?orders.map(o=>row(s,o,p)).join(""):empty("주문 없음"))+'</section>';
    }).join("")+'</div>';
};
})(globalThis);
