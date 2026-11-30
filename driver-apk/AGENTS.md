# APK release notes

For every APK change, update RELEASE-NOTES.md for the exact next GitHub APK version. Check the workflow run counter; builds use version.json.versionCode plus GITHUB_RUN_NUMBER. Do not change the base version to guess the next build number.

List only changes introduced by that release, in plain language for drivers. Do not copy cumulative features from older APKs. Keep installation reminders in the existing update-help area instead of the change list. Preserve older version notes under release-notes/ when correcting release history.

Run the release-notes tests and validate-release-notes.mjs with the expected version. The workflow and build enforce a matching version header. Update the notes again if another workflow run changes the expected APK version. Report the exact built version or clearly label a predicted version as expected. Do not modify an already-published release without authorization.
