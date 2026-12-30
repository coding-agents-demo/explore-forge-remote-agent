import assert from "node:assert/strict";
import test from "node:test";

import { isAllowedPushUrl } from "../src/push-notifications.js";

test("allows https webhooks on public hosts", () => {
  for (const url of [
    "https://hooks.example.com/push",
    "https://hooks.example.com:8443/a?b=1",
    "https://8.8.8.8/push",
    "https://172.32.0.1/push",
    "https://[2001:4860:4860::8888]/push",
  ])
    assert.equal(isAllowedPushUrl(url), true, url);
});

test("rejects URLs that are not https or not well formed", () => {
  for (const url of [
    "http://hooks.example.com/push",
    "ftp://hooks.example.com/push",
    "https://user:secret@hooks.example.com/push",
    "not a url",
    "",
  ])
    assert.equal(isAllowedPushUrl(url), false, url);
});

test("rejects loopback, private, link-local, and internal hosts", () => {
  for (const url of [
    "https://localhost/push",
    "https://app.localhost/push",
    "https://metadata.google.internal/push",
    "https://printer.local/push",
    "https://127.0.0.1/push",
    "https://127.1/push",
    "https://0x7f.0.0.1/push",
    "https://2130706433/push",
    "https://0.0.0.0/push",
    "https://10.0.0.5/push",
    "https://172.16.0.1/push",
    "https://172.31.255.255/push",
    "https://192.168.1.1/push",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/push",
    "https://[::1]/push",
    "https://[::]/push",
    "https://[fc00::1]/push",
    "https://[fd12:3456::1]/push",
    "https://[fe80::1]/push",
    "https://[::ffff:127.0.0.1]/push",
    "https://[::ffff:10.0.0.1]/push",
  ])
    assert.equal(isAllowedPushUrl(url), false, url);
});
