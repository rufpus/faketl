export const failure = (code, e) => e?.code && typeof e.code === 'string'
  ? {code: e.code, detail: e.detail} : {code, detail: e?.message || String(e)};

export async function attempt(errors, code, task) {
  try { await task(); } catch (e) { errors.push(failure(code, e)); }
}
