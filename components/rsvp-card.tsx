"use client";

import { useState } from "react";

function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function invitedPeople(partyNames: string[] | null, name: string | null) {
  return partyNames?.length ? partyNames : name ? [name] : [];
}

function comingSeed(invited: string[], savedNames: string[] | null, replied: boolean) {
  if (!replied || !savedNames?.length) return invited.map(() => true);
  const pool = savedNames.map((item) => item.trim().toLowerCase());
  const chosen = invited.map((person) => {
    const at = pool.indexOf(person.trim().toLowerCase());
    if (at < 0) return false;
    pool.splice(at, 1);
    return true;
  });
  return chosen.some(Boolean) ? chosen : invited.map(() => true);
}

export function RsvpCard({
  token,
  name,
  partyNames,
  savedNames,
  fromInvitation = false,
}: {
  token: string | null;
  name: string | null;
  partyNames: string[] | null;
  savedNames: string[] | null;
  fromInvitation?: boolean;
}) {
  const replied = Boolean(savedNames && savedNames.length);
  const invited = invitedPeople(partyNames, name);
  const saved = replied
    ? invited.filter((person) => (savedNames ?? []).some((item) => item.trim().toLowerCase() === person.trim().toLowerCase()))
    : [];
  const [coming, setComing] = useState<boolean[]>(() => comingSeed(invited, savedNames, replied));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lookup, setLookup] = useState("");
  const [done, setDone] = useState<{ names: string[]; headcount: number } | null>(
    saved.length ? { names: saved, headcount: saved.length } : null,
  );

  function chosenNames(flags = coming) {
    return invited.filter((_, index) => flags[index]);
  }

  async function findName(event: React.FormEvent) {
    event.preventDefault();
    const typed = lookup.trim();
    if (!typed) {
      setError("Type your first name and last name.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/invitation-name", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: typed }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; token?: string } | null;
      if (!res.ok || !data?.token) {
        setError(data?.error || "That name is not on the invitation list.");
        return;
      }
      window.location.assign(`/?guest=${encodeURIComponent(data.token)}`);
    } catch {
      setError("Could not open that reply.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!token || !name) return;
    const names = chosenNames();
    if (!names.length) {
      setError("Add back at least one person from your invitation.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/rsvp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, names }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; names?: string[]; headcount?: number } | null;
      if (!res.ok || !data?.names || typeof data.headcount !== "number") {
        setError(data?.error || "Could not save that reply.");
        return;
      }
      setDone({ names: data.names, headcount: data.headcount });
      setComing(comingSeed(invited, data.names, true));
      setEditing(false);
      setConfirmDelete(false);
    } catch {
      setError("Could not save that reply.");
    } finally {
      setBusy(false);
    }
  }

  async function removeReply() {
    if (!token) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/rsvp", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error || "Could not delete that reply.");
        return;
      }
      setDone(null);
      setEditing(false);
      setConfirmDelete(false);
      setComing(invited.map(() => true));
    } catch {
      setError("Could not delete that reply.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rsvp-card" id="rsvp" aria-labelledby="rsvp-title">
      <p className="eyebrow">RSVP</p>
      <h2 id="rsvp-title">Will you be there?</h2>
      <p className="rsvp-note rsvp-deadline">Please reply before March 6. The last day to RSVP is March 6, 2027.</p>
      {done && !editing ? (
        <div className="rsvp-saved">
          <p className="rsvp-done">
            You already replied. {done.headcount} {done.headcount === 1 ? "person" : "people"}: {listNames(done.names)}.
          </p>
          <div className="rsvp-actions">
            <button type="button" className="button" onClick={() => setEditing(true)}>
              Edit reply
            </button>
            <button type="button" className="text-button danger" onClick={() => void removeReply()} disabled={busy}>
              {confirmDelete ? "Confirm delete" : "Delete RSVP"}
            </button>
            {confirmDelete ? (
              <button type="button" className="text-button" onClick={() => setConfirmDelete(false)} disabled={busy}>
                Keep reply
              </button>
            ) : null}
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <form onSubmit={token && name ? submit : findName}>
          {token && name ? (
            <>
              <p className="invite-name">{name}</p>
              <p className="rsvp-note">Remove a name if that person is not coming. You can add that name back.</p>
              <ul className="rsvp-people">
                {invited.map((person, index) => (
                  <li key={`${person}-${index}`} className={coming[index] ? undefined : "is-aside"}>
                    <span>{person}</span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        const next = coming.slice();
                        next[index] = !next[index];
                        setComing(next);
                        setError("");
                      }}
                    >
                      {coming[index] ? "Remove" : "Add back"}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="rsvp-actions">
                <button className="button" type="submit" disabled={busy}>
                  {busy ? "Saving" : done ? "Save changes" : "Send reply"}
                </button>
                {done ? (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setEditing(false);
                      setError("");
                      setComing(comingSeed(invited, done.names, true));
                    }}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </>
          ) : fromInvitation ? (
            <>
              <p className="rsvp-note">Type your first name and last name, as it is written on the invitation list.</p>
              <label>
                <span>First name and last name</span>
                <input
                  type="text"
                  name="invitation-name"
                  value={lookup}
                  maxLength={60}
                  autoComplete="name"
                  required
                  onChange={(event) => setLookup(event.target.value)}
                />
              </label>
              <div className="rsvp-actions">
                <button className="button" type="submit" disabled={busy}>
                  {busy ? "Checking" : "Continue"}
                </button>
              </div>
            </>
          ) : (
            <p className="rsvp-note">Scan the invitation to reply.</p>
          )}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
