// Shrinks a camera photo on the phone before upload. Documents keep more detail so they stay readable.

function photoSpec(field) {
  return field.includes('_Doc_') ? { maxEdge: 2400, quality: 0.85 } : { maxEdge: 1600, quality: 0.8 };
}

// Scales to fit maxEdge on the long side, and never enlarges.
function fitSize(width, height, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// The largest centred square, scaled down to at most size x size.
function cropSquare(width, height, size) {
  const side = Math.min(width, height);
  const edge = Math.min(size, side);
  return { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), side, width: edge, height: edge };
}

function shrinkPhoto(file, field) {
  const { maxEdge, quality } = photoSpec(field);
  return toJpeg(file, quality, (w, h) => ({ x: 0, y: 0, w, h, ...fitSize(w, h, maxEdge) }));
}

function profilePhoto(file) {
  return toJpeg(file, 0.85, (w, h) => {
    const c = cropSquare(w, h, 512);
    return { ...c, w: c.side, h: c.side };
  });
}

// file: a photo from <input type="file">. Returns a JPEG Blob, turned upright and without the original's EXIF data.
// layout(width, height) gives the part of the photo to keep (x, y, w, h) and the output size (width, height).
async function toJpeg(file, quality, layout) {
  const canvas = await photoCanvas(file, layout);
  try {
    return await canvasJpeg(canvas, quality);
  } finally {
    freeCanvas(canvas);
  }
}

async function photoCanvas(file, layout) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (err) {
    throw new Error('เปิดรูปนี้ไม่ได้ กรุณาถ่ายใหม่');
  }
  const canvas = drawCanvas(bitmap, layout(bitmap.width, bitmap.height));
  bitmap.close();
  return canvas;
}

function drawCanvas(image, { x, y, w, h, width, height }) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, width, height);
  return canvas;
}

function freeCanvas(canvas) {
  canvas.width = canvas.height = 0; // frees memory at once on small phones
}

async function canvasJpeg(canvas, quality) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('ย่อรูปไม่สำเร็จ กรุณาถ่ายใหม่');
  return blob;
}

// The part after 'data:image/jpeg;base64,', as photo.upload expects.
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('อ่านรูปไม่สำเร็จ กรุณาถ่ายใหม่'));
    reader.readAsDataURL(blob);
  });
}
