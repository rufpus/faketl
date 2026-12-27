// The caller supplies the canonical profile returned by normalizeSettings.
// Both platforms inject the same packaged code and JSON, with no API metadata.
export function profileSource(settings, packagedSource, {subminute = false} = {}) {
  const json = JSON.stringify(settings).replace(/</g, '\\u003c');
  const marker = '/*FAKETL_CONFIG*/ undefined';
  if (!packagedSource.includes(marker)) throw Object.assign(new Error('readSource'), {code: 'readSource', detail: ''});
  if (subminute) packagedSource = packagedSource.replace('/*FAKETL_SUBMINUTE*/ false', 'true');
  return packagedSource.replace(marker, json);
}
