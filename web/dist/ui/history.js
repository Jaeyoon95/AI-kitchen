((root)=>{
"use strict";
const UI=root.KitchenUI;
const {P,heading,btn,row,empty}=UI;
function history({s},p){
  const list=s.orders.filter(o=>P.phase(o)==="done").sort((a,b)=>(b.closed??b.delivered)-(a.closed??a.delivered)||b.id-a.id);
  const labels=P.labels(s).trim().split("\n").length-1;
  return heading("완료 내역","완료한 홀·포장·배달 주문과 시연 기록을 확인하세요.",labels?btn("시연 배달 기록 CSV","export","","subtle"): "")+
    '<div class="stack"><section class="panel"><h2>완료 주문 '+list.length+'건</h2>'+(list.length?list.map(o=>row(s,o,p)).join(""):empty("완료한 주문이 아직 없어요."))+'</section>'+
    '<p class="muted">학습용 배달 기록 '+labels+'건. 거리·교통·날씨·경유 및 픽업/도착 시각만 내보냅니다. 데모에서 기록한 시각은 실제 모델 검증에 쓰면 안 됩니다.</p></div>';
}
UI.history=history;
})(globalThis);
