/**
 * Refreshes docs/pano-tools-recorded.json from PANO's live tools/list and reports whether docs/pano-tools.json still fits.
 * Run: bash -c 'source scripts/env.sh && npx tsx scripts/record-pano-tools.ts'
 */
import { readFile, writeFile } from "node:fs/promises";
import { createMcpConnection, resolveTool, type Synonyms, type ToolMapping } from "../packages/integrations/src/lib/mcp.ts";

const TIMEOUT_MS = 30_000;
const recordedFile = new URL("../docs/pano-tools-recorded.json", import.meta.url);
const mappingFile = new URL("../docs/pano-tools.json", import.meta.url);

const token = process.env.PANO_API_KEY;
if (!token) { console.error("PANO_API_KEY is not set. Add it to .env first."); process.exit(1); }

const text = await readFile(mappingFile, "utf8");
const mapping = JSON.parse(text) as { recordedAt: string | null; url: string; tools: Record<string, ToolMapping>; synonyms: Synonyms };
const pano = createMcpConnection({ vendor: "pano", url: mapping.url, token });
const tools = await pano.listTools(AbortSignal.timeout(TIMEOUT_MS), TIMEOUT_MS);
const instructions = await pano.instructions(AbortSignal.timeout(TIMEOUT_MS), TIMEOUT_MS);
await pano.close();

await writeFile(recordedFile, `${JSON.stringify({ instructions, tools }, null, 2)}\n`);
await writeFile(mappingFile, text.replace(/"recordedAt": (?:null|"[^"]*")/, `"recordedAt": "${new Date().toISOString().slice(0, 10)}"`));
console.log(`Recorded ${tools.length} tools in docs/pano-tools-recorded.json.`);

let stale = false;
for (const [job, m] of Object.entries(mapping.tools)) {
  if (tools.some((t) => t.name === m.name)) { console.log(`${job}: ${m.name} is still there.`); continue; }
  stale = true;
  const found = resolveTool(tools, m, mapping.synonyms);
  console.log(`${job}: ${m.name} is gone. ${found ? `The app would use ${found.name}. Put that name in docs/pano-tools.json.` : "Nothing similar was found. Edit docs/pano-tools.json by hand."}`);
}
process.exitCode = stale ? 2 : 0;
