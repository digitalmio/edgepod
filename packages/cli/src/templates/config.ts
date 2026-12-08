export const configTemplate = () => `import type { RateLimitOptions } from "@edgepod/server";

// Global limits apply to every function. Per-function entries override the
// global policy. Set a function to false to disable its limit.
export const rateLimit: RateLimitOptions = {
  global: { windowMs: 60_000, max: 120 },
  functions: {
    // createPost: { windowMs: 60_000, max: 10 },
  },
};
`;
