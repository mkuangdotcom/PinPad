import { useSyncExternalStore } from "react";

const currentMinute = () => Math.floor(Date.now() / 60_000) * 60_000;

function subscribe(notify: () => void) {
  const timer = window.setInterval(notify, 60_000);
  window.addEventListener("focus", notify);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", notify);
  };
}

/** The current time to the minute, or 0 while rendering on the server. */
export function useNow() {
  return useSyncExternalStore(subscribe, currentMinute, () => 0);
}
