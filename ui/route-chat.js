((root)=>{
"use strict";
const counts={한:1,하나:1,두:2,둘:2,세:3,셋:3,네:4,넷:4};
const count=value=>counts[value]??Number(value);
function extract(message,base){
  const text=message.normalize("NFKC").toLowerCase();
  const route={...base},found=[];
  const distance=text.match(/(-?\d+(?:\.\d+)?)\s*(킬로미터|킬로|키로|km|미터|m(?![a-z]))/);
  if(distance){
    const km=Number(distance[1])*(["미터","m"].includes(distance[2]) ? .001 : 1);
    if(km<.1||km>50)throw Error("주행 거리를 0.1~50km로 입력해 주세요.");
    route.km=Number(km.toFixed(3));found.push("거리 "+route.km+"km");
  }
  let traffic;
  const road="(?:차량|차|길|도로|교통)(?:\\s*상황)?[가이은는도 ]*(?:(?:지금|너무|매우|좀|많이|아주|별로)\\s*)?";
  if(new RegExp(road+"(?:안\\s*막|막히지\\s*않|원활|한산|뚫)").test(text)||/(?:^|[,.\s])원활(?:$|[,.\s])/.test(text))traffic=0;
  else if(new RegExp(road+"(?:막|혼잡|정체|복잡)").test(text)||/(?:^|[,])\s*(혼잡|정체)(?:$|[,.\s])/.test(text))traffic=2;
  else if(/교통[이가은는 ]*보통|보통[인 ]*교통/.test(text))traffic=1;
  if(traffic!==undefined){route.traffic=traffic;found.push("교통 "+["원활","보통","혼잡"][traffic]);}
  const noRain=/비[가는도은 ]*(?:안\s*(?:오|와|옴|내)|없|그[쳤침]|오지\s*않)/;
  const noSnow=/눈[이가은는도 ]*(?:안\s*(?:오|와|옴|내)|없|그[쳤침]|오지\s*않)/;
  const rain=!noRain.test(text)&&/비[가는도은 ]*(?:오|올|와|옴|내[리림려])|빗길|폭우|우천|(?:^|[,])\s*비\s*(?:$|[,])/.test(text);
  const snow=!noSnow.test(text)&&/눈[이가은는도 ]*(?:오|올|와|옴|내[리림려])|눈길|폭설|강설|진눈깨비|(?:^|[,])\s*눈\s*(?:$|[,])/.test(text);
  if(rain||snow||noRain.test(text)||noSnow.test(text)||/눈\s*·?\s*비\s*없|강수\s*없|기본\s*날씨|맑[음아고]|흐[림려]/.test(text)){
    route.rain=Number(rain&&!snow);
    route.snow=Number(snow);
    found.push("날씨 "+(snow?"눈":rain?"비":"기본"));
  }
  const stops=text.match(/경유(?:지)?[는가를 ]*(-?\d+|한|두|세|네|하나|둘|셋|넷)/)
    ??text.match(/(-?\d+|한|두|세|네)\s*(?:곳|군데|번|집)\s*(?:을\s*)?(?:경유|들[렀러리릴])/);
  if(/경유(?:지)?[가 는]*없|무경유|경유\s*없이|직행/.test(text)||stops){
    route.stops=stops?count(stops[1]):0;
    if(route.stops<0||route.stops>20)throw Error("경유지는 0~20곳으로 입력해 주세요.");
    found.push("경유 "+route.stops+"곳");
  }
  // Require pickup context so that a customer's requested arrival time cannot become the pickup time.
  const dayPattern="(오늘|내일|모레|[월화수목금토일]요일|\\d{4}-\\d{2}-\\d{2})?";
  const clockPattern="((?:오전|오후|저녁|아침)?\\s*\\d{1,2}(?::\\d{2}|시(?:\\s*\\d{1,2}분|\\s*반)?))";
  const pickup=text.match(new RegExp("픽업(?:\\s*(?:예정|시각|시간))?[은는이가 을를:]*"+dayPattern+"\\s*"+clockPattern))
    ??text.match(new RegExp(dayPattern+"\\s*"+clockPattern+"\\s*에?\\s*픽업"));
  if(pickup){
    const [,day,time]=pickup;
    const [,period,h,m]=time.trim().match(/^(오전|오후|저녁|아침)?\s*(\d+)(?:시|:)\s*(\d+|반)?/);
    let hour=Number(h);
    const minute=m==="반"?30:Number(m??0);
    if(hour>23||minute>59||(period&&(hour<1||hour>12)))throw Error("픽업 시각을 확인해 주세요.");
    if(period)hour=hour%12+(/오후|저녁/.test(period)?12:0);
    let date=base.when.slice(0,10);
    if(day){
      const stamp=new Date(date+"T00:00:00Z");
      if(day.includes("-")){
        const parsed=new Date(day+"T00:00:00Z");
        if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==day)throw Error("픽업 날짜를 확인해 주세요.");
        date=day;
      }else{
        const days=day.endsWith("요일")?("일월화수목금토".indexOf(day[0])-stamp.getUTCDay()+7)%7:({오늘:0,내일:1,모레:2})[day];
        stamp.setUTCDate(stamp.getUTCDate()+days);date=stamp.toISOString().slice(0,10);
      }
    }
    route.when=date+"T"+String(hour).padStart(2,"0")+":"+String(minute).padStart(2,"0");
    found.push("픽업 "+route.when.replace("T"," "));
  }
  if(!found.length)throw Error("인식한 배달 조건이 없어요. 예를 들어 ‘거리 3km, 경유 한 곳’처럼 입력해 주세요.");
  return {inputs:route,summary:found.join(" · ")};
}
root.KitchenUI.extractRoute=extract;
})(globalThis);
