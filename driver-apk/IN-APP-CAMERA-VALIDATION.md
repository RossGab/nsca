# APK 1.0.422 camera validation

The native CameraX activity replaces the external camera launch. The web app is unchanged.
Raw photos remain in the existing private recovery journal until the verified database save.
Camera outputs are capped at a longest edge of 1920 pixels; no oversized fallback is allowed.
The camera is unbound before generating a small review image and before existing final processing.

Before distributing the installer:

- Run the Android unit tests and build in the APK workflow. Local JavaScript tests do not compile the native activity.
- On the reported CPH2477 and another Android phone, capture and confirm Photos 1–3, then reopen the task and verify all thumbnails.
- Retake one thumbnail; Cancel must preserve the old saved photo, and Use photo must replace only that slot.
- Tap Take photo repeatedly; only one capture should be saved. Press Android Back during capture and review; cancellation must not submit or replace a saved photo.
- Rotate during preview and review; controls must stay reachable, and the saved photo must have the correct orientation.
- Switch apps during preview, return, then capture. Deny camera permission and retry after granting it.
- Simulate process death after capture and after confirmation. Unconfirmed inputs require review; confirmed inputs recover once without replacing a newer saved slot.
- Test offline, weak memory conditions and several consecutive tasks. Export diagnostics if any restart occurs.
- Confirm GPS/time stamping, normal Submit and Sync still work.

CameraX keeps capture within the app process but cannot guarantee Android will never terminate the app.
The expected release number assumes workflow run 42; update release notes if the counter advances.
