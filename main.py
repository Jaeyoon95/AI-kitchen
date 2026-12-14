import sys
import io
sys.stdout = io.TextIOWrapper(sys.stdout.detach(), encoding='utf-8')

print("Smart KDS 인공지능 엔진 가동을 시작합니다.")

#주방의 화구 갯수
Total_burners = 4

#대기 중인 주문 리스트
waiting_orders = []

print(f"현재 화구의 개수 : {Total_burners}개")


# 1. 메뉴 데이터베이스 만들기 (딕셔너리 형태)
# 메뉴명: {"burners": 필요 화구 수, "time": 기본 조리 시간(분)}

MENU_DB = {
    "제육볶음": {"burners": 1, "time": 5},
    "김치찌개": {"burners": 1, "time": 8},
    "계란말이": {"burners": 1, "time": 4}
}

# 2. 주문이 들어왔을 때 처리하는 '함수(Function)' 만들기
def add_order(order_id, menu_name):
    # 메뉴판(MENU_DB)에서 해당 메뉴의 정보 꺼내오기
    menu_info = MENU_DB[menu_name]
    # 필요한 버너 개수와 시간 담겨있음

    # 영수증처럼 주문 내역을 하나로 묶기
    new_order = {
        "order_id": order_id,
        "menu": menu_name,
        "burners_needed": menu_info["burners"],
        "base_time": menu_info["time"]
    }

    # 대기열 리스트에 추가하기 (append)
    waiting_orders.append(new_order)

    # 안내 멘트 출력하기
    print("\n[주문접수] 주문번호 {}: {} (필요화구 {}개, 예상시간 {}분)".format(
        order_id, menu_name, menu_info["burners"], menu_info["time"]
    ))

# 3. 실제로 가상의 주문 3개 넣어보기
add_order(101, "제육볶음")
add_order(102, "김치찌개")
add_order(103, "제육볶음")

print("\n현재 대기 중인 총 주문 수: {}건".format(len(waiting_orders)))