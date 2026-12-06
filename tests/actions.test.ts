import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveCareActions } from "../src/actions.ts";
import type { Device, Warranty } from "../src/domain.ts";

const now = "2026-11-11";
const warranty = (
  expiry: string,
  state: Warranty["state"] = "confirmed",
  item = "본체",
): Warranty => ({
  item,
  start: "2026-01-01",
  expiry,
  state,
  source: "",
  checkedAt: now,
  note: "",
});
function device(id: string, changes: Partial<Device> = {}): Device {
  return {
    id,
    name: id,
    model: "Test",
    brand: "기타",
    category: "phone",
    country: "대한민국",
    condition: "new",
    purchaseDate: "2026-01-01",
    store: "",
    price: 100000,
    serial: "",
    warranty: [warranty("2027-01-01")],
    repairs: [],
    receipt: { name: "주문내역", text: "상품명: Test", createdAt: now },
    ...changes,
  };
}

test("samples never create tasks and complete records have no task", () => {
  assert.deepEqual(
    deriveCareActions(
      [device("sample", { demo: true, warranty: [] }), device("complete")],
      now,
    ),
    [],
  );
});

test("one task per device, sorted by expiry then warranty check then receipt", () => {
  const actions = deriveCareActions(
    [
      device("receipt", { receipt: undefined }),
      device("check", {
        warranty: [warranty("2026-11-12", "needs-check")],
        receipt: undefined,
      }),
      device("later", {
        warranty: [warranty("2026-12-11", "estimated")],
        receipt: undefined,
      }),
      device("today", { warranty: [warranty(now)], receipt: undefined }),
    ],
    now,
  );
  assert.deepEqual(
    actions.map((a) => [a.device.id, a.kind]),
    [
      ["today", "expiring"],
      ["later", "expiring"],
      ["check", "warranty-check"],
      ["receipt", "receipt"],
    ],
  );
  assert.equal(actions[0].days, 0);
  assert.match(actions[0].description, /오늘/);
  assert.equal(actions[1].days, 30);
  assert.match(actions[1].description, /예상/);
});

test("earliest battery or repair warranty is used instead of later body warranty", () => {
  const withRepair = device("repair", {
    warranty: [
      warranty("2027-01-01"),
      warranty("2026-11-15", "estimated", "배터리"),
    ],
    repairs: [
      {
        id: "repair-1",
        date: "2026-10-11",
        part: "화면",
        cost: 10000,
        note: "",
        warrantyExpiry: "2026-11-12",
      },
    ],
  });
  const action = deriveCareActions([withRepair], now)[0];
  assert.equal(action.days, 1);
  assert.match(action.description, /수리 후 · 화면/);
  const battery = deriveCareActions([{ ...withRepair, repairs: [] }], now)[0];
  assert.equal(battery.days, 4);
  assert.match(battery.description, /배터리 예상/);
});

test("expired, invalid and more than 30 days away are not urgent", () => {
  assert.deepEqual(
    deriveCareActions(
      [
        device("expired", { warranty: [warranty("2026-11-10")] }),
        device("invalid", { warranty: [warranty("2026-02-31")] }),
        device("future", { warranty: [warranty("2026-12-12")] }),
      ],
      now,
    ),
    [],
  );
});

test("missing warranty is a check task and empty receipt metadata is not evidence", () => {
  const actions = deriveCareActions(
    [
      device("no warranty", { warranty: [] }),
      device("empty", {
        receipt: { name: "영수증", text: " \n ", uri: " ", createdAt: now },
      }),
      device("photo", {
        receipt: {
          name: "영수증",
          uri: "data:image/png;base64,AA==",
          createdAt: now,
        },
      }),
    ],
    now,
  );
  assert.deepEqual(
    actions.map((a) => [a.device.id, a.kind]),
    [
      ["no warranty", "warranty-check"],
      ["empty", "receipt"],
    ],
  );
});

test("product labels do not satisfy the purchase proof task", () => {
  const action = deriveCareActions(
    [
      device("label-only", {
        receipt: {
          name: "제품 라벨.txt",
          kind: "label",
          text: "모델명: Test",
          createdAt: now,
        },
      }),
    ],
    now,
  )[0];
  assert.equal(action.kind, "receipt");
});
