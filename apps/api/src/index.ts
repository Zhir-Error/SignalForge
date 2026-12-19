import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { createAuth } from "@signalforge/auth";
import { createDatabase } from "@signalforge/db";
import { ApiError } from "./security.js";
import { config } from "./config.js";
import { registerDemo } from "./demo.js";
import { createMailer } from "./mail.js";
import { registerRoutes } from "./routes.js";
import {
  InMemoryCounterStore,
  IngestionRateLimiter,
  RedisCounterStore,
} from "./ingestion-rate-limit.js";

const database = createDatabase(config.DATABASE_URL);
const rateLimitRedis = config.REDIS_URL
  ? new Redis(config.REDIS_URL, {
      connectTimeout: 2_000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    })
  : undefined;
const mailer = config.RESEND_API_KEY
  ? createMailer(config.APP_BASE_URL, config.MAIL_FROM, config.RESEND_API_KEY)
  : undefined;
const auth = createAuth(database.pool, {
  secret: config.AUTH_SECRET,
  ...(mailer ? { sendPasswordReset: mailer.passwordReset } : {}),
  apiBaseUrl: config.API_BASE_URL,
  appBaseUrl: config.APP_BASE_URL,
  production: config.NODE_ENV === "production",
});

const app = Fastify({
  logger: {
    level: config.LOG_LEVEL,
    serializers: {
      req: (request: { method: string; url: string }) => ({
        method: request.method,
        url: request.url
          .split("?")[0]!
          .replace(/^\/api\/auth\/.*/, "/api/auth/[redacted]"),
      }),
    },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers.set-cookie",
      ],
      remove: true,
    },
  },
  requestIdHeader: false,
  genReqId: () => randomUUID(),
  bodyLimit: Math.max(config.MAX_EVENT_PAYLOAD_BYTES + 4096, 40_000),
  trustProxy: config.TRUSTED_PROXY_IPS.trim()
    ? config.TRUSTED_PROXY_IPS.split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : false,
});
rateLimitRedis?.on("error", () => {
  app.log.warn(
    { code: "RATE_LIMIT_STORE_UNAVAILABLE" },
    "Redis ingestion rate-limit storage is unavailable",
  );
});

await app.register(cors, {
  origin: config.APP_BASE_URL,
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "content-type",
    "authorization",
    "idempotency-key",
    "x-organization-id",
  ],
});
await app.register(rateLimit, {
  max: 600,
  timeWindow: 60_000,
  keyGenerator: (request) => request.ip,
  ...(rateLimitRedis
    ? {
        redis: rateLimitRedis,
        nameSpace: "signalforge:request-rate-limit:",
      }
    : {}),
  skipOnError: false,
  errorResponseBuilder: (_request, context) =>
    new ApiError(
      429,
      "RATE_LIMITED",
      `Too many requests. Retry in ${Math.ceil(context.ttl / 1000)} seconds.`,
    ),
});
app.addHook("onRequest", async (_request, reply) => {
  reply.header("x-content-type-options", "nosniff");
  reply.header("x-frame-options", "DENY");
  reply.header("referrer-policy", "strict-origin-when-cross-origin");
  reply.header(
    "content-security-policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
});

const ingestionRateLimiter = new IngestionRateLimiter(
  rateLimitRedis
    ? new RedisCounterStore(rateLimitRedis)
    : new InMemoryCounterStore(),
);
registerDemo(app);
await registerRoutes(app, {
  database,
  auth,
  ingestionRateLimiter,
  ...(mailer ? { mailer } : {}),
});

const close = async () => {
  await app.close();
  await database.close();
  if (rateLimitRedis) {
    try {
      await rateLimitRedis.quit();
    } catch {
      rateLimitRedis.disconnect();
    }
  }
};
process.once("SIGINT", () => {
  void close().then(() => process.exit(0));
});
process.once("SIGTERM", () => {
  void close().then(() => process.exit(0));
});

try {
  await app.listen({ host: "0.0.0.0", port: 4000 });
} catch {
  app.log.error(
    { code: "API_START_FAILED" },
    "SignalForge API could not start",
  );
  await database.close();
  process.exitCode = 1;
}
