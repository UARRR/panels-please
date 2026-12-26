// The system sheet decides which destinations are available for these images.
export async function shareSlides(files, device = navigator) {
  try {
    if (!device.canShare({ files })) return false;
    await device.share({ files });
    return true;
  } catch (error) {
    // Dismissing the sheet should never trigger a download.
    return error.name === "AbortError";
  }
}
