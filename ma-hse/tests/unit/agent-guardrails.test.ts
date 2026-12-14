import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/agent/audit", () => ({ writeAgentAuditEvent: vi.fn() }));

import { classifyAgentRunError } from "@/lib/agent/guardrails";

function apiError(status: number, message: string, name = "APIError") {
  return Object.assign(new Error(message), { status, name });
}

describe("classifyAgentRunError", () => {
  it("treats an Anthropic low credit balance as a quota problem, not a rate limit", () => {
    const error = apiError(
      400,
      '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}',
      "BadRequestError",
    );

    expect(classifyAgentRunError(error)).toMatchObject({
      kind: "openai_quota",
      errorCode: "AGENT_PROVIDER_QUOTA_EXHAUSTED",
      status: 503,
    });
  });

  it("treats an Anthropic spend limit as a quota problem", () => {
    const error = apiError(400, "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.");

    expect(classifyAgentRunError(error).errorCode).toBe("AGENT_PROVIDER_QUOTA_EXHAUSTED");
  });

  it("treats an OpenAI insufficient quota 429 as a quota problem", () => {
    const error = apiError(429, "429 You exceeded your current quota, please check your plan and billing details.", "RateLimitError");

    expect(classifyAgentRunError(error).errorCode).toBe("AGENT_PROVIDER_QUOTA_EXHAUSTED");
  });

  it("treats a plain provider 429 as a rate limit", () => {
    const error = apiError(
      429,
      '429 {"type":"error","error":{"type":"rate_limit_error","message":"Number of request tokens has exceeded your per-minute rate limit."}}',
      "RateLimitError",
    );

    expect(classifyAgentRunError(error)).toMatchObject({
      kind: "rate_limit",
      errorCode: "AGENT_PROVIDER_RATE_LIMITED",
      status: 503,
    });
  });

  it("keeps authentication errors separate", () => {
    expect(classifyAgentRunError(apiError(401, "invalid x-api-key")).errorCode).toBe("OPENAI_AUTH_ERROR");
  });
});
