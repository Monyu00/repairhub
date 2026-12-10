import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const sqlTestsDirectory = join(process.cwd(), "supabase", "tests");
const migrationsDirectory = join(process.cwd(), "supabase", "migrations");

const forbiddenPatterns = [
  /public\.resolve_ticket_new_ticket_eligibility\b/,
  /public\.resolve_ticket_status_eligibility\b/,
  /public\.resolve_ticket_submission_confirmation_eligibility\b/,
  /public\.enqueue_admin_ticket_notification\b/,
  /public\.notification_preference_enabled\s*\(\s*(?:'|NULL)/,
];

const messages = readdirSync(sqlTestsDirectory, { encoding: "utf8", recursive: true })
  .filter((entry) => entry.endsWith(".sql") && !entry.includes("notify_dispatch_contract_smoke.sql"))
  .flatMap((fileName) => {
    const sql: string = readFileSync(join(sqlTestsDirectory, fileName), "utf8");
    return forbiddenPatterns.filter((pattern) => pattern.test(sql)).map((pattern) => `${fileName}: ${pattern.source}`);
  });

test("notification smoke tests use only the dispatch seam or triggers", () => {
  assert.deepEqual(messages, []);
});

test("ticket event dispatch is SQL-internal with a three-argument public seam", () => {
  const migration = readFileSync(
    join(migrationsDirectory, "20261210104505_notify_ticket_event_dispatch_module.sql"),
    "utf8",
  );
  const functionMatch = migration.match(
    /CREATE (?:OR REPLACE )?FUNCTION public\.notify_ticket_event\s*\(([\s\S]*?)\)\s+RETURNS/,
  );
  assert(functionMatch, "Expected the dispatch function definition.");

  const parameters = functionMatch[1];
  assert.equal((parameters.match(/,/g) ?? []).length, 2);
  assert.match(parameters, /p_event_at\s+TIMESTAMPTZ/);
  assert.doesNotMatch(parameters, /p_actor_id|p_assignment_changed/);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.notify_ticket_event/);
});

test("delivery transport trusts dispatch eligibility and event keys", () => {
  const latestTransport = readdirSync(migrationsDirectory)
    .filter((entry) => entry.endsWith(".sql"))
    .sort()
    .map((entry) => ({
      entry,
      match: readFileSync(join(migrationsDirectory, entry), "utf8").match(
        /CREATE OR REPLACE FUNCTION public\.enqueue_notification_delivery\s*\(([\s\S]*?)\)\s+RETURNS/,
      ),
    }))
    .filter((definition) => definition.match)
    .at(-1);
  assert(latestTransport?.match, "Expected the delivery transport definition.");

  const parameters = latestTransport.match[1];
  assert.match(parameters, /p_event_key\s+TEXT/);
  assert.doesNotMatch(parameters, /p_preference_item/);
  assert.doesNotMatch(
    readFileSync(join(migrationsDirectory, latestTransport.entry), "utf8"),
    /notification_preference_enabled/,
  );
  assert.doesNotMatch(
    readFileSync(join(migrationsDirectory, latestTransport.entry), "utf8"),
    /format\(\s*'ticket:%s:%s'/,
  );
});
