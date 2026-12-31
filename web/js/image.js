// Shrinks a camera photo on the phone before upload. Documents keep more detail so they stay readable.

function photoSpec(field) {
  return field.includes('_Doc_') ? { maxEdge: 2400, quality: 0.85 } : { maxEdge: 1600, quality: 0.8 };
}

// Scales to fit maxEdge on the long side, and never enlarges.
function fitSize(width, height, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// file: a photo from <input type="file">. Returns a JPEG Blob, turned upright and without the original's EXIF data.
async function shrinkPhoto(file, field) {
  const { maxEdge, quality } = photoSpec(field);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (err) {
    throw new Error('เปิดรูปนี้ไม่ได้ กรุณาถ่ายใหม่');
  }
  const canvas = document.createElement('canvas');
  Object.assign(canvas, fitSize(bitmap.width, bitmap.height, maxEdge));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  canvas.width = canvas.height = 0; // frees memory at once on small phones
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
