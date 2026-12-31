import { afterEach, describe, expect, it } from "vitest";
import { signAuthToken, verifyAuthToken } from "./auth-jwt.server";

const originalSecret = process.env["AUTH_SECRET"];

afterEach(() => {
  if (originalSecret === undefined) delete process.env["AUTH_SECRET"];
  else process.env["AUTH_SECRET"] = originalSecret;
});

describe("AUTH_SECRET", () => {
  it("refuses to sign a session when AUTH_SECRET is unset", async () => {
    delete process.env["AUTH_SECRET"];
    await expect(signAuthToken({ id: "user-1", email: "a@example.com" })).rejects.toThrow(
      /AUTH_SECRET/,
    );
  });

  it("signs and verifies a session when AUTH_SECRET is set", async () => {
    process.env["AUTH_SECRET"] = "test-auth-secret";
    const token = await signAuthToken({ id: "user-1", email: "a@example.com" });
    await expect(verifyAuthToken(token)).resolves.toMatchObject({
      sub: "user-1",
      email: "a@example.com",
    });
  });
});
