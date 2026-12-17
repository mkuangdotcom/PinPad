import { resolvePin } from "../worker.mjs";

export function onRequest(context) {
  return resolvePin(context.request);
}
