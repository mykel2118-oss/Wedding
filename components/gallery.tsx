"use client";

import { useEffect, useRef, useState } from "react";
import type { MediaItem } from "@/lib/types";

function wrap(value: number, count: number) {
  if (count <= 0) return 0;
  return ((value % count) + count) % count;
}

function depthOf(index: number, position: number, count: number) {
  let depth = index - position;
  const half = count / 2;
  if (depth > half) depth -= count;
  if (depth < -half) depth += count;
  return depth;
}

export function Gallery({ items }: { items: MediaItem[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [front, setFront] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<(HTMLElement | null)[]>([]);
  const position = useRef(0);
  const target = useRef(0);
  const frame = useRef(0);
  const drag = useRef<{ id: number; x: number; y: number; start: number; axis: "none" | "x" | "y" } | null>(null);
  const count = items.length;

  function paint(next: number) {
    const cards = cardsRef.current;
    for (let index = 0; index < count; index += 1) {
      const card = cards[index];
      if (!card) continue;
      const depth = depthOf(index, next, count);
      const distance = Math.abs(depth);
      const visible = distance < 3.15;
      const shift = depth * (window.innerWidth < 860 ? 38 : 28);
      const scale = Math.max(0.62, 1 - distance * 0.13);
      card.style.opacity = visible ? String(Math.max(0.18, 1 - distance * 0.24)) : "0";
      card.style.zIndex = String(30 - Math.round(distance * 6));
      card.style.transform = `translate3d(${shift}%, 0, ${-distance * 90}px) scale(${scale})`;
      card.style.pointerEvents = distance < 0.55 ? "auto" : "none";
      card.setAttribute("aria-hidden", distance < 0.55 ? "false" : "true");
    }
    const nearest = wrap(Math.round(next), count);
    setFront((current) => (current === nearest ? current : nearest));
  }

  function tick() {
    frame.current = 0;
    const reduced = document.documentElement.classList.contains("reduce-motion");
    if (reduced) position.current = target.current;
    else position.current += (target.current - position.current) * 0.16;
    if (Math.abs(target.current - position.current) < 0.001) position.current = target.current;
    paint(position.current);
    if (position.current !== target.current) frame.current = window.requestAnimationFrame(tick);
  }

  function aim(next: number, immediate = false) {
    target.current = next;
    if (immediate || document.documentElement.classList.contains("reduce-motion")) {
      position.current = next;
      paint(next);
      return;
    }
    if (!frame.current) frame.current = window.requestAnimationFrame(tick);
  }

  useEffect(() => {
    paint(0);
    return () => {
      if (frame.current) window.cancelAnimationFrame(frame.current);
    };
  }, [count]);

  useEffect(() => {
    if (open === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
      if (event.key === "ArrowRight") setOpen((index) => (index === null ? index : (index + 1) % items.length));
      if (event.key === "ArrowLeft") {
        setOpen((index) => (index === null ? index : (index - 1 + items.length) % items.length));
      }
    };
    document.documentElement.classList.add("no-scroll");
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.classList.remove("no-scroll");
      window.removeEventListener("keydown", onKey);
    };
  }, [open, items.length]);

  const current = open === null ? null : items[open];
  const shown = items[front] ?? items[0];

  if (!count) return null;

  return (
    <>
      <div className="lookbook">
        <div
          ref={stageRef}
          className="lookbook-stage"
          tabIndex={0}
          role="region"
          aria-label="Photographs"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") {
              event.preventDefault();
              aim(Math.round(target.current) + 1);
            }
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              aim(Math.round(target.current) - 1);
            }
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setOpen(front);
            }
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: target.current, axis: "none" };
          }}
          onPointerMove={(event) => {
            const active = drag.current;
            if (!active || active.id !== event.pointerId) return;
            const dx = event.clientX - active.x;
            const dy = event.clientY - active.y;
            if (active.axis === "none" && Math.hypot(dx, dy) > 8) {
              active.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
              if (active.axis === "x") stageRef.current?.setPointerCapture(event.pointerId);
            }
            if (active.axis !== "x") return;
            const width = stageRef.current?.clientWidth || 320;
            aim(active.start - dx / Math.max(140, width * 0.34), true);
          }}
          onPointerUp={(event) => {
            const active = drag.current;
            drag.current = null;
            if (!active || active.id !== event.pointerId) return;
            if (active.axis === "x") {
              aim(Math.round(target.current));
              return;
            }
            if (active.axis === "none") setOpen(front);
          }}
          onPointerCancel={() => {
            drag.current = null;
            aim(Math.round(target.current));
          }}
        >
          {items.map((item, index) => (
            <figure
              key={item.id}
              className="lookbook-card"
              ref={(node) => {
                cardsRef.current[index] = node;
              }}
            >
              <button type="button" className="lookbook-open" tabIndex={index === front ? 0 : -1} onClick={() => setOpen(index)} aria-label={item.caption || "Open photograph"}>
                {item.kind === "video" ? (
                  <video src={item.src} muted playsInline preload="metadata" />
                ) : (
                  <img
                    src={item.src}
                    alt={item.caption || "Photograph"}
                    width={item.width ?? undefined}
                    height={item.height ?? undefined}
                    loading={index < 3 ? "eager" : "lazy"}
                    draggable={false}
                  />
                )}
              </button>
            </figure>
          ))}
        </div>
        <div className="lookbook-bar">
          <button type="button" className="text-button" onClick={() => aim(Math.round(target.current) - 1)}>
            Previous
          </button>
          <p className="lookbook-meta">
            <span>
              {String(front + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
            </span>
            {shown?.caption ? <em>{shown.caption}</em> : null}
          </p>
          <button type="button" className="text-button" onClick={() => aim(Math.round(target.current) + 1)}>
            Next
          </button>
        </div>
      </div>

      {current ? (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={current.caption || "Photograph"}>
          <button type="button" className="lightbox-backdrop" aria-label="Close" onClick={() => setOpen(null)} />
          <div className="lightbox-frame">
            {current.kind === "video" ? (
              <video src={current.src} controls autoPlay playsInline />
            ) : (
              <img src={current.src} alt={current.caption || "Photograph"} />
            )}
            <div className="lightbox-bar">
              <p>{current.caption}</p>
              <div className="lightbox-actions">
                <button type="button" onClick={() => setOpen((open! - 1 + items.length) % items.length)}>
                  Previous
                </button>
                <button type="button" onClick={() => setOpen((open! + 1) % items.length)}>
                  Next
                </button>
                <button type="button" onClick={() => setOpen(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
