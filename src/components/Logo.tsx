/**
 * The university logo, drawn straight onto the page with no box behind it. "auto" follows the
 * theme (the normal logo on light pages, the white-lettered one on dark pages); "light" always
 * uses the white-lettered logo, for photos and other dark backgrounds.
 */
export function Logo({ className = '', tone = 'auto' }: { className?: string; tone?: 'auto' | 'light' }) {
  if (tone === 'light') {
    return <img src="/slau-logo-light.png" alt="St. Lawrence University" className={className} />;
  }
  return (
    <>
      <img src="/slau-logo.png" alt="St. Lawrence University" className={`${className} dark:hidden`} />
      <img src="/slau-logo-light.png" alt="" aria-hidden="true" className={`${className} hidden dark:block`} />
    </>
  );
}
