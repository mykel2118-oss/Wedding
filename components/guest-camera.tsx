"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const TOKEN_KEY = "yk-camera-token";
const PERSON_KEY = "yk-camera-person";
const MAX_EDGE = 1600;
const PHOTO_LIMIT = 20;
const SHOT_GAP_MS = 280;

type Facing = "environment" | "user";
type Look = "warm" | "vintage" | "normal";
type SaveStatus = "" | "saving" | "saved";

type QueuedShot = {
  canvas: HTMLCanvasElement;
  token: string;
  person: string;
};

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

function prepareCanvas(sourceWidth: number, sourceHeight: number, filter: string) {
  const scale = Math.min(1, MAX_EDGE / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;
  if (filter && filter !== "none") {
    try {
      ctx.filter = filter;
    } catch {
      ctx.filter = "none";
    }
  }
  return { canvas, ctx };
}

function paintFrame(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  mirror: boolean,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
}

function copyCanvas(source: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0);
  return canvas;
}

function personKey(token: string, person: string) {
  return `${token}\n${person.trim().toLowerCase()}`;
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
  const [pressed, setPressed] = useState(false);
  const [thumb, setThumb] = useState("");
  const [status, setStatus] = useState<SaveStatus>("");
  const [look, setLook] = useState<Look>("normal");
  const videoRef = useRef<HTMLVideoElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ticket = useRef(0);
  const grabRef = useRef<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null>(null);
  const queueRef = useRef<QueuedShot[]>([]);
  const pendingRef = useRef<Record<string, number>>({});
  const pumping = useRef(false);
  const lastShotAt = useRef(0);
  const fromPointer = useRef(false);
  const savedTimer = useRef(0);
  const tokenRef = useRef(token);
  const personRef = useRef(person);
  const remainingRef = useRef(remaining);
  const lookRef = useRef(look);
  const facingRef = useRef(facing);
  tokenRef.current = token;
  personRef.current = person;
  remainingRef.current = remaining;
  lookRef.current = look;
  facingRef.current = facing;
  const filter = LOOKS.find((item) => item.id === look)?.filter ?? "none";

  function pendingFor(nextToken: string, nextPerson: string) {
    return pendingRef.current[personKey(nextToken, nextPerson)] || 0;
  }

  function setPending(nextToken: string, nextPerson: string, count: number) {
    const key = personKey(nextToken, nextPerson);
    if (count <= 0) delete pendingRef.current[key];
    else pendingRef.current[key] = count;
  }

  function availableShots(nextToken = tokenRef.current, nextPerson = personRef.current) {
    return Math.max(0, remainingRef.current - pendingFor(nextToken, nextPerson));
  }

  function prepareGrab() {
    const video = videoRef.current;
    if (!video || video.videoWidth < 2 || video.videoHeight < 2) return;
    const nextFilter = LOOKS.find((item) => item.id === lookRef.current)?.filter ?? "none";
    const current = grabRef.current;
    const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    if (current && current.canvas.width === width && current.canvas.height === height) {
      try {
        current.ctx.filter = nextFilter;
      } catch {
        current.ctx.filter = "none";
      }
      return;
    }
    grabRef.current = prepareCanvas(video.videoWidth, video.videoHeight, nextFilter);
  }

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
    const warn = (event: BeforeUnloadEvent) => {
      if (!queueRef.current.length && !pumping.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.clearTimeout(savedTimer.current);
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

  useEffect(() => {
    if (!live || !ready) return;
    prepareGrab();
  }, [live, ready, look, facing]);

  useEffect(() => {
    if (flashRef.current) flashRef.current.hidden = true;
  }, [live]);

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
    if (res.ok && typeof data?.remaining === "number") {
      remainingRef.current = data.remaining;
      setRemaining(data.remaining);
    }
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

  async function postShot(shot: QueuedShot) {
    const blob = await shrinkCanvas(shot.canvas);
    if (!blob) throw Object.assign(new Error("Could not take that photograph."), { retry: false });
    const body = new FormData();
    body.set("token", shot.token);
    body.set("person", shot.person);
    body.set("name", shot.person);
    body.set("file", blob, "photo.jpg");
    let res: Response;
    try {
      res = await fetch("/api/guest-photos", { method: "POST", body });
    } catch {
      throw Object.assign(new Error("Could not add that photograph."), { retry: true });
    }
    const data = (await res.json().catch(() => null)) as { error?: string; remaining?: number } | null;
    if (!res.ok) {
      throw Object.assign(new Error(data?.error || "Could not add that photograph."), {
        retry: res.status >= 500,
        remaining: data?.remaining,
      });
    }
    return data;
  }

  async function pumpQueue() {
    if (pumping.current) return;
    pumping.current = true;
    setStatus("saving");
    window.clearTimeout(savedTimer.current);
    try {
      while (queueRef.current.length) {
        const shot = queueRef.current[0];
        let data: { remaining?: number } | null = null;
        try {
          data = await postShot(shot);
        } catch (first) {
          const retry = Boolean(first && typeof first === "object" && "retry" in first && (first as { retry?: boolean }).retry);
          if (!retry) throw first;
          data = await postShot(shot);
        }
        queueRef.current.shift();
        setPending(shot.token, shot.person, pendingFor(shot.token, shot.person) - 1);
        if (shot.token === tokenRef.current && shot.person.toLowerCase() === personRef.current.toLowerCase()) {
          if (typeof data?.remaining === "number") {
            remainingRef.current = data.remaining;
            setRemaining(data.remaining);
          } else {
            remainingRef.current = Math.max(0, remainingRef.current - 1);
            setRemaining(remainingRef.current);
          }
        }
      }
      setStatus("saved");
      savedTimer.current = window.setTimeout(() => setStatus(""), 1400);
    } catch (err) {
      const failed = queueRef.current.shift();
      if (failed) setPending(failed.token, failed.person, pendingFor(failed.token, failed.person) - 1);
      const leftover = failed && typeof err === "object" && err && "remaining" in err ? (err as { remaining?: number }).remaining : undefined;
      if (failed && failed.token === tokenRef.current && failed.person.toLowerCase() === personRef.current.toLowerCase() && typeof leftover === "number") {
        remainingRef.current = leftover;
        setRemaining(leftover);
      }
      setError(err instanceof Error ? err.message : "Could not add that photograph.");
      setStatus("");
      if (queueRef.current.length) {
        pumping.current = false;
        void pumpQueue();
        return;
      }
    } finally {
      pumping.current = false;
    }
  }

  function grabShot() {
    const video = videoRef.current;
    const now = performance.now();
    if (!video || !ready || availableShots() <= 0) return;
    if (now - lastShotAt.current < SHOT_GAP_MS) return;
    prepareGrab();
    const prepared = grabRef.current;
    if (!prepared || video.videoWidth < 2 || video.videoHeight < 2) {
      setError("The camera is still starting. Tap the button again.");
      return;
    }
    const flash = flashRef.current;
    if (flash) {
      flash.hidden = false;
      window.setTimeout(() => {
        flash.hidden = true;
      }, 140);
    }
    paintFrame(prepared.ctx, prepared.canvas, video, facingRef.current === "user");
    const canvas = copyCanvas(prepared.canvas);
    if (!canvas) {
      setError("Could not take that photograph.");
      return;
    }
    lastShotAt.current = now;
    const shotToken = tokenRef.current;
    const shotPerson = personRef.current;
    setPending(shotToken, shotPerson, pendingFor(shotToken, shotPerson) + 1);
    setError("");
    queueRef.current.push({ canvas, token: shotToken, person: shotPerson });
    void pumpQueue();
    window.setTimeout(() => setThumb(canvas.toDataURL("image/jpeg", 0.4)), 0);
  }

  function onShutterPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "mouse") return;
    event.preventDefault();
    fromPointer.current = true;
    setPressed(true);
    grabShot();
  }

  function onShutterClick() {
    if (fromPointer.current) {
      fromPointer.current = false;
      return;
    }
    grabShot();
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

  const left = availableShots();

  return (
    <div className="camera-stage">
      <div className="camera-top">
        <Link href="/guests">See the photographs</Link>
        <button
          type="button"
          onClick={() => {
            streamRef.current?.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
            grabRef.current = null;
            setReady(false);
            setLive(false);
            setError("");
            setThumb("");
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
          onPlaying={() => {
            setReady(true);
            prepareGrab();
          }}
        />
        <div
          ref={(node) => {
            flashRef.current = node;
            if (node && node.dataset.armed !== "1") {
              node.hidden = true;
              node.dataset.armed = "1";
            }
          }}
          className="camera-flash"
          aria-hidden="true"
        />
      </div>
      <div className="camera-filters" role="group" aria-label="Photograph look">
        {LOOKS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={look === item.id}
            onClick={() => setLook(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="camera-bar">
        <span className="camera-shot-meta">
          {thumb ? <img className="camera-thumb" src={thumb} alt="" /> : <span className="camera-thumb is-empty" />}
          <span className="camera-remaining">
            {left} left
            {status === "saving" ? " · Saving…" : status === "saved" ? " · Saved" : ""}
          </span>
        </span>
        <button
          type="button"
          className={pressed ? "camera-shutter is-pressed" : "camera-shutter"}
          onPointerDown={onShutterPointerDown}
          onPointerUp={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
          onClick={onShutterClick}
          disabled={!ready || left <= 0}
          aria-label="Take a photograph"
        />
        <button
          type="button"
          className="camera-side"
          onClick={() => {
            const next = facing === "environment" ? "user" : "environment";
            void openFacing(next).catch(() => setError("Could not switch the camera."));
          }}
          aria-label="Switch camera"
        >
          Flip
        </button>
      </div>
      <p className="camera-byline">Taken by {person}</p>
      {error ? (
        <p className="camera-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
