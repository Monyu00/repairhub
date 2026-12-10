import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const sqlTestsDirectory = join(process.cwd(), "supabase", "tests");

const forbiddenPatterns = [
  /public\.resolve_ticket_new_ticket_eligibility\b/,
  /public\.resolve_ticket_status_eligibility\b/,
  /public\.resolve_ticket_submission_confirmation_eligibility\b/,
  /public\.enqueue_admin_ticket_notification\b/,
  /public\.notification_preference_enabled\s*\(\s*(?:'|NULL)/,
];

const messages = readdirSync(sqlTestsDirectory, { recursive: true })
  .filter((entry) => entry.endsWith(".sql") && !entry.includes("notify_dispatch_contract_smoke.sql"))
  .flatMap((fileName) => {
    const sql = readFileSync(join(sqlTestsDirectory, fileName), "utf8");
    return forbiddenPatterns.filter((pattern) => pattern.test(sql)).map((pattern) => `${fileName}: ${pattern.source}`);
  });

test("notification smoke tests use only the dispatch seam or triggers", () => {
  assert.deepEqual(messages, []);
});
