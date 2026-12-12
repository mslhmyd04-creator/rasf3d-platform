const test = require("node:test");
const assert = require("node:assert/strict");
const { quote } = require("../web/pricing.js");

const sample = { material: "PLA", grams: 125, hours: 4, quantity: 1, design: 0, margin: 0.3, delivery: "pickup" };

test("sample applies the margin to the cost and rounds upwards", () => {
  const result = quote(sample);
  assert.equal(result.cost, 8);
  assert.equal(result.total, 11.43);
  assert.equal(quote({ ...sample, margin: 0.2 }).total, 10);
  assert.equal(quote({ ...sample, margin: 0.5 }).total, 16);
});

test("courier is charged once and design time is charged per order", () => {
  const result = quote({ ...sample, quantity: 2, design: 1, delivery: "courier" });
  assert.equal(result.cost, 24);
  assert.equal(result.shipping, 3);
  assert.equal(result.total, 37.29);
});

test("invalid quantities, prices, or margins return no quote", () => {
  for (const input of [{ quantity: 0 }, { quantity: 1.5 }, { grams: NaN }, { margin: 1 }, { material: "CF" }]) {
    assert.equal(quote({ ...sample, ...input }), null);
  }
});
