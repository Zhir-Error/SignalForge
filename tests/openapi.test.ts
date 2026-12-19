import ts from "typescript";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

describe("OpenAPI contract", () => {
  it("parses and covers the core authenticated and ingestion workflows", async () => {
    const text = await readFile(
      new URL("../docs/openapi.yaml", import.meta.url),
      "utf8",
    );
    const document: unknown = parse(text);
    expect(document).toMatchObject({
      openapi: "3.1.0",
      info: { title: "SignalForge API" },
      paths: expect.objectContaining({
        "/v1/onboarding": expect.objectContaining({ post: expect.any(Object) }),
        "/v1/ingest/events": expect.objectContaining({
          post: expect.any(Object),
        }),
        "/v1/projects/{projectId}/incidents": expect.objectContaining({
          get: expect.any(Object),
        }),
        "/v1/incidents/{incidentId}/investigations": expect.objectContaining({
          post: expect.any(Object),
        }),
        "/v1/investigations/{investigationId}/cancel": expect.objectContaining({
          post: expect.any(Object),
        }),
        "/v1/investigations/{investigationId}/retry": expect.objectContaining({
          post: expect.any(Object),
        }),
        "/v1/incidents/{incidentId}/verification-runs": expect.objectContaining(
          { post: expect.any(Object) },
        ),
      }),
    });
  });

  it("documents the signed cursor parameters for both incident feeds", async () => {
    const text = await readFile(
      new URL("../docs/openapi.yaml", import.meta.url),
      "utf8",
    );
    const document = parse(text) as {
      paths: Record<
        string,
        {
          get?: {
            parameters?: Array<{ name?: string; in?: string }>;
            responses?: Record<string, unknown>;
          };
        }
      >;
      components: {
        schemas: Record<
          string,
          {
            properties?: Record<string, unknown>;
          }
        >;
      };
    };
    const incidentList =
      document.paths["/v1/projects/{projectId}/incidents"]?.get?.parameters;
    const incidentEvents =
      document.paths["/v1/incidents/{incidentId}/events"]?.get?.parameters;

    expect(incidentList).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "cursor", in: "query" }),
        expect.objectContaining({ name: "limit", in: "query" }),
        expect.objectContaining({ name: "status", in: "query" }),
        expect.objectContaining({ name: "severity", in: "query" }),
      ]),
    );
    expect(incidentEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "cursor", in: "query" }),
        expect.objectContaining({ name: "limit", in: "query" }),
      ]),
    );
    expect(
      document.paths["/v1/projects/{projectId}/incidents"]?.get?.responses,
    ).toHaveProperty("400");
    expect(
      document.paths["/v1/incidents/{incidentId}/events"]?.get?.responses,
    ).toHaveProperty("400");
    expect(
      document.components.schemas.SuccessEnvelope?.properties?.page,
    ).toMatchObject({
      type: "object",
      required: ["hasMore", "nextCursor"],
      properties: {
        hasMore: { type: "boolean" },
        nextCursor: { type: ["string", "null"], maxLength: 2048 },
      },
    });
  });

  it("documents cancellation conflicts for investigations that have started", async () => {
    const text = await readFile(
      new URL("../docs/openapi.yaml", import.meta.url),
      "utf8",
    );
    const document = parse(text) as {
      paths: Record<string, { post?: { responses?: Record<string, unknown> } }>;
    };
    expect(
      document.paths["/v1/investigations/{investigationId}/cancel"]?.post
        ?.responses,
    ).toHaveProperty("409");
  });

  it("documents retry conflicts for investigations that are not eligible", async () => {
    const text = await readFile(
      new URL("../docs/openapi.yaml", import.meta.url),
      "utf8",
    );
    const document = parse(text) as {
      paths: Record<string, { post?: { responses?: Record<string, unknown> } }>;
    };
    expect(
      document.paths["/v1/investigations/{investigationId}/retry"]?.post
        ?.responses,
    ).toHaveProperty("409");
  });
});

it("keeps every registered application method and path in sync with OpenAPI", async () => {
  const documented = parse(
    await readFile(new URL("../docs/openapi.yaml", import.meta.url), "utf8"),
  ).paths as Record<string, Record<string, unknown>>;
  const methods = new Set(["get", "post", "patch", "delete", "put"]);
  const operations = Object.entries(documented)
    .filter(([path]) => !path.startsWith("/api/auth/"))
    .flatMap(([path, entry]) =>
      Object.keys(entry)
        .filter((m) => methods.has(m))
        .map((m) => m + " " + path),
    );
  const routes: string[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const name = node.expression.name.text;
      const first = node.arguments[0];
      if (
        methods.has(name) &&
        node.expression.expression.getText() === "app" &&
        first &&
        ts.isStringLiteral(first)
      ) {
        routes.push(name + " " + first.text.replace(/:(\w+)/g, "{$1}"));
      }
    }
    ts.forEachChild(node, visit);
  }
  for (const file of ["routes.ts", "demo.ts"]) {
    const source = await readFile(
      new URL("../apps/api/src/" + file, import.meta.url),
      "utf8",
    );
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  }
  expect(routes.sort()).toEqual(operations.sort());
});
