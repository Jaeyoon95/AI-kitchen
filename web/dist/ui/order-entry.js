((root)=>{
"use strict";
const UI=root.KitchenUI;
const {K,P,$,esc,money,routes,readRoute,btn,empty}=UI;
UI.createOrderEntry=({modal:M,popup})=>{
let cart={};
function newOrder(channel,table){
  cart={};const hall=channel==="hall";
  const tableOptions='<label class="field" id="tableField" '+(hall?"":"hidden")+' style="'+(hall?"":"display:none")+'">테이블<select name="table">'+P.TABLES.map(n=>'<option value="'+n+'" '+(n===table?"selected":"")+'>'+n+'번</option>').join("")+'</select></label>';
  popup("새 주문 접수",'<form id="newOrder" class="register"><div><div class="fields group"><label class="field">주문 유형<select name="channel">'+[["hall","홀"],["takeout","포장 (매장 픽업)"],["delivery","배달"]].map(([v,n])=>'<option value="'+v+'" '+(v===channel?"selected":"")+'>'+n+'</option>').join("")+'</select></label>'+'<label class="field">준비 목표 (분)<input type="number" name="minutes" min="1" max="120" step="1" value="" placeholder="비우면 AI 예측"></label>'+tableOptions+'</div>'+
    '<div class="group"><h3>메뉴 선택</h3><div class="menu">'+Object.entries(K.MENU).map(([k,x])=>'<button type="button" class="menu-btn" data-do="cart+" data-v="'+k+'"><b>'+esc(x.name)+'</b><small>'+money(P.PRICES[k])+' · 추가</small></button>').join("")+'</div></div>'+
    '<label class="field">요청사항 (선택)<input name="note" maxlength="80" placeholder="예: 소스 따로"></label><details id="routeField" '+(channel!=="delivery"?'hidden':'')+'><summary>배달 예측 입력</summary><p class="muted">기본값은 데모용입니다. 실제 거리와 교통 상황에 맞게 바꾸세요.</p>'+routes()+'</details></div>'+
    '<section class="panel"><h2>주문 목록</h2><div id="cart"></div><div class="formmsg" aria-live="polite"></div><button class="btn primary" type="submit">주방에 주문 보내기</button></section></form>');
  renderCart();
}
function renderCart(){
  const entries=Object.entries(cart);
  $("#cart",M).innerHTML=(entries.length?entries.map(([k,n])=>'<div class="cartline"><b>'+K.MENU[k].name+'</b><span class="qty">'+btn("−","cart-",k,"icon")+'<b>'+n+'</b>'+btn("+","cart+",k,"icon")+'</span></div>').join(""):empty("메뉴를 눌러 추가하세요."))+
   '<div class="total pair"><span>메뉴 합계</span><b>'+money(P.total({items:cart}))+'</b></div>';
}
function changeCart(a,v,el){
    const n=(cart[v]??0)+(a==="cart+"?1:-1);
    if(n>9)throw Error("메뉴당 최대 9개까지 추가할 수 있습니다.");
    if(n>0)cart[v]=n;else delete cart[v];renderCart();
    if(!el.isConnected){const next=[...M.querySelectorAll('[data-v]')].find(b=>b.dataset.v===v&&b.dataset.do===a);next?.focus();}
  }
function toggleChannel(e){
  if(e.target.name==="channel"){
    const hall=e.target.value==="hall";
    $("#tableField",M).hidden=!hall;$("#tableField",M).style.display=hall?"":"none";$("#routeField",M).hidden=e.target.value!=="delivery";
  }
  }
// An empty target lets the AI set the promise from its prediction.
function submitOrder(s,values,policy){
      const channel=values.get("channel"); if(!Object.keys(cart).length)throw Error("메뉴를 하나 이상 추가하세요.");
      const typed=String(values.get("minutes")??"").trim();
      return P.register(s,{items:cart,channel,table:Number(values.get("table")),minutes:typed?Number(typed):null,note:values.get("note"),route:channel==="delivery"?readRoute(values):null},null,policy);
  }
return {newOrder,changeCart,toggleChannel,submitOrder};
};
})(globalThis);
