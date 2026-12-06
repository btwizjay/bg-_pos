'use client';

import { useState } from 'react';

// The style's photo: take or choose one; it is shrunk to 640 px and sent with the form.
export default function PhotoField({ current }) {
  const [photo, setPhoto] = useState('');
  async function pick(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 640 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    setPhoto(c.toDataURL('image/jpeg', 0.72));
  }
  return (
    <div className="field">
      <label htmlFor="ub-photo">Photo</label>
      {(photo || current) && <img src={photo || current} alt="Style" className="ub-photo" />}
      <input id="ub-photo" type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); }} />
      <input type="hidden" name="photo" value={photo} />
      {current && <label className="check small"><input type="checkbox" name="remove_photo" /> Remove the photo</label>}
    </div>
  );
}
