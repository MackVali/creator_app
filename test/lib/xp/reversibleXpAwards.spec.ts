import { expect, it } from "vitest";
import {
  resolveNextReversibleAwardKeyBase,
  reverseActiveXpAwards,
} from "@/lib/xp/reversibleXpAwards";

it("repairs scoped legacy and scheduled awards exactly once before starting a new cycle", async () => {
  const rows = [
    { user_id: "u", amount: 1, award_key: "item:cycle:2:skill:a", schedule_instance_id: "i" },
    { user_id: "u", amount: 1, award_key: "legacy:skill:a", schedule_instance_id: "i" },
    { user_id: "u", amount: 1, award_key: "other:skill:a", schedule_instance_id: "i" },
    { user_id: "u", amount: 1, award_key: "item2:skill:a", schedule_instance_id: "j" },
    { user_id: "v", amount: 1, award_key: "item:skill:b", schedule_instance_id: "i" },
  ];
  type Row = typeof rows[number];
  const client = {
    from() {
      let result = rows;
      return {
        select() { return this; },
        eq(key: keyof Row, value: string) {
          result = result.filter((row) => row[key] === value);
          return this;
        },
        gt(key: "amount", value: number) {
          result = result.filter((row) => row[key] > value);
          return this;
        },
        like(key: "award_key", prefix: string) {
          result = result.filter((row) => row[key].startsWith(prefix.slice(0, -1)));
          return this;
        },
        in(key: "award_key", keys: string[]) {
          result = result.filter((row) => keys.includes(row[key]));
          return this;
        },
        insert(events: Row[]) {
          rows.push(...events);
          result = events;
          return this;
        },
        then(resolve: (value: { data: Row[] }) => void) { resolve({ data: result }); },
      };
    },
  };
  const request = {
    client: client as unknown as Parameters<typeof reverseActiveXpAwards>[0]["client"],
    userId: "u", occurrenceStem: "item", legacyOccurrenceStems: ["legacy", "legacy"],
    scheduleInstanceId: "i",
  };
  expect((await resolveNextReversibleAwardKeyBase(request)).blockedByActivePositive).toBe(true);
  const first = await reverseActiveXpAwards(request);
  expect(first.insertedReversalKeys.sort()).toEqual([
    "reverse:item:cycle:2:skill:a", "reverse:legacy:skill:a", "reverse:other:skill:a",
  ]);
  expect((await reverseActiveXpAwards(request)).reversed).toBe(0);
  expect(await resolveNextReversibleAwardKeyBase(request)).toMatchObject({
    awardKeyBase: "item:cycle:3", blockedByActivePositive: false, alreadyReversedCount: 3,
  });
});
