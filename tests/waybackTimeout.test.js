import test from "node:test";
import assert from "node:assert/strict";
import { scanWaybackCreator } from "../src/lib/waybackRepository.js";

test("Wayback request timeout remains active while reading the response body", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";

  try {
    await assert.rejects(
      scanWaybackCreator("vmogsurmom", {
        timeoutMs: 10,
        fetchFn: async (_url, { signal }) => ({
          status: 200,
          ok: true,
          text: () => new Promise((_resolve, reject) => {
            const onAbort = () => {
              const error = new Error("The operation was aborted.");
              error.name = "AbortError";
              reject(error);
            };
            if (signal.aborted) onAbort();
            else signal.addEventListener("abort", onAbort, { once: true });
          }),
        }),
      }),
      (error) =>
        error.status === 504 &&
        /timed out/.test(error.message)
    );
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});
