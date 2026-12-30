import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { rateLimit, readSession, sameOrigin } from "@/lib/auth";
import { getInvite } from "@/lib/db";
import { addGuestPhoto, listGuestPhotos, listPublicGuestPhotos, remainingGuestPhotos } from "@/lib/guest-photos";
import { readGuest } from "@/lib/guest-token";
import { sniffPhoto } from "@/lib/images";
import { guestName } from "@/lib/live";
import { guestPhotosArePublic } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PHOTO_LIMIT = 4 * 1024 * 1024;

function clientAddress(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (forwarded || req.headers.get("x-real-ip") || "guest").slice(0, 80);
}

export async function GET(req: Request) {
  const session = await readSession();
  const url = new URL(req.url);
  const token = url.searchParams.get("token") || "";
  const person = guestName(url.searchParams.get("person"));
  if (token && person) {
    const guest = readGuest(token);
    if (!guest) return NextResponse.json({ error: "That invitation could not be found." }, { status: 404 });
    const invite = await getInvite(guest.id);
    const party = invite?.party.length ? invite.party : guest.party;
    if (!party.some((name) => name.toLowerCase() === person.toLowerCase())) {
      return NextResponse.json({ error: "That name is not on the invitation list." }, { status: 404 });
    }
    const remaining = await remainingGuestPhotos(guest.id, person);
    return NextResponse.json({ remaining, limit: 20 });
  }
  if (session) return NextResponse.json({ photos: await listGuestPhotos() });
  if (!guestPhotosArePublic()) return NextResponse.json({ photos: [], availableOn: "April 10, 2027" });
  return NextResponse.json({ photos: await listPublicGuestPhotos() });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Could not add that photograph." }, { status: 403 });
  if (!rateLimit(`guest-photo:${clientAddress(req)}`, 80, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many photographs from this connection. Wait a few minutes." }, { status: 429 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Could not read that photograph." }, { status: 400 });
  }

  const token = typeof form.get("token") === "string" ? String(form.get("token")) : "";
  const person = guestName(form.get("person") || form.get("name"));
  const guest = token ? readGuest(token) : null;
  if (!guest || !person) {
    return NextResponse.json({ error: "Type your first name and last name." }, { status: 400 });
  }
  const invite = await getInvite(guest.id);
  const party = invite?.party.length ? invite.party : guest.party;
  const matched = party.find((name) => name.toLowerCase() === person.toLowerCase());
  if (!matched) return NextResponse.json({ error: "That name is not on the invitation list." }, { status: 404 });

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > PHOTO_LIMIT) {
    return NextResponse.json({ error: "That photograph needs to be a smaller JPEG." }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffPhoto(buf);
  if (!sniffed || sniffed.mime !== "image/jpeg") {
    return NextResponse.json({ error: "Use a JPEG photograph." }, { status: 400 });
  }

  try {
    const saved = await addGuestPhoto({
      id: crypto.randomUUID(),
      name: matched,
      inviteId: guest.id,
      person: matched,
      buf,
      width: sniffed.width,
      height: sniffed.height,
    });
    if (saved.albumFull) return NextResponse.json({ error: "The album is full." }, { status: 400 });
    if (saved.full || !saved.photo) {
      return NextResponse.json({ error: "You already have 20 photographs.", remaining: 0 }, { status: 400 });
    }
    if (!guestPhotosArePublic()) {
      return NextResponse.json({ ok: true, remaining: saved.remaining });
    }
    return NextResponse.json({ ok: true, remaining: saved.remaining, photo: saved.photo });
  } catch {
    return NextResponse.json({ error: "Could not add that photograph." }, { status: 500 });
  }
}
