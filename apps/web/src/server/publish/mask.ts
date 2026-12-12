const SECRET_KEY = /^(access_?token|refresh_?token|token|authorization|api_?key|client_?secret|app_?secret|password|cookie|signature)$/i;
/** Keys inside an address that let someone use it: our own signed file links carry theirs in "token". */
const SECRET_PARAM = /([?&](?:token|access_token|signature|sig|key|x-amz-[a-z-]+)=)[^&#\s"']+/gi;

/** A copy that is safe to store and show: the request as it was sent, with secrets replaced by "hidden". */
export function mask(value: unknown): unknown {
  if (typeof value === "string") return value.replace(SECRET_PARAM, "$1hidden");
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) && typeof v === "string" ? "hidden" : mask(v)]));
  return value;
}
