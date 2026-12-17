import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  csvCell,
  maskApiKey,
  maskEmail,
  maskEmailsInText,
  computeConceptWeightSum,
  validateVoiceQuestionForm,
  sortGradebookStudents,
} from "../v2/admin-page.js";

test("admin.html includes noindex, Cognito teacher login, bulk provisioning controls, all 6 accessible tabs, and modals", () => {
  const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  assert.ok(html.includes('name="robots" content="noindex, nofollow"'), "admin.html must have noindex");
  assert.ok(!html.includes("admin-passphrase"), "Legacy passphrase input should be removed");
  assert.ok(!html.includes("wl-config-form"), "Self-signup whitelist form should be removed");
  assert.ok(!html.includes("wl-add-form"), "Self-signup whitelist add form should be removed");
  for (const id of [
    "admin-login-form",
    "admin-login-submit",
    "admin-login-signout",
    "tab-overview",
    "tab-gradebook",
    "tab-keys",
    "tab-packs",
    "tab-coop",
    "tab-voice",
    "panel-overview",
    "panel-gradebook",
    "panel-keys",
    "panel-packs",
    "panel-coop",
    "panel-voice",
    "provision-ids-form",
    "provision-batch-form",
    "provision-results-card",
    "prov-creds-tbody",
    "prov-download-csv-btn",
    "key-tbody",
    "student-drilldown-dialog",
    "voice-editor-dialog",
    "admin-confirm-dialog",
    "ov-export-xlsx-btn",
    "gb-export-xlsx-btn",
    "gb-sort-select",
    "gb-integrity-tbody",
    "admin-mask-emails-btn",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in admin.html`);
  }
  assert.ok(!html.includes("ov-export-csv-btn"), "CSV overview button should be removed");
  assert.ok(!html.includes("gb-export-btn"), "CSV gradebook button should be removed");
  assert.ok(html.includes('value="flags"'), "Missing flags sort option in #gb-sort-select");
  assert.ok(html.includes('id="admin-mask-emails-btn"'), "Missing #admin-mask-emails-btn");
  assert.ok(html.includes('aria-pressed="true"'), "Email masking button must default to aria-pressed=true");
  assert.ok(!html.includes("localStorage"), "admin.html must not embed localStorage hints");
});

test("Service Worker bypasses /Admin/ and /admin.html completely", () => {
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(sw, /url\.pathname\.startsWith\("\/Admin\/"\)/);
  assert.match(sw, /url\.pathname === "\/admin\.html"/);
});

test("admin-page.js pure helpers neutralize CSV formulas, mask keys, and validate Q&A concept weights", () => {
  assert.equal(csvCell("=CMD()"), "'=CMD()");
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell("-evil"), "'-evil");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');

  assert.equal(maskApiKey("abcdefghijklmnop"), "abcd...mnop");
  assert.equal(maskApiKey("short"), "****");

  assert.equal(maskEmail("alice.wong@stu.example.com"), "al***@s***.com");
  assert.equal(maskEmail("240123456@stu.example.com"), "24***@s***.com");
  assert.equal(maskEmail("a@example.com"), "*@e***.com");
  assert.equal(maskEmail("ab@example.edu"), "a*@e***.edu");
  assert.equal(maskEmail("admin"), "admin");
  assert.equal(
    maskEmailsInText("LOCK#alice@stu.example.com#sample and bob@example.org"),
    "LOCK#al***@s***.com#sample and bo***@e***.org",
  );

  assert.equal(computeConceptWeightSum([{ weight: 40 }, { weight: 60 }]), 100);
  const bad = validateVoiceQuestionForm({
    id: "q1",
    serviceId: "s3",
    title: "S3 Test",
    status: "draft",
    prompts: { "en-US": "Prompt?" },
    concepts: [{ id: "c1", description: "Desc", weight: 70 }],
    referenceAnswer: "Answer",
  });
  assert.match(bad || "", /sum to 100/);

  const good = validateVoiceQuestionForm({
    id: "q1",
    serviceId: "s3",
    title: "S3 Test",
    status: "approved",
    prompts: { "en-US": "Prompt?" },
    concepts: [{ id: "c1", description: "Desc", weight: 100 }],
    referenceAnswer: "Answer",
  });
  assert.equal(good, null);
});

test("sortGradebookStudents sorts accurately by rank, integrity flags, last pass time, and email", () => {
  const sample = [
    { email: "slow@example.edu", rank: 2, totalMarks: 40, passedCount: 2, lastPassTimeUtc: "2026-12-15 02:30:00", highFlagCount: 0, integrityFlagCount: 2, totalFailEvents: 4 },
    { email: "beta@example.edu", rank: 3, totalMarks: 20, passedCount: 1, lastPassTimeUtc: "2026-12-15 01:00:00", highFlagCount: 1, integrityFlagCount: 1, totalFailEvents: 0 },
    { email: "fast@example.edu", rank: 1, totalMarks: 40, passedCount: 2, lastPassTimeUtc: "2026-12-15 01:45:00", highFlagCount: 0, integrityFlagCount: 0, totalFailEvents: 0 },
    { email: "zero@example.edu", rank: 4, totalMarks: 0, passedCount: 0, lastPassTimeUtc: "", highFlagCount: 0, integrityFlagCount: 0, totalFailEvents: 0 },
  ];

  assert.deepEqual(
    sortGradebookStudents(sample, "rank").map(s => s.email),
    ["fast@example.edu", "slow@example.edu", "beta@example.edu", "zero@example.edu"],
  );
  assert.deepEqual(
    sortGradebookStudents(sample, "flags").map(s => s.email),
    ["beta@example.edu", "slow@example.edu", "fast@example.edu", "zero@example.edu"],
  );
  assert.deepEqual(
    sortGradebookStudents(sample, "time").map(s => s.email),
    ["beta@example.edu", "fast@example.edu", "slow@example.edu", "zero@example.edu"],
  );
  assert.deepEqual(
    sortGradebookStudents(sample, "email").map(s => s.email),
    ["beta@example.edu", "fast@example.edu", "slow@example.edu", "zero@example.edu"],
  );
});

test("admin-page.js includes AWS Account Unbind action and permanent Account Change History table", () => {
  const js = readFileSync(new URL("../v2/admin-page.js", import.meta.url), "utf8");
  assert.match(js, /unbind-aws-account/);
  assert.match(js, /id:\s*"sd-unbind-aws-btn"/);
  assert.match(js, /id:\s*"sd-unbind-reason"/);
  assert.match(js, /keyword:\s*"UNBIND"/);
  assert.match(js, /awsAccountHistory/);
  assert.match(js, /Account Change History/);
});
