const list = new Intl.ListFormat("en", { type: "conjunction" });

/** Platform names by how the ads of one run stand there once the job is through. */
export interface Outcome { on: string[]; waiting: string[]; down: string[]; failed: string[] }
export interface OutcomeWords { label: string; good: boolean; notice: { title: string; body: string; key: "published" | "in-review" | "turned-down" } | null }

/** What a launch came to, in the words people hear it in. "Published" is only said when at least one ad runs. */
export function outcomeWords(campaign: string, added: string[], o: Outcome): OutcomeWords {
  const be = (names: string[], one: string, many: string) => `${list.format(names)} ${names.length === 1 ? one : many}`;
  const what = added.length === 1 ? `"${added[0]}"` : `${added.length} ads`, ad = added.length > 0;
  const waiting = o.waiting.length ? `${be(o.waiting, "is", "are")} still looking at ${added.length === 1 ? "it" : "the ads"}.` : "";
  const down = o.down.length ? `${list.format(o.down)} turned ${added.length === 1 ? "it down" : "down every ad"}.` : "";
  const failed = o.failed.length ? `${be(o.failed, "needs", "need")} another try.` : "";
  const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
  if (o.on.length) return { label: `Published on ${list.format(o.on)}`, good: true, notice: { key: "published", title: ad ? `${what} ${added.length === 1 ? "was" : "were"} added to ${campaign}` : `${campaign} is published`, body: join(`${added.length > 1 ? "They are" : "It is"} on ${list.format(o.on)}.`, waiting, down, failed) } };
  if (o.waiting.length) return { label: `In review on ${list.format(o.waiting)}`, good: true, notice: { key: "in-review", title: ad ? `${what} ${added.length === 1 ? "is" : "are"} in review` : `${campaign} is in review`, body: join(waiting, "That can take a day, and you hear from us when it is done.", down, failed) } };
  // For one more ad, the line about the rejection itself has said it all
  if (o.down.length) return { label: `${list.format(o.down)} turned down ${added.length === 1 ? what : "every ad"}`, good: false, notice: ad ? null : { key: "turned-down", title: `${campaign} is not running yet`, body: join(down, "Nothing is spending. Open it to send a fixed ad.", failed) } };
  return { label: "Nothing was published", good: false, notice: null };
}
