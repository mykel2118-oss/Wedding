export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 60) return null;
  return name;
}

export function cleanLabel(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 140) return null;
  return name;
}

export function familyLine(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] || name.trim();
  return `${last} Family`;
}

function sameLast(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Invitation names, and the short lines used as the stored label. */
export function invitationLines(party: string[]): { family: string; header: string; label: string } {
  const people = party.map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!people.length) return { family: "", header: "", label: "" };
  if (people.length === 1) {
    const last = people[0].split(" ").pop() || people[0];
    return { family: `${last} Family`, header: people[0], label: people[0] };
  }
  if (people.length === 2) {
    const lasts = people.map((item) => item.split(" ").pop() || item);
    const firsts = people.map((item) => item.split(" ")[0] || item);
    const shared = sameLast(lasts[0], lasts[1]);
    return {
      family: shared ? `${lasts[0]} Family` : `${lasts[0]} and ${lasts[1]} Family`,
      header: `${firsts[0]} and ${firsts[1]}`,
      label: `${people[0]} and ${people[1]}`,
    };
  }
  const lasts = people.map((item) => item.split(" ").pop() || item);
  const shared = lasts.every((item) => sameLast(item, lasts[0]));
  const others = people.length - 1;
  return {
    family: shared ? `${lasts[0]} Family` : `${lasts[0]} Family`,
    header: people[0],
    label: `${people[0]} and ${others} others`,
  };
}

export function uniqueParty(party: unknown): string[] {
  if (!Array.isArray(party)) return [];
  const out: string[] = [];
  for (const item of party) {
    const name = cleanName(item);
    if (!name) continue;
    if (out.some((person) => person.toLowerCase() === name.toLowerCase())) continue;
    out.push(name);
  }
  return out;
}
