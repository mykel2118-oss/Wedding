"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const TOKEN_KEY = "yk-camera-token";
const PERSON_KEY = "yk-camera-person";
const MAX_EDGE = 1600;
const PHOTO_LIMIT = 20;

type Facing = "environment" | "user";
type Look = "warm" | "vintage" | "normal";

const LOOKS: { id: Look; label: string; filter: string }[] = [
  { id: "warm", label: "Warm", filter: "sepia(0.25) saturate(1.35) brightness(1.06) contrast(1.04)" },
  { id: "vintage", label: "Vintage", filter: "sepia(0.55) contrast(0.88) brightness(1.08) saturate(0.7)" },
  { id: "normal", label: "Normal", filter: "none" },
];

async function openCamera(facing: Facing) {
  const tries: MediaStreamConstraints[] = [
    { audio: false, video: { facingMode: { exact: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } },
    { audio: false, video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } } },
    { audio: false, video: true },
  ];
  let last: unknown = null;
  for (const constraints of tries) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      last = error;
    }
  }
  throw last instanceof Error ? last : new Error("camera");
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

async function shrinkCanvas(canvas: HTMLCanvasElement) {
  let quality = 0.82;
  let blob = await canvasBlob(canvas, quality);
  while (blob && blob.size > 3_500_000 && quality > 0.5) {
    quality = Math.round((quality - 0.1) * 10) / 10;
    blob = await canvasBlob(canvas, quality);
  }
  return blob;
}

function drawCover(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  mirror: boolean,
  filter: string,
) {
  const scale = Math.min(1, MAX_EDGE / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;
  const paint = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (mirror) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  };
  if (filter && filter !== "none") {
    try {
      ctx.filter = filter;
      paint();
    } catch {
      ctx.filter = "none";
      paint();
    }
  } else {
    paint();
  }
  return canvas;
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function GuestCamera({
  token: initialToken = "",
  party: initialParty = [],
  initialPerson = "",
  initialRemaining = PHOTO_LIMIT,
}: {
  token?: string;
  party?: string[];
  initialPerson?: string;
  initialRemaining?: number;
}) {
  const [token, setToken] = useState(initialToken);
  const [party, setParty] = useState(initialParty);
  const [person, setPerson] = useState(initialPerson);
  const [lookup, setLookup] = useState("");
  const [remaining, setRemaining] = useState(initialRemaining);
  const [live, setLive] = useState(false);
  const [facing, setFacing] = useState<Facing>("environment");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const [look, setLook] = useState<Look>("normal");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ticket = useRef(0);
  const shooting = useRef(false);
  const filter = LOOKS.find((item) => item.id === look)?.filter ?? "none";

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("intro-done", "envelope-open");
    root.classList.remove("envelope-lock");
    if (!initialToken) {
      try {
        const storedToken = sessionStorage.getItem(TOKEN_KEY) || "";
        const storedPerson = sessionStorage.getItem(PERSON_KEY)?.replace(/\s+/g, " ").trim() || "";
        if (storedToken) setToken(storedToken);
        if (storedPerson) setPerson(storedPerson);
      } catch {
        /* a private browser can still take the photograph */
      }
    }
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [initialToken]);

  useEffect(() => {
    if (!token || !person) return;
    void refreshRemaining(token, person);
  }, [token, person]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!live || !video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
  }, [live, facing]);

  async function openFacing(next: Facing) {
    const mine = ticket.current + 1;
    ticket.current = mine;
    setError("");
    setReady(false);
    const stream = await openCamera(next);
    if (mine !== ticket.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const previous = streamRef.current;
    streamRef.current = stream;
    previous?.getTracks().forEach((track) => track.stop());
    setFacing(next);
    setLive(true);
  }

  async function refreshRemaining(nextToken: string, nextPerson: string) {
    const res = await fetch(`/api/guest-photos?token=${encodeURIComponent(nextToken)}&person=${encodeURIComponent(nextPerson)}`);
    const data = (await res.json().catch(() => null)) as { remaining?: number } | null;
    if (res.ok && typeof data?.remaining === "number") setRemaining(data.remaining);
  }

  async function findName(event: React.FormEvent) {
    event.preventDefault();
    const typed = lookup.replace(/\s+/g, " ").trim();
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
      const data = (await res.json().catch(() => null)) as { error?: string; token?: string; party?: string[] } | null;
      if (!res.ok || !data?.token) {
        setError(data?.error || "That name is not on the invitation list.");
        return;
      }
      const nextParty = Array.isArray(data.party) ? data.party.filter((item) => typeof item === "string") : [];
      setToken(data.token);
      setParty(nextParty);
      const matched = nextParty.find((name) => name.toLowerCase() === typed.toLowerCase()) || (nextParty.length === 1 ? nextParty[0] : typed);
      if (nextParty.length <= 1) {
        setPerson(matched);
        try {
          sessionStorage.setItem(TOKEN_KEY, data.token);
          sessionStorage.setItem(PERSON_KEY, matched);
          sessionStorage.setItem("yk-intro:home", "1");
        } catch {
          /* ignore */
        }
        await refreshRemaining(data.token, matched);
        await openFacing(facing);
      }
    } catch {
      setError("Could not open the camera.");
    } finally {
      setBusy(false);
    }
  }

  async function choosePerson(nextPerson: string) {
    setPerson(nextPerson);
    setError("");
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(PERSON_KEY, nextPerson);
      sessionStorage.setItem("yk-intro:home", "1");
    } catch {
      /* ignore */
    }
    await refreshRemaining(token, nextPerson);
    void openFacing(facing).catch(() => {
      setError("The camera needs permission. Allow it, then try again.");
    });
  }

  function begin(event: React.FormEvent) {
    event.preventDefault();
    if (!person) {
      setError("Choose who is taking the photograph.");
      return;
    }
    void choosePerson(person);
  }

  async function sendBlob(blob: Blob) {
    const body = new FormData();
    body.set("token", token);
    body.set("person", person);
    body.set("name", person);
    body.set("file", blob, "photo.jpg");
    const res = await fetch("/api/guest-photos", { method: "POST", body });
    const data = (await res.json().catch(() => null)) as { error?: string; remaining?: number } | null;
    if (!res.ok) throw new Error(data?.error || "Could not add that photograph.");
    if (typeof data?.remaining === "number") setRemaining(data.remaining);
    else setRemaining((value) => Math.max(0, value - 1));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  }

  async function shoot() {
    const video = videoRef.current;
    if (!video || busy || shooting.current || remaining <= 0) return;
    shooting.current = true;
    setBusy(true);
    setError("");
    setHeld(false);
    try {
      if (!video.srcObject && streamRef.current) video.srcObject = streamRef.current;
      if (video.paused) await video.play().catch(() => {});
      for (const step of [3, 2, 1]) {
        setCount(step);
        await wait(1000);
      }
      setCount(null);
      setHeld(true);
      if (video.videoWidth < 2 || video.videoHeight < 2) {
        throw new Error("The camera is still starting. Tap the button again.");
      }
      const canvas = drawCover(video, video.videoWidth, video.videoHeight, facing === "user", filter);
      const blob = canvas ? await shrinkCanvas(canvas) : null;
      if (!blob) throw new Error("Could not take that photograph.");
      await sendBlob(blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that photograph.");
    } finally {
      setCount(null);
      setHeld(false);
      setBusy(false);
      shooting.current = false;
    }
  }

  if (!live) {
    const needsPerson = Boolean(token && party.length > 1 && !person);
    return (
      <main className="camera-gate">
        <p className="eyebrow">The wedding of Ying & kel</p>
        <h1>Add a photograph</h1>
        <p>Your name stays under the picture, as Taken by {person.trim() || "your name"}.</p>
        <p className="camera-save-note">
          Once you take a photograph, it is saved for Ying & kel right away. It will appear on Guest photos on April 10, 2027. You will not be able to delete it. Each person can take 20 photographs.
        </p>
        {!token ? (
          <form onSubmit={findName}>
            <label>
              <span>First name and last name</span>
              <input
                value={lookup}
                maxLength={60}
                autoComplete="name"
                autoFocus
                onChange={(event) => setLookup(event.target.value)}
              />
            </label>
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <button type="submit" className="button" disabled={busy}>
              {busy ? "Checking" : "Continue"}
            </button>
          </form>
        ) : needsPerson ? (
          <div className="camera-people">
            <p>Who is taking photographs?</p>
            <ul>
              {party.map((name) => (
                <li key={name}>
                  <button type="button" className="button" onClick={() => void choosePerson(name)} disabled={busy}>
                    {name}
                  </button>
                </li>
              ))}
            </ul>
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <form onSubmit={begin}>
            <p className="camera-remaining">
              {remaining} {remaining === 1 ? "photograph" : "photographs"} left.
            </p>
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <button type="submit" className="button" disabled={busy || remaining <= 0}>
              Open the camera
            </button>
          </form>
        )}
      </main>
    );
  }

  return (
    <div className="camera-stage">
      <div className="camera-top">
        <Link href="/guests">See the photographs</Link>
        <button
          type="button"
          onClick={() => {
            streamRef.current?.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
            setReady(false);
            setLive(false);
            setError("");
            setCount(null);
          }}
        >
          Change name
        </button>
      </div>
      <div className="camera-view">
        <video
          ref={videoRef}
          className={facing === "user" ? "is-mirror" : ""}
          style={{ filter }}
          autoPlay
          muted
          playsInline
          onPlaying={() => setReady(true)}
        />
        {count ? <p className="camera-count">{count}</p> : null}
        {held ? <p className="camera-saved">Taken. You can move.</p> : null}
        {saved ? <p className="camera-saved">Saved</p> : null}
      </div>
      <div className="camera-filters" role="group" aria-label="Photograph look">
        {LOOKS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={look === item.id}
            onClick={() => setLook(item.id)}
            disabled={busy}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="camera-bar">
        <span className="camera-remaining">
          {remaining} left
        </span>
        <button
          type="button"
          className="camera-shutter"
          onClick={() => void shoot()}
          disabled={busy || remaining <= 0 || !ready}
          aria-label="Take a photograph"
        />
        <button
          type="button"
          className="camera-side"
          onClick={() => {
            const next = facing === "environment" ? "user" : "environment";
            void openFacing(next).catch(() => setError("Could not switch the camera."));
          }}
          disabled={busy}
          aria-label="Switch camera"
        >
          Flip
        </button>
      </div>
      <p className="camera-byline">
        {count ? "Hold still." : `Taken by ${person}`}
      </p>
      {error ? (
        <p className="camera-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
