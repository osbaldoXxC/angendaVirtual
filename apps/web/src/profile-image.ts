// The original file stays on the device. Send one bounded, metadata-free frame.
export async function preparePortrait(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    !file.size ||
    file.size > 8 * 1024 * 1024
  )
    throw Error();
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    const edge = Math.min(bitmap.width, bitmap.height);
    if (!edge || bitmap.width * bitmap.height > 40000000) throw Error();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) throw Error();
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#eceffa";
    context.fillRect(0, 0, 512, 512);
    context.drawImage(
      bitmap,
      (bitmap.width - edge) / 2,
      (bitmap.height - edge) / 2,
      edge,
      edge,
      0,
      0,
      512,
      512,
    );
    for (const quality of [0.88, 0.76, 0.6, 0.45]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality),
      );
      if (!blob || blob.type !== "image/webp") throw Error();
      if (blob.size <= 131072) {
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(Error());
          reader.readAsDataURL(blob);
        });
      }
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}
