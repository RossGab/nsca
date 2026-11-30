export function releaseNotesForVersion(markdown, version) {
  if (typeof markdown !== 'string' || markdown.length > 6000) throw new Error('Release notes must contain 1-6000 characters');
  const lines = markdown.trim().split(/\r?\n/);
  if (lines[0] !== `# APK ${version}`) throw new Error(`Update RELEASE-NOTES.md for APK ${version} before building. Include only changes new in that release.`);
  const entries = lines.slice(1).map(line => line.trim()).filter(Boolean);
  if (!entries.length || entries.length > 10 || entries.some(line => !/^- \S/.test(line) || line.length > 300))
    throw new Error('Release notes need 1-10 short change bullets. Keep installation instructions in the update help text.');
  return entries.join('\n');
}
