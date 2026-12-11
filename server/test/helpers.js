// Shared harness for the server test suite (node:test, no extra dependencies).
//
// Each test file boots its OWN server process against its OWN throwaway database
// (created and dropped here), so in-memory rate-limit counters and rows never leak
// between files, and files can run in parallel.
//
// Requirements: DATABASE_URL must point at a LOCAL Postgres (127.0.0.1 / localhost / ::1).
// This helper never starts Postgres and never reads server/.env.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(here, "../index.js");
export const JWT_SECRET = "test";

// So authMiddleware (imported below by tests for signPurposeToken etc.) uses the same secret
// as the spawned server. Must be set before that module is first evaluated.
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = "test";

export const mw = await import("../src/authMiddleware.js");
export const rateLimitMod = await import("../src/rateLimit.js");

// ---- safety: refuse to run against anything but a local database ----
function localDbUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set. Point it at a throwaway LOCAL Postgres to run the tests.");
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL");
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) {
    throw new Error(`Refusing to run: DATABASE_URL host "${u.hostname}" is not local (127.0.0.1/localhost).`);
  }
  return u;
}

function withDb(u, dbName) {
  const c = new URL(u.toString());
  c.pathname = "/" + dbName;
  return c.toString();
}

async function adminClient(u) {
  const c = new pg.Client({ connectionString: withDb(u, "postgres") });
  await c.connect();
  return c;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

/**
 * Boots a fresh database and a server child process.
 * Returns { url, port, dbUrl, api, sql, stop, ... } (see below).
 */
export async function startServer({ env: extraEnv = {} } = {}) {
  const base = localDbUrl();
  const dbName = `declare_test_${process.pid}_${randomBytes(4).toString("hex")}`;
  const admin = await adminClient(base);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const dbUrl = withDb(base, dbName);

  const port = await freePort();
  // cwd is an empty temp dir so dotenv ("dotenv/config") cannot find a server/.env
  const cwd = mkdtempSync(path.join(tmpdir(), "declare-test-"));
  const env = {
    PATH: process.env.PATH,
    HOME: cwd,
    PORT: String(port),
    JWT_SECRET,
    NODE_ENV: "test",
    DATABASE_URL: dbUrl,
    ...extraEnv,
  };
  const child = spawn(process.execPath, [SERVER_ENTRY], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout.on("data", (d) => (logs += d));
  child.stderr.on("data", (d) => (logs += d));
  let exited = false;
  child.on("exit", () => (exited = true));

  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  for (;;) {
    if (exited) throw new Error("server exited during startup:\n" + logs);
    try {
      const r = await fetch(url + "/");
      if (r.ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) {
      child.kill("SIGKILL");
      throw new Error("server did not start in time:\n" + logs);
    }
    await sleep(100);
  }

  const pool = new pg.Pool({ connectionString: dbUrl, max: 2 });
  const sockets = [];
  let ipCounter = 0;
  const salt = 1 + Math.floor(Math.random() * 200);

  const srv = {
    url,
    port,
    dbUrl,
    logs: () => logs,
    /** A fresh IPv4 per call so unrelated tests never share a rate-limit bucket. */
    freshIp() {
      ipCounter++;
      return `10.${salt}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
    },
    /** JSON request helper. Pass `ip` to pin the client IP (via X-Forwarded-For; the server trusts 1 proxy hop). */
    async api(method, p, { token, body, ip, headers: extra } = {}) {
      const headers = { "X-Forwarded-For": ip ?? srv.freshIp(), ...extra };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(url + p, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        /* non-json */
      }
      return { status: res.status, body: json, text, headers: res.headers };
    },
    sql: (text, params) => pool.query(text, params),
    /** Socket.IO client (from client/node_modules); closed automatically in stop(). */
    connect(auth = {}) {
      const s = io(url, { auth, transports: ["websocket"], reconnection: false, forceNew: true });
      sockets.push(s);
      return s;
    },
    async stop() {
      for (const s of sockets) s.close();
      await pool.end().catch(() => {});
      if (!exited) {
        child.kill("SIGTERM");
        await Promise.race([new Promise((r) => child.once("exit", r)), sleep(3000)]);
        if (!exited) child.kill("SIGKILL");
      }
      try {
        const a = await adminClient(base);
        await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await a.end();
      } catch (err) {
        console.error("could not drop test database", dbName, err.message);
      }
      rmSync(cwd, { recursive: true, force: true });
    },
  };
  return srv;
}

// socket.io-client lives in the client package; reuse it instead of adding a dependency.
const clientRequire = createRequire(path.resolve(here, "../../client/package.json"));
const { io } = clientRequire("socket.io-client");

/** Resolves when the socket connects; rejects on connect_error / timeout. */
export function connected(s, ms = 5000) {
  return new Promise((resolve, reject) => {
    if (s.connected) return resolve(s);
    const t = setTimeout(() => reject(new Error("socket connect timeout")), ms);
    s.once("connect", () => (clearTimeout(t), resolve(s)));
    s.once("connect_error", (e) => (clearTimeout(t), reject(e)));
  });
}

/** Resolves with the first matching event payload, or rejects on timeout. */
export function nextEvent(s, event, { ms = 3000, filter = () => true } = {}) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      s.off(event, h);
      reject(new Error(`timed out waiting for "${event}"`));
    }, ms);
    function h(payload) {
      if (!filter(payload)) return;
      clearTimeout(t);
      s.off(event, h);
      resolve(payload);
    }
    s.on(event, h);
  });
}

/** Collects events for `ms` milliseconds and returns them (use to assert "nothing arrived"). */
export async function collect(s, event, ms = 500) {
  const got = [];
  const h = (p) => got.push(p);
  s.on(event, h);
  await sleep(ms);
  s.off(event, h);
  return got;
}

// ---- small domain helpers ----
export function decodeJwt(token) {
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
}

let seq = 0;
export const uniqueEmail = (tag = "u") => `${tag}${Date.now().toString(36)}${++seq}@example.test`;
export const PASSWORD = "hunter22";

export async function makeGuest(srv, displayName) {
  const r = await srv.api("POST", "/api/auth/guest", { body: displayName === undefined ? {} : { displayName } });
  if (r.status !== 201) throw new Error("guest failed " + r.status + " " + r.text);
  return { ...r.body.user, token: r.body.token };
}

export async function registerUser(srv, { displayName = "Player", email = uniqueEmail("r"), password = PASSWORD } = {}) {
  const r = await srv.api("POST", "/api/auth/register", { body: { email, password, displayName } });
  if (r.status !== 201) throw new Error("register failed " + r.status + " " + r.text);
  return { ...r.body.user, token: r.body.token, email, password };
}

export async function claim(srv, token, { email = uniqueEmail("c"), password = PASSWORD, displayName, clientId } = {}) {
  const body = { email, password };
  if (displayName !== undefined) body.displayName = displayName;
  // The browser's clientId tells the server which live sockets are the caller's own
  if (clientId !== undefined) body.clientId = clientId;
  const r = await srv.api("POST", "/api/auth/claim", { token, body });
  return { ...r, email, password };
}
