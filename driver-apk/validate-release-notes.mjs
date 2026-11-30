import {readFile} from 'node:fs/promises';
import {releaseNotesForVersion} from './release-notes-policy.mjs';
const version = process.argv[2] || process.env.DRIVER_VERSION_NAME;
if (!version) throw new Error('Supply the APK version when validating release notes');
releaseNotesForVersion(await readFile(new URL('./RELEASE-NOTES.md', import.meta.url),'utf8'), version);
console.log(`PASS: release notes match APK ${version}.`);
