"""Deterministic, minute-based demo scheduler. No POS or model dependencies."""
from dataclasses import dataclass, field

RECIPES = {
    "떡볶이": ("조리", "화구", 8, 2),
    "오뎅": ("조리", "화구", 6, 1),
    "전자레인지 사이드": ("포장", "전자레인지", 3, 1),
}
ACTIVE = "진행"
DONE = "완료"


@dataclass
class Task:
    id: str
    order_id: str
    label: str
    role: str
    resource: str
    minutes: int
    depends_on: tuple = ()
    employee: str | None = None
    started: int | None = None
    finished: int | None = None

    @property
    def state(self):
        return DONE if self.finished is not None else ACTIVE if self.started is not None else "대기"


@dataclass
class Order:
    id: str
    accepted: int
    promised: int
    tasks: tuple
    cook_tasks: tuple
    override: int | None = None
    priority: bool = False
    handed_off: int | None = None


@dataclass
class Kitchen:
    capacity: dict = field(default_factory=lambda: {"화구": 1, "전자레인지": 1, "포장대": 1})
    team: dict = field(default_factory=lambda: {"cook": {"조리"}, "pack": {"포장"}})
    now: int = 18 * 60
    tasks: dict = field(default_factory=dict, init=False)
    orders: dict = field(default_factory=dict, init=False)

    def add(self, order_id, promised, items):
        """items: {menu: quantity}; timestamps are demo-clock minutes."""
        if order_id in self.orders or not items or promised < self.now:
            raise ValueError("중복 주문, 빈 장바구니 또는 지나간 픽업 약속")
        for menu, quantity in items.items():
            if menu not in RECIPES or type(quantity) is not int or quantity < 1:
                raise ValueError("메뉴와 수량을 확인하세요")
        created = []

        def task(suffix, label, role, resource, minutes, dependencies=()):
            item = Task(f"{order_id}:{suffix}", order_id, label, role, resource, minutes, dependencies)
            created.append(item)
            return item.id

        prep = task("prep", "포장 용기 준비", "포장", "포장대", 1)
        cooks = tuple(task(str(i), menu, role, resource, base + extra * (qty - 1))
                      for i, (menu, qty) in enumerate(items.items())
                      for role, resource, base, extra in [RECIPES[menu]])
        pack = task("pack", "최종 포장", "포장", "포장대", 2, (prep, *cooks))
        for item in created:
            if self.capacity.get(item.resource, 0) < 1 or not any(item.role in roles for roles in self.team.values()):
                raise ValueError(f"{item.label}: 장비나 담당 직원이 없습니다")
        self.tasks.update((item.id, item) for item in created)
        self.orders[order_id] = Order(order_id, self.now, promised, (*cooks, prep, pack), cooks)

    def _key(self, task, policy, at):
        order = self.orders[task.order_id]
        if policy == "fifo":
            return (not order.priority, order.accepted, order.id, task.id)
        # Orders waiting at least 15 minutes gain priority over fresh orders.
        return (not order.priority, at - order.accepted < 15, order.promised, order.accepted, order.id, task.id)

    def plan(self, policy="pickup"):
        """Return task -> (expected start, finish, assignee), without changing actual state."""
        booked = {}
        reasons = {key: set() for key in self.orders}
        for item in self.tasks.values():
            if item.started is not None:
                end = item.finished if item.finished is not None else max(self.now + 1, item.started + item.minutes)
                booked[item.id] = (item.started, end, item.employee)
        pending = {key for key in self.tasks if key not in booked}
        at = self.now
        while pending:
            active = [self.tasks[key] for key, (start, end, _) in booked.items() if start <= at < end]
            people = {task.id: booked[task.id][2] for task in active}
            used = {res: sum(task.resource == res for task in active) for res in self.capacity}
            ready = [self.tasks[key] for key in pending
                     if all(dep in booked and booked[dep][1] <= at for dep in self.tasks[key].depends_on)]
            for item in sorted(ready, key=lambda t: self._key(t, policy, at)):
                qualified = [person for person, roles in self.team.items() if item.role in roles]
                person = next((person for person in qualified if person not in people.values()), None)
                if used[item.resource] >= self.capacity[item.resource]:
                    reasons[item.order_id].add(f"{item.resource} 대기")
                if person is None:
                    reasons[item.order_id].add(f"{item.role} 담당 직원 대기")
                if used[item.resource] < self.capacity[item.resource] and person is not None:
                    booked[item.id] = (at, at + item.minutes, person)
                    used[item.resource] += 1
                    people[item.id] = person
                    pending.remove(item.id)
            if pending:
                next_ends = [end for _, end, _ in booked.values() if end > at]
                if not next_ends:
                    raise RuntimeError("작업을 배정할 수 없습니다")
                at = min(next_ends)
        return booked, reasons

    def recommendations(self, employee):
        if employee not in self.team:
            raise ValueError("등록된 직원을 선택하세요")
        booked, _ = self.plan()
        own = [(key, info) for key, info in booked.items()
               if info[2] == employee and self.tasks[key].finished is None]
        return sorted(own, key=lambda pair: (pair[1][0], self._key(self.tasks[pair[0]], "pickup", self.now)))

    def start(self, key, employee):
        booked, _ = self.plan()
        item = self.tasks[key]
        start, _, person = booked[key]
        if item.started is not None or start != self.now or person != employee:
            raise ValueError("지금 해당 직원에게 배정된 작업이 아닙니다")
        item.started, item.employee = self.now, employee

    def complete(self, key):
        item = self.tasks[key]
        if item.state != ACTIVE:
            raise ValueError("진행 중인 작업만 완료할 수 있습니다")
        item.finished = self.now

    def tick(self, minutes):
        if minutes < 0:
            raise ValueError("시간은 앞으로만 진행할 수 있습니다")
        self.now += minutes

    def handoff(self, order_id):
        order = self.orders[order_id]
        if order.handed_off is not None or any(self.tasks[key].finished is None for key in order.tasks):
            raise ValueError("준비 완료 후 한 번만 픽업 인계할 수 있습니다")
        order.handed_off = self.now

    def summary(self, order_id, policy="pickup"):
        order = self.orders[order_id]
        booked, reasons = self.plan(policy)
        actual = [self.tasks[key].finished for key in order.cook_tasks]
        cook = max(booked[key][1] for key in order.cook_tasks)
        ready = max(booked[key][1] for key in order.tasks)
        done_cook = max(actual) if all(t is not None for t in actual) else None
        done_ready = all(self.tasks[key].finished is not None for key in order.tasks)
        effective_ready = ready if done_ready or order.override is None else order.override
        return {"cook_eta": cook, "ready_eta": ready, "display_ready": effective_ready,
                "actual_cook": done_cook, "actual_ready": ready if done_ready else None,
                "late": max(0, effective_ready - order.promised), "reasons": sorted(reasons[order_id]),
                "status": "픽업 완료" if order.handed_off is not None else "픽업 대기" if done_ready else "준비 중"}
