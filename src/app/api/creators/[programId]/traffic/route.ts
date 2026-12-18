import { NextResponse } from "next/server";
import { CreatorError, errorResponse, getCreatorProgram } from "@/lib/creator/server";
import { getGa4SessionsByCampaignId } from "@/lib/ga4";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request, { params }: { params: Promise<{ programId: string }> }) {
  try {
    const auth = await getCreatorProgram((await params).programId);
    const days = Number(new URL(request.url).searchParams.get("days") ?? "14");
    if (![7, 14, 30, 60].includes(days)) throw new CreatorError("조회 기간을 확인해 주세요.");
    const propertyId = auth.project.ga4PropertyId;
    const headers = { "Cache-Control": "private, no-store" };
    if (!propertyId) return NextResponse.json({ status: "unconfigured" }, { headers });

    const links = await prisma.creatorLink.findMany({
      where: { participant: { programId: auth.programId, withdrawnAt: null } },
      select: { code: true },
    });
    const to = new Date();
    const from = new Date(to.getTime() - (days - 1) * 86400000);
    const sessions = await getGa4SessionsByCampaignId({
      propertyId, campaignIds: links.map(({ code }) => code), from, to,
    });
    return NextResponse.json(sessions === null ? { status: "unavailable" } : { status: "ready", sessions }, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
