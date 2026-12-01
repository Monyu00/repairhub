import { resolveNextPath } from "./next-path";
import assert from "node:assert/strict";
import test from "node:test";

test("allows same-origin relative paths", () => {
  assert.equal(resolveNextPath("/dashboard/tickets"), "/dashboard/tickets");
  assert.equal(resolveNextPath("/login?error=expired"), "/login?error=expired");
});

test("falls back to dashboard for null or relative fragments", () => {
  assert.equal(resolveNextPath(null), "/dashboard");
  assert.equal(resolveNextPath(""), "/dashboard");
});

test("blocks protocol-relative and absolute URL redirects", () => {
  assert.equal(resolveNextPath("//evil.com"), "/dashboard");
  assert.equal(resolveNextPath("https://evil.com"), "/dashboard");
  assert.equal(resolveNextPath("javascript:alert(1)"), "/dashboard");
});
