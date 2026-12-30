"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { InviteRecord } from "@/lib/types";

type HostInvite = InviteRecord & { token: string };

const qrOptions = {
  width: 640,
  margin: 1,
  errorCorrectionLevel: "Q" as const,
  color: { dark: "#2B221C", light: "#F6F0E6" },
};

function invitationUrl(origin: string) {
  const url = new URL("/", origin);
  url.searchParams.set("invitation", "1");
  return url.toString();
}

function download(dataUrl: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function InviteDesk({ initial }: { initial: HostInvite[] }) {
  const [invites, setInvites] = useState(initial);
  const [draft, setDraft] = useState<string[]>([""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [siteQr, setSiteQr] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    const url = invitationUrl(window.location.origin);
    setSiteUrl(url);
    QRCode.toDataURL(url, qrOptions)
      .then(setSiteQr)
      .catch(() => setError("Could not draw the invitation code."));
  }, []);

  const attending = invites.filter((invite) => invite.responded);
  const names = attending.flatMap((invite) => invite.names);

  async function make(event: React.FormEvent) {
    event.preventDefault();
    const people = draft.map((item) => item.trim()).filter(Boolean);
    if (!people.length) {
      setError("Enter a first name and last name.");
      return;
    }
    if (draft.some((item) => !item.trim())) {
      setError("Fill in every name, or remove the empty line.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/invites", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ names: people }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        invite?: HostInvite;
        invites?: HostInvite[];
      } | null;
      if (!res.ok || !data?.invite) {
        setError(data?.error || "Could not add that name.");
        return;
      }
      if (data.invites) setInvites(data.invites);
      setAdded(data.invite.name);
      setDraft([""]);
    } catch {
      setError("Could not add that name.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(invite: HostInvite) {
    if (pendingDelete !== invite.id) {
      setPendingDelete(invite.id);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/invites/${invite.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => null)) as { error?: string; invites?: HostInvite[] } | null;
      if (!res.ok || !data?.invites) {
        setError(data?.error || "Could not remove that invitation.");
        return;
      }
      setInvites(data.invites);
      setPendingDelete(null);
      if (added === invite.name) setAdded("");
    } catch {
      setError("Could not remove that invitation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="invite-desk">
      <p className="eyebrow">Guests</p>
      <h2>Who is coming</h2>
      <p className="headcount">
        <strong>{names.length}</strong> {names.length === 1 ? "person" : "people"} attending
      </p>
      {names.length ? (
        <ul className="name-roll" aria-label="People attending">
          {names.map((person, index) => (
            <li key={`${person}-${index}`}>{person}</li>
          ))}
        </ul>
      ) : (
        <p className="rsvp-note">No replies yet. Every name from a reply is listed here.</p>
      )}

      <h3>Replies</h3>
      {attending.length ? (
        <ul className="rsvp-list">
          {attending.map((invite) => (
            <li key={invite.id}>
              <p>
                <strong>{invite.name}</strong>
                <span>
                  {" "}
                  · {invite.names.join(", ")} · {invite.headcount} {invite.headcount === 1 ? "person" : "people"}
                </span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rsvp-note">The reply list is empty.</p>
      )}

      <form className="add-form" onSubmit={make}>
        <h3>The list</h3>
        <p className="rsvp-note">Add every first name and last name on this invitation. These are the only names that can reply.</p>
        {draft.map((value, index) => (
          <div className="draft-name" key={index}>
            <label>
              <span>{index === 0 ? "First name and last name" : `Person ${index + 1}`}</span>
              <input
                type="text"
                value={value}
                maxLength={60}
                onChange={(event) => {
                  const next = draft.slice();
                  next[index] = event.target.value;
                  setDraft(next);
                }}
              />
            </label>
            {draft.length > 1 ? (
              <button
                type="button"
                className="text-button"
                onClick={() => setDraft(draft.filter((_, at) => at !== index))}
              >
                Remove
              </button>
            ) : null}
          </div>
        ))}
        <div className="add-row">
          <button type="button" className="button" onClick={() => setDraft([...draft, ""])}>
            Add
          </button>
          <button className="button" type="submit" disabled={busy}>
            {busy ? "Adding" : "Add to the list"}
          </button>
        </div>
      </form>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {added ? <p className="rsvp-note">{added} is on the list.</p> : null}

      {invites.length ? (
        <ul className="rsvp-list invite-codes">
          {invites.map((invite) => (
            <li key={invite.id}>
              <p>
                <strong>{invite.name}</strong>
                <span>{invite.responded ? " · replied" : " · waiting"}</span>
              </p>
              <span className="row-actions">
                <button type="button" className="text-button danger" onClick={() => remove(invite)} disabled={busy}>
                  {pendingDelete === invite.id ? "Confirm delete" : "Delete"}
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="qr-panel general-qr">
        <div>
          <h3>The invitation</h3>
          <p className="rsvp-note">One code. It opens the website. A guest types their first name and last name, and the reply opens only if that name is on this list.</p>
          {siteUrl ? <p className="qr-url">{siteUrl}</p> : null}
          {siteQr ? (
            <button type="button" className="button" onClick={() => download(siteQr, "ying-kel-invitation.png")}>
              Download invitation QR
            </button>
          ) : null}
        </div>
        {siteQr ? <img src={siteQr} alt="QR code for the invitation" width={220} height={220} /> : null}
      </div>
    </section>
  );
}
