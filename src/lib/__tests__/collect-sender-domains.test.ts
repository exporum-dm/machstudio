import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { collectSenderDomains } from "@/lib/collect-sender-domains";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("lists only verified sending domains for the connected workspace and follows pagination", async () => {
  vi.stubEnv("RESEND_DOMAIN_LOOKUP_API_KEY", "test-key");
  vi.stubEnv("RESEND_DOMAIN_LOOKUP_WORKSPACE_ID", "education");
  vi.stubEnv("COLLECT_EMAIL_SENDER_DOMAINS", "");
  const requests: string[] = [];
  const fetchMock = vi.fn(async (url: URL) => {
    requests.push(url.href);
    return Response.json(url.searchParams.has("after") ? {
      data: [{ name: "k-expo.example", status: "verified" }], has_more: false,
    } : {
      data: [
        { name: "education.example", status: "verified", capabilities: { sending: "enabled" } },
        { name: "verification-pending.example", status: "pending" },
        { id: "last-id", name: "receive-only.example", status: "verified", capabilities: { sending: "disabled" } },
      ],
      has_more: true,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  expect(await collectSenderDomains("other")).toEqual({ state: "not_connected", domains: [] });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await collectSenderDomains("education")).toEqual({ state: "ready", domains: ["education.example", "k-expo.example"] });
  expect(requests[1]).toContain("after=last-id");
});

it("retains the legacy workspace allowlist and reports a sending-only key as unavailable", async () => {
  vi.stubEnv("RESEND_DOMAIN_LOOKUP_API_KEY", "test-key");
  vi.stubEnv("RESEND_DOMAIN_LOOKUP_WORKSPACE_ID", "education");
  vi.stubEnv("COLLECT_EMAIL_SENDER_DOMAINS", JSON.stringify({ partner: ["partner.example"] }));
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ data: [
    { name: "partner.example", status: "verified" }, { name: "education.example", status: "verified" },
  ] })).mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await collectSenderDomains("partner")).toEqual({ state: "ready", domains: ["partner.example"] });
  expect(await collectSenderDomains("education")).toEqual({ state: "unavailable", domains: [] });
});
