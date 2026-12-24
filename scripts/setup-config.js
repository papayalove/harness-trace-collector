"use strict";

const { prompt: formatPrompt, activity, hint } = require("./ui");

const defaultTraceServer = "http://10.22.36.145:8080";
const defaultNamespace =
  "https://gitee.pjlab.org.cn/L2/_source/groups/L2/agent-trace/trace-collector-repos/repos/";

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function validEmail(email) {
  email = normalizeEmail(email);
  return email !== "" && !/[\s]/.test(email) && email.includes("@");
}

function traceServerOf(doc) {
  const server = String((doc && doc.traceServer) || "").trim().replace(/\/+$/, "");
  return server || defaultTraceServer;
}

function canonicalNamespace(namespace) {
  const raw = String(namespace || defaultNamespace).trim().replace(/\/+$/, "");
  let url;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  const host = url.host.toLowerCase();
  if (!(host === "gitee.com" || host.endsWith(".gitee.com") || host.startsWith("gitee."))) return raw;
  const parts = url.pathname.split("/").filter(Boolean);
  const source = parts.indexOf("_source");
  if (source > 0 && parts[source + 1] === "groups") {
    const enterprise = parts[0];
    let rest = parts.slice(source + 2);
    if (rest[rest.length - 1] === "-") rest = rest.slice(0, -1);
    if (rest[0] === enterprise) rest = rest.slice(1);
    return `https://${url.host}/${[enterprise, ...rest].join("/")}`;
  }
  return `https://${url.host}/${parts.join("/")}`;
}

function giteeCheck(namespace, token) {
  const canonical = canonicalNamespace(namespace);
  const url = new URL(canonical);
  const parts = url.pathname.split("/").filter(Boolean);
  const host = url.host.toLowerCase();
  if (host === "gitee.com" && parts.length === 1) {
    return {
      url: `https://gitee.com/api/v5/orgs/${encodeURIComponent(parts[0])}`,
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    };
  }
  const group = parts.join("/");
  const api = new URL(`https://${url.host}/api/v8/groups/${encodeURIComponent(group)}`);
  api.searchParams.set("access_token", token);
  return { url: api.toString(), headers: { Accept: "application/json" } };
}

async function verifyTraceToken(server, token, fetchImpl) {
  const response = await fetchImpl(server.replace(/\/+$/, "") + "/v1/identity/verify", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("身份校验失败");
}

function redactToken(text, token) {
  let out = String(text || "");
  const secret = String(token || "").trim();
  if (secret) out = out.split(secret).join("***");
  return out.replace(/access_token=[^&\s]+/gi, "access_token=***");
}

function errorDetail(err, token) {
  const parts = [];
  if (err && err.name === "AbortError") parts.push("请求超时");
  const message = err && err.message ? String(err.message) : String(err || "");
  if (message && !parts.includes(message)) parts.push(message);
  const cause = err && err.cause;
  if (cause) {
    const causeText = String(cause.code || cause.message || cause);
    if (causeText && !parts.includes(causeText)) parts.push(causeText);
  }
  return redactToken(parts.join(": "), token);
}

async function responseBody(response) {
  if (!response || typeof response.text !== "function") return "";
  return String(await response.text()).trim();
}

async function verifyRepoToken(namespace, token, fetchImpl) {
  const check = giteeCheck(namespace, token);
  let response;
  try {
    response = await fetchImpl(check.url, {
      method: "GET",
      headers: check.headers,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(errorDetail(err, token));
  }
  if (!response.ok) {
    let body = "";
    try {
      body = await responseBody(response);
    } catch (err) {
      body = errorDetail(err, token);
    }
    const status = response.status ? "HTTP " + response.status : "请求失败";
    const detail = redactToken(body, token);
    throw new Error(detail ? status + ": " + detail : status);
  }
}

function withAccount(doc, email, traceToken, collectRepoToken) {
  const next = doc && typeof doc === "object" && !Array.isArray(doc) ? { ...doc } : {};
  next.email = normalizeEmail(email);
  next.traceToken = String(traceToken || "").trim();
  next.collectRepoToken = String(collectRepoToken || "").trim();
  if (!String(next.traceServer || "").trim()) next.traceServer = defaultTraceServer;
  if (!String(next.enterpriseNamespace || "").trim()) next.enterpriseNamespace = defaultNamespace;
  return next;
}

async function collectAccount(doc, ask, fetchImpl, onActivity) {
  const note = typeof onActivity === "function" ? onActivity : () => {};
  const server = traceServerOf(doc);
  const namespace = String((doc && doc.enterpriseNamespace) || "").trim() || defaultNamespace;
  let email = "";
  for (;;) {
    const entered = (await ask(existingPrompt("邮箱", doc && doc.email))).trim();
    email = normalizeEmail(entered || (doc && doc.email) || "");
    if (validEmail(email)) break;
    await ask(hint("邮箱格式不对，请重新填写（回车继续）"));
  }
  let traceToken = "";
  for (;;) {
    const entered = (await ask(secretPrompt("traceToken", doc && doc.traceToken))).trim();
    traceToken = entered || String((doc && doc.traceToken) || "").trim();
    if (!traceToken) {
      await ask(hint("traceToken 不能为空（回车继续）"));
      continue;
    }
    try {
      note(activity("正在校验 traceToken…"));
      await verifyTraceToken(server, traceToken, fetchImpl);
      break;
    } catch {
      await ask(hint("身份校验失败，请重新填写 traceToken（回车继续）"));
    }
  }
  let collectRepoToken = "";
  for (;;) {
    const entered = (await ask(secretPrompt("collectRepoToken", doc && doc.collectRepoToken))).trim();
    collectRepoToken = entered || String((doc && doc.collectRepoToken) || "").trim();
    if (!collectRepoToken) {
      await ask(hint("collectRepoToken 不能为空（回车继续）"));
      continue;
    }
    try {
      note(activity("正在校验 collectRepoToken…"));
      await verifyRepoToken(namespace, collectRepoToken, fetchImpl);
      break;
    } catch (err) {
      note(activity(errorDetail(err, collectRepoToken)));
      await ask(hint("collectRepoToken 校验失败，请重新填写（回车继续）"));
    }
  }
  return withAccount(doc, email, traceToken, collectRepoToken);
}

function existingPrompt(label, current) {
  return current ? formatPrompt(label, "已填写，回车保留") + " " : formatPrompt(label) + " ";
}

function secretPrompt(label, current) {
  const hint = current ? "已填写，回车保留，输入可见" : "输入可见";
  return formatPrompt(label, hint) + " ";
}

module.exports = {
  defaultTraceServer,
  defaultNamespace,
  normalizeEmail,
  validEmail,
  traceServerOf,
  canonicalNamespace,
  giteeCheck,
  verifyTraceToken,
  verifyRepoToken,
  redactToken,
  withAccount,
  collectAccount,
};
