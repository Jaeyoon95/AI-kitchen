# 배송시간 선형회귀 튜닝

루트에서 `python -X utf8 -B delivery_eta/tune.py run` 실행. 결과는 `delivery_eta/output/tuning/metrics.json`, 후보 계수는 같은 폴더의 `candidate.json`. 기존 `model.py` 및 모델 파일과 별도로 유지한다.

- 기본 선형회귀와 거리×교통, 거리 제곱, 교통×피크, 거리×비를 추가한 선형회귀를 비교한다. 표준화한 피처로 Ridge도 시험한다. 시간순 학습 900건/검증 300건에서만 후보를 결정한다. 검증 MAE 차이가 0.01분 이하이면 더 단순한 후보를 고른다.
- 이전 실험의 마지막 300건을 재사용하지 않고 다른 날짜와 시드로 새 테스트를 만든다. 평상시 800건과 비·교통 혼잡 800건을 각각 평가한다. 스트레스 시나리오에는 학습 데이터보다 긴 거리와 다른 혼잡 영향이 있다. 테스트는 후보 선택에 사용하지 않는다.
- MAE/RMSE(분), 5분 이상 짧게 예측한 비율, 우천/혼잡/장거리 결과를 저장한다. 숫자는 가상 데이터에서만 의미가 있다.
- 실측 데이터가 있으면 `python -X utf8 -B delivery_eta/tune.py run --csv measurements.csv --out delivery_eta/output/tuning_real`로 실행하고 최신 날짜를 테스트로 남긴다. 운영 모델은 자동으로 바꾸지 않는다. 기존 배포 웹이나 조리시간 계산에는 반영하지 않았다.
- 후보 추론 예: `python -X utf8 -B delivery_eta/tune.py predict delivery_eta/output/tuning/candidate.json --distance-km 3.2 --traffic 1 --rain 0 --stops 1 --picked-up-at "2026-12-04T18:00:00+09:00"`
