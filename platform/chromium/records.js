export const sameList = (a = [], b = []) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export async function removeIfPresent(read, remove) {
  // A failed listing need not block removal. Missing IDs can reject on
  // unregister, so avoid redundant writes when we know there is no entry.
  let records;
  try { records = await read(); } catch { /* verify again after removal */ }
  if (!records || records.length) await remove();
}
