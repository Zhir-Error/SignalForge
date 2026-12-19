import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMailer } from "../apps/api/src/mail.js";
import { createAuth } from "../packages/auth/src/index.js";
import { createDatabase } from "../packages/db/src/index.js";

describe("account mail", () => {
  it("sends a fixed-origin invitation link with a fragment and never follows redirects", async () => {
    const mailer = createMailer(
      "https://app.example.test",
      "sender@example.test",
      "test-key",
      async (url, init) => {
        expect(url).toBe("https://api.resend.com/emails");
        expect(init?.redirect).toBe("error");
        const body = JSON.parse(String(init?.body));
        expect(body.to).toEqual(["recipient@example.test"]);
        expect(body.text).toContain(
          "https://app.example.test/invite#token=a%26b",
        );
        expect(body.text).not.toContain("test-key");
        return new Response(null, { status: 200 });
      },
    );
    await mailer.invitation("recipient@example.test", "a&b");
  });
  it("does not expose provider error bodies", async () => {
    const mailer = createMailer(
      "https://app.example.test",
      "sender@example.test",
      "test-key",
      async () => new Response("private detail", { status: 503 }),
    );
    await expect(
      mailer.passwordReset("recipient@example.test", "abc"),
    ).rejects.toThrow(/^MAIL_DELIVERY_FAILED$/);
  });
});

describe.skipIf(!process.env.DATABASE_URL)(
  "PostgreSQL account recovery",
  () => {
    it("uses a single-use reset link, invalidates sessions and accepts only the new password", async () => {
      const database = createDatabase(process.env.DATABASE_URL!);
      const email = randomUUID() + "@example.test";
      const password = randomBytes(20).toString("hex");
      const newPassword = randomBytes(20).toString("hex");
      const sent: string[] = [];
      const mailer = createMailer(
        "https://app.example.test",
        "sender@example.test",
        "test-key",
        async (_url, init) => {
          sent.push(JSON.parse(String(init?.body)).text);
          return new Response(null, { status: 200 });
        },
      );
      const auth = createAuth(database.pool, {
        appBaseUrl: "https://app.example.test",
        apiBaseUrl: "https://api.example.test",
        production: false,
        secret: randomBytes(48).toString("hex"),
        sendPasswordReset: mailer.passwordReset,
      });
      try {
        const signup = await auth.api.signUpEmail({
          body: { name: "Recovery Test", email, password },
          asResponse: true,
        });
        expect(signup.status).toBe(200);
        const headers = new Headers({
          cookie: signup.headers.get("set-cookie")!.split(";")[0]!,
        });
        expect((await auth.api.getSession({ headers }))?.user.email).toBe(
          email,
        );
        const unknown = await auth.api.requestPasswordReset({
          body: { email: randomUUID() + "@example.test" },
        });
        expect(sent).toHaveLength(0);
        const known = await auth.api.requestPasswordReset({ body: { email } });
        expect(known).toEqual(unknown);
        expect(sent).toHaveLength(1);
        const link = new URL(sent[0]!.split("\n\n")[1]!);
        expect(link.origin + link.pathname + link.search).toBe(
          "https://app.example.test/recover",
        );
        const token = new URLSearchParams(link.hash.slice(1)).get("token")!;
        expect(token).toBeTruthy();
        expect(
          await auth.api.resetPassword({ body: { token, newPassword } }),
        ).toMatchObject({ status: true });
        expect(await auth.api.getSession({ headers })).toBeNull();
        await expect(
          auth.api.resetPassword({ body: { token, newPassword: password } }),
        ).rejects.toThrow();
        await expect(
          auth.api.signInEmail({ body: { email, password } }),
        ).rejects.toThrow();
        expect(
          (
            await auth.api.signInEmail({
              body: { email, password: newPassword },
            })
          ).user.email,
        ).toBe(email);
      } finally {
        await database.pool.query('DELETE FROM "user" WHERE email=$1', [email]);
        await database.close();
      }
    });
  },
);
