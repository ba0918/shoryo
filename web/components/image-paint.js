export function paint(canvas, image, marks, pins = false) {
  const width = canvas.width = image.naturalWidth;
  const height = canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const scale = Math.max(.35, Math.min(width, 2 * height) / 1200);
  ctx.strokeStyle = ctx.fillStyle = "#d53439";
  ctx.lineWidth = 5 * scale;
  ctx.lineCap = "round";
  for (const mark of marks) {
    const x = mark.x * width, y = mark.y * height;
    const X = mark.endX * width, Y = mark.endY * height;
    if (mark.kind === "rect") ctx.strokeRect(x, y, X - x, Y - y);
    if (mark.kind === "arrow") {
      const angle = Math.atan2(Y - y, X - x);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(X, Y);
      for (const a of [angle - .5, angle + .5]) {
        ctx.moveTo(X, Y);
        ctx.lineTo(X - 22 * scale * Math.cos(a), Y - 22 * scale * Math.sin(a));
      }
      ctx.stroke();
    }
  }
  if (!pins) return;
  for (const mark of marks) {
    ctx.beginPath();
    ctx.arc(mark.x * width, mark.y * height, 21 * scale, 0, 7);
    ctx.fill();
    ctx.save();
    ctx.fillStyle = "white";
    ctx.font = `bold ${24 * scale}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(mark.number, mark.x * width, mark.y * height + 8 * scale, 36 * scale);
    ctx.restore();
  }
}
