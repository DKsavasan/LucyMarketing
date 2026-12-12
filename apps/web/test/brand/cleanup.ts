import { admin, removePeople } from "../support/db.ts";

async function filesIn(folder: string): Promise<string[]> {
  const { data } = await admin.storage.from("media").list(folder, { limit: 1000 });
  return (await Promise.all((data ?? []).map((f) => (f.id ? [`${folder}/${f.name}`] : filesIn(`${folder}/${f.name}`))))).flat();
}

/** Deleting a workspace leaves its saved pictures behind, so they go first. */
export async function removeAll(...workspaceIds: (string | undefined)[]): Promise<void> {
  for (const id of workspaceIds) {
    const files = id ? await filesIn(id) : [];
    if (files.length) await admin.storage.from("media").remove(files);
  }
  await removePeople();
}
