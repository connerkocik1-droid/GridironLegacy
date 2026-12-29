"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRefreshable } from "@/lib/use-refresh";
import { useMe } from "@/lib/use-me";
import { NoticeList, useNotices } from "./Notices";
import OpenOffers, { useOpenOffers } from "./OpenOffers";
import { PushPrompt } from "./PushSettings";
import { hairline } from "./RowList";

/**
 * The bell: trade offers waiting on you, then everything the league has told
 * you. The white circle counts open offers, because those are the ones that
 * need an answer; anything else unread is a dot.
 */
export default function NoticeBell() {
  const me = useMe();
  const signedIn = me.status === "signed-in";
  const { unread } = useNotices();
  const { offers, reload } = useOpenOffers(signedIn);
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState(52);
  const wrap = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  useRefreshable(reload);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  if (!signedIn) return null;
  const count = offers.length;
  const says = [count ? `${count} open trade offer${count === 1 ? "" : "s"}` : null, unread ? `${unread} new` : null].filter(Boolean).join(", ");

  return (
    <>
      <button
        ref={wrap}
        type="button"
        aria-label={`Notices${says ? `, ${says}` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          setTop(e.currentTarget.getBoundingClientRect().bottom + 6);
          setOpen((was) => !was);
        }}
        className="gl-press py-bell"
        style={{ color: open ? "var(--ap-a500)" : "var(--text)" }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9Z" />
          <path d="M10 20a2.2 2.2 0 0 0 4 0" />
        </svg>
        {count ? <span aria-hidden className="py-count">{count > 9 ? "9+" : count}</span> : unread ? <span aria-hidden className="py-dot" /> : null}
      </button>
      {open
        ? createPortal(
            <div ref={panel} role="dialog" aria-label="Notices" className="py-drop" data-panel="1" style={{ top }}>
              <OpenOffers offers={offers} onNavigate={() => setOpen(false)} />
              <PushPrompt />
              <div style={{ padding: "10px 16px 14px", ...(count ? hairline : {}) }}>
                <NoticeList onNavigate={() => setOpen(false)} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
