"use client";

import { KINDS, usePush, type PushState } from "@/lib/use-push";

/** Why there is no switch to press, where there isn't one. */
const CANNOT: Partial<Record<PushState, string>> = {
  install: "On an iPhone, alerts work once Pylon is on your Home Screen. In Safari, tap Share, then Add to Home Screen, and open Pylon from there.",
  unsupported: "This browser can’t show alerts. Open Pylon in Chrome, Edge, Firefox or Safari.",
  unready: "Pylon can’t send alerts right now. Try again in a minute.",
  blocked: "Alerts from Pylon are blocked on this phone. Turn them on in your phone’s settings, under Notifications, then come back.",
};

function Said({ note, error }: { note: string | null; error: string | null }) {
  const say = error ?? note;
  return <p role="status" className="py-alert-say" data-bad={error ? "1" : undefined}>{say}</p>;
}

/** Phone alerts, in the profile menu and on the edit page. */
export default function PushSettings() {
  const push = usePush();
  const { state, prefs, busy } = push;
  if (state === "loading") return <p className="py-alert-say">Checking this phone…</p>;
  if (CANNOT[state]) return <p className="py-alert-say">{CANNOT[state]}</p>;
  if (state === "off") {
    return (
      <>
        <p className="py-alert-say">Trade offers, lead changes, injuries and your week’s result, even when Pylon is closed.</p>
        <button type="button" className="py-go" disabled={busy} onClick={() => void push.turnOn()}>{busy ? "Turning on…" : "Turn on alerts"}</button>
        <Said note={push.note} error={push.error} />
      </>
    );
  }

  return (
    <>
      <div role="group" aria-label="What to alert you about">
        {KINDS.map((k) => (
          <label key={k.key} className="py-alert">
            <span>{k.title}<small>{k.note}</small></span>
            <input type="checkbox" role="switch" className="py-switch" checked={prefs[k.key]} disabled={busy} onChange={(e) => void push.pick(k.key, e.target.checked)} />
          </label>
        ))}
      </div>
      <p className="py-alert-say">Quiet from 11 PM to 8 AM Central, except live games and your draft pick.</p>
      <div className="py-alert-acts">
        <button type="button" disabled={busy} onClick={() => void push.test()}>Send a test</button>
        <button type="button" disabled={busy} onClick={() => void push.turnOff()}>Turn off on this phone</button>
      </div>
      <Said note={push.note} error={push.error} />
    </>
  );
}

/**
 * The offer to turn them on, at the top of the bell: the one place a manager
 * is plainly reading what the league told him. Gone once they are on.
 */
export function PushPrompt() {
  const push = usePush();
  if (!["off", "install", "blocked"].includes(push.state) && !push.note && !push.error) return null;
  return (
    <section className="py-prompt">
      {push.state === "on" ? <p className="py-alert-say">{push.error ?? push.note} Choose which ones under Phone alerts in your profile menu.</p> : (
        <>
          <h2>Get these on your phone</h2>
          <p className="py-alert-say">{CANNOT[push.state] ?? "Trade offers, lead changes, injuries and your week’s result, even when Pylon is closed."}</p>
          {push.state === "off" ? <button type="button" className="py-go" disabled={push.busy} onClick={() => void push.turnOn()}>{push.busy ? "Turning on…" : "Turn on alerts"}</button> : null}
          {push.error ? <Said note={null} error={push.error} /> : null}
        </>
      )}
    </section>
  );
}
