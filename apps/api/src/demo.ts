import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { MockInvestigationProvider } from "@signalforge/ai-investigator";
import { telemetryEventSchema } from "@signalforge/contracts";
import {
  evaluateCheckoutConfiguration,
  fingerprintEvent,
  validateInvestigationCitations,
} from "@signalforge/domain";
import { ApiError } from "./security.js";

// The anonymous path has no database handle, customer input, provider key or runner credential.
export async function sampleIncident() {
  const failure = evaluateCheckoutConfiguration(undefined);
  const events = [0, 4, 12].map((seconds) =>
    telemetryEventSchema.parse({
      eventType: "error",
      severity: "error",
      service: "checkout-api",
      environment: "staging",
      occurredAt: new Date(Date.UTC(2026, 0, 1, 10, 2, seconds)).toISOString(),
      message: failure.message,
      attributes: { error_type: failure.code, http_route: "/checkout" },
    }),
  );
  const fingerprints = new Set(
    events.map((e) => fingerprintEvent(e, "checkout-api", "staging")),
  );
  const evidence = events.map((e) => ({
    id: randomUUID(),
    sourceType: "telemetry_event",
    occurredAt: e.occurredAt,
    content: e.message,
    attributes: e.attributes,
    contentHash: createHash("sha256").update(e.message).digest("hex"),
  }));
  const deployment = {
    version: "checkout-v42",
    commitSha: null,
    deployedAt: "2026-01-01T10:00:00.000Z",
    minutesBeforeIncident: 2,
  };
  const mock = new MockInvestigationProvider();
  const incident = {
    id: randomUUID(),
    title: failure.message,
    severity: "error",
    fingerprint: [...fingerprints][0]!,
    firstSeenAt: events[0]!.occurredAt,
    lastSeenAt: events.at(-1)!.occurredAt,
  };
  const response = await mock.investigate(
    {
      investigationId: randomUUID(),
      incident,
      evidence,
      deploymentContext: [deployment],
    },
    AbortSignal.timeout(2000),
  );
  const result = validateInvestigationCitations(
    response.output,
    new Set(evidence.map((e) => e.id)),
  );
  return {
    incident,
    groups: fingerprints.size,
    deployment,
    evidence,
    hypothesis: result.hypotheses[0],
    provider: response.provider,
    synthetic: true,
  };
}

export function registerDemo(app: FastifyInstance) {
  const config = { rateLimit: { max: 30, timeWindow: 60000 } };
  app.get("/v1/demo", { config }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return { data: await sampleIncident(), requestId: request.id };
  });
  app.post<{ Params: { scenario: string } }>(
    "/v1/demo/check/:scenario",
    { config, bodyLimit: 256 },
    async (request) => {
      const scenario = request.params.scenario;
      if (
        !["known-failure", "recovery-check"].includes(scenario) ||
        request.body !== undefined ||
        Object.keys(request.query as object).length
      )
        throw new ApiError(
          400,
          "INVALID_DEMO_CHECK",
          "Choose a registered demo check without custom input.",
        );
      const outcome = evaluateCheckoutConfiguration(
        scenario === "recovery-check"
          ? "postgresql://demo.invalid/checkout"
          : undefined,
      );
      return {
        data: { ...outcome, passed: outcome.status === 200, synthetic: true },
        requestId: request.id,
      };
    },
  );
}
