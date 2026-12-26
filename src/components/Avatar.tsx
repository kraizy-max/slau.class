import { Camera } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useSignedIn } from '../context/SessionContext';
import { api, errorMessage } from '../lib/api';
import { avatarChanged } from '../lib/avatars';
import { UserAvatar, type AvatarSize } from './UserAvatar';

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

/**
 * The signed-in person's picture; click it to change it. The new picture is used for them
 * everywhere in the portal (top bar, sidebar, class lists, registers and messages).
 */
export function Avatar({ size = 'md', badge = false }: { size?: AvatarSize; badge?: boolean }) {
  const toast = useToast();
  const { user } = useSignedIn();

  async function upload(file: File) {
    try {
      const image = await toSquareJpeg(file);
      await api.put('/me/avatar', { image });
      avatarChanged(user.id);
      toast({ title: 'Profile picture saved', message: 'It now shows everywhere in the portal.', tone: 'success' });
    } catch (err) {
      toast({ title: 'Picture not saved', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <label title="Change profile picture" className="relative inline-flex shrink-0 cursor-pointer rounded-full">
      <UserAvatar userId={user.id} name={user.displayName} size={size} />
      {badge && (
        <span className="absolute -bottom-0.5 -right-0.5 grid place-items-center w-4 h-4 rounded-full bg-white text-[#9E0B1E] ring-1 ring-slate-200 dark:bg-slate-800 dark:text-rose-300 dark:ring-slate-600">
          <Camera className="w-2.5 h-2.5" aria-hidden="true" />
        </span>
      )}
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
