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
  const drag = useRef<{ id: number; x: number; y: number; start: number; axis: "none" | "x" | "y"; swiped: boolean } | null>(null);
  const suppressClick = useRef(false);
  const count = items.length;

  function paint(next: number) {
    const cards = cardsRef.current;
    const phone = window.innerWidth < 860;
    for (let index = 0; index < count; index += 1) {
      const card = cards[index];
      if (!card) continue;
      const depth = depthOf(index, next, count);
      const distance = Math.abs(depth);
      const visible = distance < 3.15;
      const shift = depth * (phone ? 42 : 30);
      const scale = Math.max(0.64, 1 - distance * 0.12);
      const turn = depth * (phone ? -8 : -6);
      card.style.opacity = visible ? String(Math.max(0.22, 1 - distance * 0.22)) : "0";
      card.style.zIndex = String(30 - Math.round(distance * 6));
      card.style.transform = `translate3d(${shift}%, 0, ${-distance * 110}px) rotateY(${turn}deg) scale(${scale})`;
      card.style.pointerEvents = distance < 1.15 ? "auto" : "none";
      card.classList.toggle("is-front", distance < 0.55);
      card.setAttribute("aria-hidden", distance < 0.55 ? "false" : "true");
    }
    const nearest = wrap(Math.round(next), count);
    setFront((current) => (current === nearest ? current : nearest));
  }

  function tick() {
    frame.current = 0;
    const reduced = document.documentElement.classList.contains("reduce-motion");
    if (reduced) position.current = target.current;
    else position.current += (target.current - position.current) * 0.18;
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
    const stage = stageRef.current;
    if (!stage) return;

    const start = (id: number, x: number, y: number) => {
      drag.current = { id, x, y, start: target.current, axis: "none", swiped: false };
      stage.classList.add("is-held");
    };
    const move = (id: number, x: number, y: number, event?: Event) => {
      const active = drag.current;
      if (!active || active.id !== id) return;
      const dx = x - active.x;
      const dy = y - active.y;
      if (active.axis === "none" && Math.hypot(dx, dy) > 8) {
        active.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      }
      if (active.axis !== "x") return;
      active.swiped = true;
      if (event && event.cancelable) event.preventDefault();
      const width = stage.clientWidth || 320;
      aim(active.start - dx / Math.max(120, width * 0.32), true);
    };
    const end = (id: number) => {
      const active = drag.current;
      stage.classList.remove("is-held");
      const frontCard = cardsRef.current.find((card) => card?.classList.contains("is-front"));
      const open = frontCard?.querySelector<HTMLElement>(".lookbook-open");
      if (open) {
        open.style.setProperty("--look-x", "0deg");
        open.style.setProperty("--look-y", "0deg");
      }
      if (!active || active.id !== id) return;
      drag.current = null;
      if (active.axis === "x" || active.swiped) {
        suppressClick.current = true;
        const flung = target.current - active.start;
        const step = Math.abs(flung) > 0.18 ? Math.sign(flung) : 0;
        aim(Math.round(active.start) + (step || Math.round(flung)));
        window.setTimeout(() => {
          suppressClick.current = false;
        }, 280);
        return;
      }
      if (active.axis === "none") setOpen(wrap(Math.round(target.current), count));
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (event.button !== 0) return;
      start(event.pointerId, event.clientX, event.clientY);
      stage.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const frontCard = cardsRef.current.find((card) => card?.classList.contains("is-front"));
      const open = frontCard?.querySelector<HTMLElement>(".lookbook-open");
      if (open && event.pointerType !== "touch") {
        const box = open.getBoundingClientRect();
        const x = (event.clientX - box.left) / Math.max(1, box.width) - 0.5;
        const y = (event.clientY - box.top) / Math.max(1, box.height) - 0.5;
        open.style.setProperty("--look-x", `${(-y * 7).toFixed(2)}deg`);
        open.style.setProperty("--look-y", `${(x * 9).toFixed(2)}deg`);
      }
      if (event.pointerType === "touch") return;
      move(event.pointerId, event.clientX, event.clientY);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      end(event.pointerId);
    };
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      start(touch.identifier, touch.clientX, touch.clientY);
    };
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      const frontCard = cardsRef.current.find((card) => card?.classList.contains("is-front"));
      const open = frontCard?.querySelector<HTMLElement>(".lookbook-open");
      if (open) {
        const box = open.getBoundingClientRect();
        const x = (touch.clientX - box.left) / Math.max(1, box.width) - 0.5;
        const y = (touch.clientY - box.top) / Math.max(1, box.height) - 0.5;
        open.style.setProperty("--look-x", `${(-y * 6).toFixed(2)}deg`);
        open.style.setProperty("--look-y", `${(x * 8).toFixed(2)}deg`);
      }
      move(touch.identifier, touch.clientX, touch.clientY, event);
    };
    const onTouchEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      end(touch.identifier);
    };

    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerup", onPointerUp);
    stage.addEventListener("pointercancel", onPointerUp);
    stage.addEventListener("touchstart", onTouchStart, { passive: true });
    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("touchend", onTouchEnd);
    stage.addEventListener("touchcancel", onTouchEnd);
    return () => {
      if (frame.current) window.cancelAnimationFrame(frame.current);
      stage.removeEventListener("pointerdown", onPointerDown);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerup", onPointerUp);
      stage.removeEventListener("pointercancel", onPointerUp);
      stage.removeEventListener("touchstart", onTouchStart);
      stage.removeEventListener("touchmove", onTouchMove);
      stage.removeEventListener("touchend", onTouchEnd);
      stage.removeEventListener("touchcancel", onTouchEnd);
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
        >
          {items.map((item, index) => (
            <figure
              key={item.id}
              className="lookbook-card"
              ref={(node) => {
                cardsRef.current[index] = node;
              }}
            >
              <button
                type="button"
                className="lookbook-open"
                tabIndex={index === front ? 0 : -1}
                onClick={() => {
                  if (suppressClick.current) return;
                  setOpen(index);
                }}
                aria-label={item.caption || "Open photograph"}
              >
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
        <p className="lookbook-meta">
          <span>
            {String(front + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
          </span>
          {shown?.caption ? <em>{shown.caption}</em> : null}
        </p>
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
