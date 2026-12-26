import { avatarMissing, initialsOf, useAvatarSrc } from '../lib/avatars';

const SIZES = { xs: 24, sm: 32, md: 36, lg: 44, xl: 64 } as const;
export type AvatarSize = keyof typeof SIZES;

/**
 * A person's profile picture, or their initials when they have none. It is the one picture
 * used for that person everywhere in the portal, and it updates as soon as they change it.
 */
export function UserAvatar({
  userId,
  name,
  size = 'md',
  rounded = 'full',
  className = '',
}: {
  userId: string;
  name: string;
  size?: AvatarSize;
  /** "full" is a circle; "xl" is a softly rounded square. */
  rounded?: 'full' | 'xl';
  className?: string;
}) {
  const src = useAvatarSrc(userId);
  const px = SIZES[size];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br from-[#9E0B1E] to-[#5C0712] text-white font-bold select-none ${rounded === 'full' ? 'rounded-full' : 'rounded-2xl'} ${className}`}
      style={{ width: px, height: px, fontSize: Math.round(px * 0.36) }}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => avatarMissing(userId)} className="w-full h-full object-cover" />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
