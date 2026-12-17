import { useState } from 'react';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';

/** Crops to a square and shrinks to 256px, so uploads stay tiny. */
async function toSquareJpeg(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 256, 256);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** The signed-in person's picture; click it to change it. */
export function Avatar({ initials }: { initials: string }) {
  const toast = useToast();
  const [src, setSrc] = useState('/api/me/avatar');
  const [missing, setMissing] = useState(false);

  async function upload(file: File) {
    try {
      const image = await toSquareJpeg(file);
      await api.put('/me/avatar', { image });
      setSrc(image);
      setMissing(false);
      toast({ title: 'Profile picture saved', message: 'Looking good.', tone: 'success' });
    } catch (err) {
      toast({ title: 'Picture not saved', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <label title="Change profile picture" className="w-9 h-9 shrink-0 rounded-full overflow-hidden cursor-pointer bg-[#9E0B1E] text-white text-xs font-bold flex items-center justify-center">
      {missing ? initials : <img src={src} alt="Your profile picture" onError={() => setMissing(true)} className="w-full h-full object-cover" />}
      <input
        type="file"
        accept="image/*"
        aria-label="Change profile picture"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
    </label>
  );
}
