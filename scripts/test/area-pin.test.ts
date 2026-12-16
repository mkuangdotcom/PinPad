import assert from "node:assert/strict";
import test from "node:test";
import { hasAreaOnlyPin } from "../../lib/area-pin";

test("treats Mudah pins as area pins unless moved by hand, and other sources by their flag", () => {
  assert.equal(hasAreaOnlyPin({ source: "mudah" }), true);
  assert.equal(hasAreaOnlyPin({ source: "mudah", pinPrecision: null }), true);
  assert.equal(hasAreaOnlyPin({ source: "mudah", pinPrecision: "area" }), true);
  assert.equal(hasAreaOnlyPin({ source: "mudah", pinPrecision: "manual" }), false);
  assert.equal(hasAreaOnlyPin({ source: "ibilik", pinPrecision: "area" }), true);
  assert.equal(hasAreaOnlyPin({ source: "ibilik", pinPrecision: null }), false);
  assert.equal(hasAreaOnlyPin({ source: "speedhome" }), false);
});
