((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,heading,money,btn,esc}=UI;
function tableCard(n,orders){
  const quantities={};
  for(const order of orders){
    for(const [key,count] of Object.entries(order.items))quantities[key]=(quantities[key]??0)+count;
  }
  const meals=Object.entries(quantities).sort((a,b)=>b[1]-a[1]);
  const menu=meals.map(([key,count])=>'<span>'+K.MENU[key].name+' <b>×'+count+'</b></span>').join("");
  const total=orders.reduce((sum,o)=>sum+P.total(o),0);
  // 식사 중 = everything served, so the table can be paid; 준비 중 = food still coming.
  const state=!orders.length?"빈 자리":orders.every(o=>P.phase(o)==="served")?"식사 중":"준비 중";
  return '<button class="floor-table '+(orders.length?'occupied':'vacant')+(state==="식사 중"?' eating':'')+'" type="button" data-do="table" data-v="'+n+'" aria-label="테이블 '+n+' '+state+'"><span class="table-cap"><strong>테이블 '+n+'</strong><small>'+state+'</small></span><span class="table-menu">'+(menu||'주문 받기')+'</span>'+
    (orders.length?'<span class="table-foot">'+(state==="식사 중"?'결제':'진행 '+orders.length+'건')+' <b>'+money(total)+'</b></span>':'')+'</button>';
}
UI.hall=({s,aiMode})=>{
  const used=new Set(s.orders.filter(o=>o.channel==="hall"&&P.phase(o)!=="done").map(o=>o.table)).size;
  return (aiMode?UI.aiTabs("hall",s):"")+heading("홀 테이블","사용 중 "+used+" · 빈 자리 "+(P.TABLES.length-used)+" · 테이블을 누르면 결제")+
    '<section class="floor" aria-label="홀 좌석 배치">'+P.TABLES.map(n=>tableCard(n,P.tableOrders(s,n))).join("")+'</section>';
};
// Popup for an occupied table: the bill (menus, prices, total), then 결제 완료, which frees
// the table. Orders still being cooked or not yet served block payment with a short reason.
UI.tableCheckout=(s,n,plan)=>{
  const orders=P.tableOrders(s,n),total=orders.reduce((sum,o)=>sum+P.total(o),0);
  const lines={};
  for(const o of orders)for(const [key,count] of Object.entries(o.items))lines[key]=(lines[key]??0)+count;
  const waiting=orders.filter(o=>P.phase(o)!=="served").length;
  return '<div class="stack checkout">'+
    '<section class="bill" aria-label="테이블 '+n+' 결제 내역"><ul>'+Object.entries(lines).map(([key,count])=>
      '<li><span>'+esc(K.MENU[key].name)+' ×'+count+'</span><b>'+money(P.PRICES[key]*count)+'</b></li>').join("")+'</ul>'+
    '<p class="bill-total"><span>결제 금액</span><strong>'+money(total)+'</strong></p></section>'+
    (waiting?'<p class="bill-wait">서빙 전 주문 '+waiting+'건이 있어요. 모두 서빙한 뒤 결제할 수 있어요.</p>'
      :btn("결제 완료 · "+money(total),"payTable",n,"primary bill-pay","check"))+
    '<div class="formmsg" aria-live="polite"></div>'+
    '<details class="bill-orders"><summary>주문 '+orders.length+'건 보기</summary>'+orders.map(o=>UI.row(s,o,plan)).join("")+'</details>'+
    btn("이 테이블에 주문 추가","tableNew",n,"","plus")+'</div>';
};
})(globalThis);
