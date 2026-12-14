# AI-Kitchen

작업을 기능별로 맡기는 방법: [AI-Kitchen 작업 메뉴](작업-메뉴.md)

웹 데모: [비공개 사이트](https://ai-kitchen-shift-lab.imjy54.chatgpt.site) · 로컬 실행 및 최신 POS 안내: [web/POS-README.md](web/POS-README.md)
초기 Shift Lab 작업 기록: [web/작업정리.md](web/작업정리.md)

- `web/`: 운영 보드, 스케줄러, 테스트, 정적 배포물
- `baseline/`: 기존 Python 터미널 베이스라인
- `docs/`: 기존 기획안과 기능 명세 (이번 작업에서 변경 없음)

## 이전 프로젝트 메모

# AI-kitchen

# 🍳 Smart Kitchen KDS (Intelligent Auto-Throttling POS
주방의 물리적 자원(화구, 메뉴별 조리 시간)을 실시간으로 계산하여, 배달 플랫폼의 주문 수락 시간을 지능적으로 조절하는 환경 고려형 자동 수락 시스템입
## 🚀 핵심 기능 (Milestones)
- Phase 1: 가상 주문 생성기 및 주방 화구 모니터링 UI 구축
- Phase 2: 화구 점유 기반 실시간 대기 시간 계산 알고리즘 구현
- Phase 3: 과거 조리 데이터를 반영한 가중치 보정 AI 로직 적용

- 주문 들어오면 (입력) -> 남은 화구 갯수 계산, 해당 요리들의 조리시간, 밀린 주문 수 다 고려하여 계산 진행 -> 자동 시간 측정 및 수락
## 🛠️ Tech Stack
- Frontend: (정해지는 대로 채워 넣을 예정)
- Backend: (정해지는 대로 채워 넣을 예정)