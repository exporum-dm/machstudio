import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), links: vi.fn(), sessions: vi.fn() }));
vi.mock("@/lib/creator/server", () => ({
  CreatorError: Error,
  errorResponse: () => new Response(null, { status: 400 }),
  getCreatorProgram: mocks.authorize,
}));
vi.mock("@/lib/prisma", () => ({ prisma: { creatorLink: { findMany: mocks.links } } }));
vi.mock("@/lib/ga4", () => ({ getGa4SessionsByCampaignId: mocks.sessions }));

import { GET } from "./route";

const request = (days: number) => GET(new Request(`https://example.test/traffic?days=${days}&utm_id=foreign`), {
  params: Promise.resolve({ programId: "program" }),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authorize.mockResolvedValue({ programId: "program", project: { ga4PropertyId: "123" } });
  mocks.links.mockResolvedValue([{ code: "cr_a" }, { code: "cr_b" }]);
});

it("reports campaign sessions using only links from the authorized program", async () => {
  mocks.sessions.mockResolvedValue({ cr_a: 5, cr_b: 2 });
  const response = await request(14);
  expect(await response.json()).toEqual({ status: "ready", sessions: { cr_a: 5, cr_b: 2 } });
  expect(mocks.links).toHaveBeenCalledWith({
    where: { participant: { programId: "program", withdrawnAt: null } },
    select: { code: true },
  });
  const [report] = mocks.sessions.mock.calls[0];
  expect(report).toMatchObject({ propertyId: "123", campaignIds: ["cr_a", "cr_b"] });
  expect(report.to.getTime() - report.from.getTime()).toBe(13 * 86400000);
});

it("keeps a GA4 failure distinct from a successful empty report", async () => {
  mocks.sessions.mockResolvedValueOnce(null).mockResolvedValueOnce({});
  expect(await (await request(14)).json()).toEqual({ status: "unavailable" });
  expect(await (await request(14)).json()).toEqual({ status: "ready", sessions: {} });
});

it("does not query GA4 without a connected property", async () => {
  mocks.authorize.mockResolvedValue({ programId: "program", project: { ga4PropertyId: null } });
  expect(await (await request(14)).json()).toEqual({ status: "unconfigured" });
  expect(mocks.sessions).not.toHaveBeenCalled();
});
