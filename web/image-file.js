// File.type comes from the clipboard or file name. Do not load arbitrary content
// (in particular SVG) as a preview or upload a draft to inspect it.
function staticImage(type, bytes) {
  const size = bytes.byteLength;
  if (size < 12) return false;
  const text = offset => String.fromCharCode(...new Uint8Array(bytes.buffer, offset, 4));
  switch (type) {
    case "image/png":
      if (bytes.getUint32(0) !== 0x89504e47 || text(size - 8) !== "IEND") return false;
      for (let offset = 8; offset + 12 <= size; offset += 12 + bytes.getUint32(offset)) {
        const chunk = text(offset + 4);
        if (chunk === "acTL") return false;
        if (chunk === "IDAT") return true;
      }
      return false;
    case "image/jpeg":
      return bytes.getUint16(0) === 0xffd8 && bytes.getUint16(size - 2) === 0xffd9;
    case "image/webp":
      return size > 20 && text(0) === "RIFF" && text(8) === "WEBP" && bytes.getUint32(4, true) === size - 8 &&
        !(text(12) === "VP8X" && (bytes.getUint8(20) & 2));
    default:
      return false;
  }
}

export async function validateFile(file, t) {
  if (file.size > 10 * 1024 * 1024) throw Error(t("image.size"));
  if (!staticImage(file.type, new DataView(await file.arrayBuffer()))) {
    throw Error(`${t("image.failed")}. ${t("image.format")}`);
  }
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(Error(t("image.failed")));
      img.src = url;
    });
    const { naturalWidth: w, naturalHeight: h } = img;
    if (w > 8192 || h > 8192 || w*h > 8388608) throw Error(t("image.dimensions"));
    await img.decode().catch(() => { throw Error(t("image.failed")); });
  } finally {
    URL.revokeObjectURL(url);
  }
}
