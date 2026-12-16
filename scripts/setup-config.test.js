"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validEmail,
  canonicalNamespace,
  giteeCheck,
  withAccount,
  collectAccount,
} = require("./setup-config");

test("email accepts a trimmed address", () => {
  assert.equal(validEmail(" User@Example.com "), true);
  assert.equal(validEmail("not-an-email"), false);
});

test("default namespace becomes the enterprise group path", () => {
  const canonical = canonicalNamespace(
    "https://gitee.pjlab.org.cn/L2/_source/groups/L2/agent-trace/trace-collector-repos/repos/"
  );
  assert.equal(canonical, "https://gitee.pjlab.org.cn/L2/agent-trace/trace-collector-repos/repos");
  const check = giteeCheck(canonical, "repo-token");
  assert.equal(
    check.url,
    "https://gitee.pjlab.org.cn/api/v8/groups/L2%2Fagent-trace%2Ftrace-collector-repos%2Frepos?access_token=repo-token"
  );
});

test("account answers keep the other config fields", () => {
  const next = withAccount({ pushEveryN: 1, traceServer: "https://trace.example" }, "A@B.c", "td3_token", "repo-token");
  assert.equal(next.email, "a@b.c");
  assert.equal(next.traceToken, "td3_token");
  assert.equal(next.collectRepoToken, "repo-token");
  assert.equal(next.pushEveryN, 1);
  assert.equal(next.traceServer, "https://trace.example");
});

test("collection retries until both checks pass", async () => {
  const answers = ["bad", "", "User@Example.com", "bad-token", "", "good-token", "repo-token"];
  let identityTries = 0;
  const doc = await collectAccount({}, async () => answers.shift() ?? "", async (url) => {
    if (String(url).includes("/v1/identity/verify")) {
      identityTries += 1;
      return { ok: identityTries > 1 };
    }
    return { ok: String(url).includes("access_token=repo-token") };
  });
  assert.equal(doc.email, "user@example.com");
  assert.equal(doc.traceToken, "good-token");
  assert.equal(doc.collectRepoToken, "repo-token");
  assert.equal(identityTries, 2);
});
