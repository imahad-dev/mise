"""The waiter remembers the last 3 exchanges of a visit; Redis trouble means no memory."""

from src.services import waiter_memory


class FakeRedis:
    def __init__(self):
        self.lists, self.ttl = {}, {}

    async def lrange(self, key, start, end):
        return self.lists.get(key, [])[start:]  # callers always read to the end (-1)

    async def rpush(self, key, value):
        self.lists.setdefault(key, []).append(value)

    async def ltrim(self, key, start, end):
        self.lists[key] = self.lists[key][start:]

    async def expire(self, key, seconds):
        self.ttl[key] = seconds


async def test_keeps_the_last_three_for_two_hours(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(waiter_memory, "redis_client", fake)
    for n in range(5):
        await waiter_memory.remember("s1", {"q": f"q{n}", "a": "a", "ids": [], "safety": False})
    hist = await waiter_memory.load_history("s1")
    assert [h["q"] for h in hist] == ["q2", "q3", "q4"]
    assert fake.ttl["waiter:hist:s1"] == 7200
    assert await waiter_memory.load_history("other") == []


async def test_redis_down_is_no_memory_not_an_error(monkeypatch):
    class Down:
        async def lrange(self, *a):
            raise ConnectionError

        async def rpush(self, *a):
            raise ConnectionError

    monkeypatch.setattr(waiter_memory, "redis_client", Down())
    assert await waiter_memory.load_history("s1") == []
    await waiter_memory.remember("s1", {"q": "x", "a": "y", "ids": [], "safety": False})
