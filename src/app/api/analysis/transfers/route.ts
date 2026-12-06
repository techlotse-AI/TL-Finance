import { ApiError } from "@/lib/api/errors";
import { json, routeError } from "@/lib/api/route";
import { requireAuthenticatedContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db/prisma";

const TRANSFER_STATUSES = ["CANDIDATE", "CONFIRMED", "REJECTED"] as const;

const legSelect = {
  select: {
    id: true,
    description: true,
    amount: true,
    currency: true,
    bookingDate: true,
    accountPocket: { include: { account: { select: { name: true } } } },
  },
} as const;

export async function GET(request: Request) {
  try {
    const context = await requireAuthenticatedContext("analysis.read");
    const url = new URL(request.url);
    const requestedStatus = url.searchParams.get("status")?.toUpperCase();
    const status = TRANSFER_STATUSES.find((value) => value === requestedStatus) ?? null;
    if (requestedStatus && !status) {
      throw new ApiError(400, "validation_error", "Unknown transfer status filter.");
    }

    const matches = await prisma.transactionTransferMatch.findMany({
      where: {
        householdId: context.householdId,
        ...(status ? { status } : {}),
      },
      orderBy: [{ confidence: "asc" }, { createdAt: "desc" }],
      take: 200,
      include: { debitTransaction: legSelect, creditTransaction: legSelect },
    });

    return json(matches);
  } catch (error) {
    return routeError(error);
  }
}
