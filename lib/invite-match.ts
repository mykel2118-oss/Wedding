import type { InviteRecord } from "./types";

export type InviteMatch =
  | { kind: "one"; invite: InviteRecord }
  | { kind: "none" }
  | { kind: "many" };

/** A full name, as written on the list. A first name or a family name is not enough. */
export function matchFullName(invites: InviteRecord[], raw: string): InviteMatch {
  const query = raw.replace(/\s+/g, " ").trim().toLowerCase();
  if (!query) return { kind: "none" };
  const hits = invites.filter((invite) =>
    invite.party.some((person) => person.replace(/\s+/g, " ").trim().toLowerCase() === query),
  );
  if (hits.length === 1) return { kind: "one", invite: hits[0] };
  if (hits.length > 1) return { kind: "many" };
  return { kind: "none" };
}
