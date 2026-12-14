# AI-Kitchen 배송 소요시간 선형회귀

예측 시점은 **픽업 확인 시점**, 목표는 **실제 배달 완료 시각 − 픽업 시각(분)**이다. 기존 웹의 조리/포장 스케줄러는 변경하지 않았다. 주문 시점 고객 ETA에는 나중에 픽업 예상 시각(음식 준비 + 기사 도착 대기 + 인계)을 별도로 계산해, 그 시점에 알 수 있는 입력만으로 예측한 이동시간을 더해야 한다.

## 실행 (AI-kitchen 루트)

```powershell
python -m pip install -r delivery_eta/requirements.txt
python -X utf8 -B delivery_eta/model.py demo
python -X utf8 -B delivery_eta/model.py predict delivery_eta/output/synthetic_model.json --distance-km 3.2 --traffic 1 --rain 0 --stops 1 --picked-up-at "2026-12-04T18:00:00+09:00"
python -X utf8 -B delivery_eta/model.py foodhub food_order.csv
python -X utf8 -B -m unittest discover -s delivery_eta -v
```

`demo`는 시드가 고정된 가상 주문 1,500건을 CSV로 만들고, 날짜순으로 18일(학습)·6일(검증)·6일(테스트) 나눈다. 비교 기준은 학습 데이터의 중앙값을 항상 예측하는 모델이다. MAE와 RMSE는 분 단위, `underby_5min_pct`는 5분 이상 짧게 예측한 비율이다. 동일 테스트에서 학습 기간을 늘린 실험도 출력한다(가상 실험이라 실전 개선이나 매번 단조 개선을 보장하지 않는다). JSON에 계수·입력 순서·평가 결과를 저장하므로 웹 연동 전에도 추론 명령으로 실행할 수 있다.

## 실측 데이터로 다시 학습

```csv
picked_up_at,delivered_at,distance_km,traffic_index,rain,stops_before_dropoff
2026-11-30T18:10:00+09:00,2026-11-30T18:34:00+09:00,3.2,1,0,1
```

한 행에 완료 주문 한 건만 넣고 최소 5일의 주문을 수집한다. `distance_km`는 픽업할 때 알 수 있는 예상 도로거리(실제 이동거리 아님), `traffic_index`는 0 원활/1 보통/2 혼잡, `rain`은 0/1, `stops_before_dropoff`는 그 시점에 알려진 선행 경유 수다. 피크/주말은 픽업 시각의 한국 시간으로 파생한다. 미래 이벤트인 실제 배달완료 시각은 정답 계산에만 쓴다. 연락처·주소·기사 식별자는 불필요하다.

```powershell
python -X utf8 -B delivery_eta/model.py train measurements.csv --model delivery_eta/output/candidate.json
```

재학습은 데이터가 쌓일 때 위 명령으로 실행한다. 현재는 자동 재학습·배포를 하지 않는다. 실서비스에서 후보를 채택할 때는 기존 모델과 **같은** 최근 미사용 기간으로 비교한 뒤 승격한다. 최근 기간에서 성능이 떨어지면 기존 모델을 유지한다. 합성 데이터로 학습된 계수를 운영에 쓰지 않는다.

## 데이터 후보

- 저장소의 `food_order.csv`: 거리, 교통, 픽업 시각, 경유 수가 없어 전체 모델의 외부 검증에 사용할 수 없다. `foodhub` 명령은 별개의 주중/주말 단일 변수 모델과 중앙값을 비교한다. 이 표에는 주문 시각이 없어 이 진단만 고정 랜덤 분할을 사용한다.
- [Meituan × INFORMS 실제 음식 배달 연구 데이터](https://github.com/meituan/Meituan-INFORMS-TSL-Research-Challenge): 픽업/도착 이벤트 정의를 원문에서 확인하고 같은 단위로 변환할 경우 외부 벤치마크 후보. 피처 정의가 서로 다른 경우 해당 모델을 따로 적합하고 최근 날짜를 홀드아웃해야 한다. 비상업 연구용이며 원본은 웹이나 프로젝트에 재배포하지 않는다. 이번 실행에 원본을 사용하지 않았다.
