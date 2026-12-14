"""A small terminal POS and reproducible demo."""
import argparse
from engine import Kitchen


def tm(minutes):
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def scenario():
    k = Kitchen()
    k.add("101", k.now + 13, {"떡볶이": 1})
    k.start("101:0", "cook")
    k.tick(3)
    k.add("102", k.now + 9, {"떡볶이": 2, "전자레인지 사이드": 1})
    return k


def show(k, employee):
    print(f"시각 {tm(k.now)} | 화구 {k.capacity['화구']}개 | 직원 {len(k.team)}명")
    for order in k.orders.values():
        s = k.summary(order.id)
        actual = "미완료" if s["actual_cook"] is None else tm(s["actual_cook"])
        print(f"#{order.id} {s['status']} | 조리 예상 {tm(s['cook_eta'])}, 실제 {actual}"
              f" | 픽업 준비 {tm(s['display_ready'])} / 약속 {tm(order.promised)}"
              f" | {'지연 ' + str(s['late']) + '분' if s['late'] else '지연 없음'}")
        if s["late"] and s["reasons"]:
            print("  계산 중 확인된 대기:", ", ".join(s["reasons"]))
    print(f"[{employee} 담당]")
    for pos, (key, (start, _, _)) in enumerate(k.recommendations(employee)[:2]):
        task = k.tasks[key]
        label = "진행 중" if task.started is not None else "지금" if start == k.now else "다음(대기)"
        if pos and label == "지금":
            label = "다음"
        print(f"  {label}: {key} {task.label} ({tm(start)})")


def demo():
    k = scenario()
    print("=== 주문 #102 접수: 화구 점유 중 ===")
    show(k, "cook")
    show(k, "pack")
    # Order 102’s packing worker can start the side before a burner becomes free.
    key = k.recommendations("pack")[0][0]
    k.start(key, "pack")
    k.tick(k.tasks[key].minutes)
    k.complete(key)
    k.complete("101:0")  # Record an early, manually observed completion.
    print("\n=== 작업 완료 입력: 화구가 예정보다 일찍 비었음 ===")
    show(k, "cook")


def shell():
    k = scenario()
    employee = "cook"
    help_text = ("show [cook|pack] | add ID PICKUP_IN_MIN MENU QTY | start TASK_ID | "
                 "done TASK_ID | tick MIN | eta ID READY_IN_MIN|auto | priority ID on|off | pickup ID | quit")
    print(help_text)
    show(k, employee)
    while True:
        try:
            parts = input("POS> ").split()
            if not parts:
                continue
            match parts:
                case ["quit"]:
                    return
                case ["show"]:
                    pass
                case ["show", who] if who in k.team:
                    employee = who
                case ["add", oid, pickup, menu, qty]:
                    k.add(oid, k.now + int(pickup), {menu.replace("_", " "): int(qty)})
                case ["start", key]:
                    k.start(key, employee)
                case ["done", key] if k.tasks[key].employee == employee:
                    k.complete(key)
                case ["tick", mins]:
                    k.tick(int(mins))
                case ["eta", oid, "auto"]:
                    k.orders[oid].override = None
                case ["eta", oid, mins] if int(mins) >= 0:
                    k.orders[oid].override = k.now + int(mins)
                case ["priority", oid, ("on" | "off") as value]:
                    k.orders[oid].priority = value == "on"
                case ["pickup", oid]:
                    k.handoff(oid)
                case _:
                    print(help_text)
                    continue
            show(k, employee)
        except (EOFError, KeyboardInterrupt):
            print()
            return
        except (ValueError, KeyError) as exc:
            print(f"입력 확인: {exc}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--interactive", action="store_true")
    args = parser.parse_args()
    shell() if args.interactive else demo()
