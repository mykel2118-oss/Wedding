import { NextResponse } from "next/server";
import { rateLimit, sameOrigin } from "@/lib/auth";
import { listInvites } from "@/lib/db";
import { signGuest } from "@/lib/guest-token";
import { matchFullName } from "@/lib/invite-match";
import { cleanName } from "@/lib/names";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function caller(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Could not open that reply." }, { status: 403 });
  if (!rateLimit(`invite-name:${caller(req)}`, 30, 60_000)) {
    return NextResponse.json({ error: "Wait a moment, then try that name again." }, { status: 429 });
  }

  let body: { name?: unknown };
  try {
    body = (await req.json()) as { name?: unknown };
  } catch {
    return NextResponse.json({ error: "Could not read that name." }, { status: 400 });
  }

  const name = cleanName(body.name);
  if (!name) return NextResponse.json({ error: "Type your first name and last name." }, { status: 400 });

  let invites: Awaited<ReturnType<typeof listInvites>> = [];
  try {
    invites = await listInvites();
  } catch {
    return NextResponse.json({ error: "Could not open the invitation list." }, { status: 500 });
  }

  const match = matchFullName(invites, name);
  if (match.kind === "none") {
    return NextResponse.json({ error: "That name is not on the invitation list." }, { status: 404 });
  }
  if (match.kind === "many") {
    return NextResponse.json({ error: "That name is on more than one invitation." }, { status: 409 });
  }

  const invite = match.invite;
  return NextResponse.json({
    token: signGuest(invite.id, invite.name, invite.party),
    party: invite.party,
  });
}
