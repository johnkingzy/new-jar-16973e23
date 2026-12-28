import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { getUserFromToken, sendOtpEmail, verifyOtp } from "./auth.server";

export const sendOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; origin?: string }) => data)
  .handler(async ({ data }) => {
    return sendOtpEmail(data.email, data.origin);
  });

export const verifyOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string; code: string }) => data)
  .handler(async ({ data }) => {
    return verifyOtp({ email: data.email, code: data.code });
  });

export const verifyLinkFn = createServerFn({ method: "POST" })
  .inputValidator((data: { tokenHash: string }) => data)
  .handler(async ({ data }) => {
    return verifyOtp({ tokenHash: data.tokenHash });
  });

export const getSessionFn = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const req = getRequest();
    const auth = req.headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) return { user: null };
    const token = auth.slice("Bearer ".length).trim();
    if (!token) return { user: null };
    const user = await getUserFromToken(token);
    return { user };
  } catch {
    return { user: null };
  }
});
