import type { Metadata } from "next";
import { GuestCamera } from "@/components/guest-camera";
import { getInvite } from "@/lib/db";
import { remainingGuestPhotos } from "@/lib/guest-photos";
import { readGuest } from "@/lib/guest-token";
import { MARK } from "@/lib/mark";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: `Camera · ${MARK}`,
  robots: { index: false, follow: false },
};

export default async function CameraPage({
  searchParams,
}: {
  searchParams: Promise<{ guest?: string; person?: string }>;
}) {
  const params = await searchParams;
  const token = typeof params.guest === "string" ? params.guest : "";
  const wanted = typeof params.person === "string" ? params.person.replace(/\s+/g, " ").trim() : "";
  const guest = token ? readGuest(token) : null;
  let party: string[] = [];
  if (guest) {
    try {
      const invite = await getInvite(guest.id);
      party = invite?.party.length ? invite.party : guest.party;
    } catch {
      party = guest.party;
    }
  }
  const person =
    party.length === 1
      ? party[0]
      : wanted && party.some((name) => name.toLowerCase() === wanted.toLowerCase())
        ? party.find((name) => name.toLowerCase() === wanted.toLowerCase()) || ""
        : "";
  let remaining = 20;
  if (guest && person) {
    try {
      remaining = await remainingGuestPhotos(guest.id, person);
    } catch {
      remaining = 20;
    }
  }
  return <GuestCamera token={guest ? token : ""} party={party} initialPerson={person} initialRemaining={remaining} />;
}
