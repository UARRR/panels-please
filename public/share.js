// The system sheet decides which destinations are available for these images.
export async function shareSlides(files, device = navigator) {
  try {
    if (!device.canShare({ files })) return "unsupported";
    await device.share({ files });
    return "shared";
  } catch (error) {
    // Dismissing the sheet should never trigger a download.
    return error.name === "AbortError" ? "cancelled" : "unsupported";
  }
}
