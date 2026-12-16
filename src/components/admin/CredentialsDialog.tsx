import { X } from 'lucide-react';

/** Tells the admin what to give the person after creating or resetting their account. */
export function CredentialsDialog({
  title,
  name,
  signInWith,
  password,
  onClose,
}: {
  title: string;
  name: string;
  signInWith: string;
  password: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50" role="dialog" aria-modal="true" aria-labelledby="cred-title">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="cred-title" className="text-base font-bold text-slate-900 dark:text-white">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">Give {name} these sign-in details:</p>
        <dl className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Sign in with</dt>
            <dd className="font-inter font-semibold text-slate-900 dark:text-white text-right break-all">{signInWith}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">Password</dt>
            <dd className="font-inter font-semibold text-slate-900 dark:text-white">{password}</dd>
          </div>
        </dl>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          The first time they sign in, the portal makes them choose their own password before they can do anything else.
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
