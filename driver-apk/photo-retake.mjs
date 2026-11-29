// APK-only guard. Existing capture code replaces a slot only after saving succeeds.
export function installDriverPhotoRetake({getTask, isBusy, resolveStatus, startPhoto, notify = message => alert(message)}) {
  let starting = false;
  window.retakeDriverPhoto = async function (index, taskKey) {
    if (starting || isBusy()) return;
    if (!taskKey || !Number.isInteger(index) || index < 1 || index > 5) return;
    starting = true;
    try {
      const task = await getTask(taskKey);
      if (!task || task.finalized || task.exported || task.deleted ||
          !['PENDING','CAPTURING','READY'].includes(resolveStatus(task))) {
        notify('This task can no longer be edited.');
        return;
      }
      if (isBusy()) return;
      await startPhoto(index, taskKey);
    } catch (error) {
      notify(error.message || 'Unable to retake photo. Please retry.');
    } finally { starting = false; }
  };
}
