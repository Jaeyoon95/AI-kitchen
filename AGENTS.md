# AI-Kitchen 작업 범위

- 사용자 요청의 파트 이름/번호를 \`작업-메뉴.md\`에서 찾는다. 해당 파트와 필요한 연결 지점만 수정하고, 다른 파트가 바뀌어야 하면 그 이유를 작업 결과에 적는다.
- \`docs/\`의 기존 기획 문서는 변경하지 않는다. 로컬 작업을 끝냈다고 해서 배포본을 덮어쓰지 않는다.
- UI는 \`web/dist/ui/\`와 CSS, 주문 규칙은 \`orders.js\`, 주방 준비시간은 \`engine.js\`, 배달 도착 예측은 \`delivery.js\` 및 \`delivery_eta/\`, 저장과 내보내기는 \`storage.js\`와 \`records.js\`부터 확인한다. \`pos.js\`와 \`app.js\`는 연결부다.
- ETA는 주방 준비시간과 픽업 이후 주행시간을 구분한다. 가상 데이터 성능을 실제 성능이라 부르지 않는다.
- 회귀 테스트: \`node --test web/test-engine.cjs web/test-pos.cjs web/test-app.cjs\`. 변경한 기능과 사용자가 확인할 화면/순서를 함께 보고한다.
