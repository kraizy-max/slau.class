import { ChevronDown, Download, ExternalLink, Eye, EyeOff, FileText, Link2, Trash2, UploadCloud } from 'lucide-react';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import type { MaterialCategory, MaterialView } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatBytes, uploadMaterial } from '../../lib/upload';
import { useApiData } from '../../lib/useApiData';
import { UnitPicker, useStaffUnits } from '../staff/UnitPicker';
import { FormError, inputClass, labelClass, primaryButton, smallButton } from '../ui';

export const CATEGORY_LABEL: Record<MaterialCategory, string> = {
  lecture_notes: 'Lecture notes',
  slides: 'Slides',
  syllabus: 'Course outline',
  lab_guide: 'Lab guide',
  reading: 'Reading',
};

function MaterialRow({ m, onChanged, showUnit }: { m: MaterialView; onChanged?: () => void; showUnit?: boolean }) {
  const toast = useToast();

  async function togglePublished() {
    try {
      await api.patch(`/materials/${m.id}`, { title: m.title, category: m.category, description: m.description ?? undefined, published: !m.published });
      onChanged?.();
    } catch (err) {
      toast({ title: 'Could not update', message: errorMessage(err), tone: 'warning' });
    }
  }

  async function remove() {
    if (!window.confirm(`Delete "${m.title}"? The file is removed for everyone.`)) return;
    try {
      await api.delete(`/materials/${m.id}`);
      onChanged?.();
    } catch (err) {
      toast({ title: 'Could not delete', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <li className="py-3 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        {m.hasFile ? <FileText className="w-5 h-5 text-[#9E0B1E] dark:text-rose-400 shrink-0 mt-0.5" /> : <Link2 className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />}
        <div className="min-w-0">
          <div className="text-sm font-medium text-slate-900 dark:text-white">
            {m.title}
            {!m.published && <span className="ml-2 text-[11px] text-amber-700">Hidden from students</span>}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {showUnit && <span className="font-inter">{m.unitCode} · </span>}
            {CATEGORY_LABEL[m.category]}
            {m.fileName && ` · ${m.fileName} (${formatBytes(m.fileSize)})`} · {new Date(m.createdAt).toLocaleDateString('en-UG', { dateStyle: 'medium' })}
            {m.uploadedByName && ` · ${m.uploadedByName}`}
          </div>
          {m.description && <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{m.description}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {m.hasFile && (
          <>
            <a href={`/api/materials/${m.id}/download`} target="_blank" rel="noopener" className={smallButton}>
              <ExternalLink className="w-3 h-3" /> Open
            </a>
            <a href={`/api/materials/${m.id}/download?download=1`} className={smallButton}>
              <Download className="w-3 h-3" /> Download
            </a>
          </>
        )}
        {m.linkUrl && (
          <a href={m.linkUrl} target="_blank" rel="noopener noreferrer" className={smallButton}>
            <Link2 className="w-3 h-3" /> Open link
          </a>
        )}
        {m.canEdit && onChanged && (
          <>
            <button type="button" onClick={() => void togglePublished()} className={smallButton}>
              {m.published ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />} {m.published ? 'Hide' : 'Publish'}
            </button>
            <button type="button" onClick={() => void remove()} className={`${smallButton} text-red-600 dark:text-red-400`}>
              <Trash2 className="w-3 h-3" /> Delete
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Lecturers and admins: upload and manage documents for a unit. */
export function StaffDocuments() {
  const units = useStaffUnits();
  const [unitId, setUnitId] = useState('');
  const [version, setVersion] = useState(0);
  const materials = useApiData<{ materials: MaterialView[] }>(unitId ? `/materials?courseUnitId=${unitId}&v=${version}` : null);
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Lecture notes &amp; documents</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Registered students see published documents on their module cards and in their document repository.</p>
      </div>
      {units.data && <UnitPicker units={units.data.units} value={unitId} onChange={setUnitId} />}
      {unitId && <UploadForm key={unitId} unitId={unitId} onUploaded={() => setVersion((v) => v + 1)} />}
      {unitId && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">Documents ({materials.data?.materials.length ?? 0})</h3>
          {materials.error && <p className="text-sm text-red-700">{materials.error}</p>}
          {(materials.data?.materials.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500 py-4">Nothing uploaded for this unit yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {materials.data!.materials.map((m) => (
                <MaterialRow key={m.id} m={m} onChanged={() => setVersion((v) => v + 1)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function UploadForm({ unitId, onUploaded }: { unitId: string; onUploaded: () => void }) {
  const { settings } = useSignedIn();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MaterialCategory>('lecture_notes');
  const [description, setDescription] = useState('');
  const [link, setLink] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const limitBytes = settings.maxUploadMb * 1024 * 1024;

  function pick(f: File | null) {
    setError('');
    if (f && f.size > limitBytes) {
      setFile(null);
      setError(`"${f.name}" is ${formatBytes(f.size)}. The limit is ${settings.maxUploadMb} MB per file. Compress it, split it, or share it as a link.`);
      return;
    }
    setFile(f);
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!file && !link.trim()) return setError('Choose a file or paste a link.');
    try {
      if (file) {
        setProgress(0);
        await uploadMaterial(unitId, { title, category, description: description || undefined, published: true }, file, setProgress);
      } else {
        await api.post(`/course-units/${unitId}/materials`, { title, category, description: description || undefined, linkUrl: link.trim(), published: true });
      }
      toast({ title: 'Document published', message: title, tone: 'success' });
      setTitle('');
      setDescription('');
      setLink('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      onUploaded();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files?.[0] ?? null);
        }}
        onClick={() => fileRef.current?.click()}
        className="cursor-pointer border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center hover:border-[#9E0B1E] transition-colors"
      >
        <UploadCloud className="w-7 h-7 mx-auto text-slate-400 mb-1" />
        <div className="text-sm text-slate-700 dark:text-slate-200">{file ? `${file.name} (${formatBytes(file.size)})` : 'Drop a file here or click to choose'}</div>
        <div className="text-[11px] text-slate-500 mt-1">
          PDF, Word, PowerPoint, Excel, text, images or ZIP · up to {settings.maxUploadMb} MB per file
        </div>
        <input ref={fileRef} type="file" className="hidden" onChange={(e) => pick(e.target.files?.[0] ?? null)} accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.png,.jpg,.jpeg,.zip" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="doc-title">Title</label>
          <input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass} htmlFor="doc-cat">Type</label>
          <select id="doc-cat" value={category} onChange={(e) => setCategory(e.target.value as MaterialCategory)} className={inputClass}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
      </div>
      {!file && (
        <div>
          <label className={labelClass} htmlFor="doc-link">Or a link instead of a file (https)</label>
          <input id="doc-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" className={inputClass} />
        </div>
      )}
      <div>
        <label className={labelClass} htmlFor="doc-desc">Short description (optional)</label>
        <input id="doc-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} className={inputClass} />
      </div>
      {progress !== null && (
        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-[#9E0B1E] transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
      <FormError message={error} />
      <button type="submit" disabled={progress !== null} className={primaryButton}>
        <UploadCloud className="w-4 h-4" /> {progress !== null ? `Uploading… ${progress}%` : 'Publish document'}
      </button>
    </form>
  );
}

/** Students: every published document for their registered units. */
export function DocumentRepository() {
  const { data, error, loading } = useApiData<{ materials: MaterialView[] }>('/materials');
  const [unit, setUnit] = useState('');
  const [category, setCategory] = useState('');
  const list = useMemo(
    () => (data?.materials ?? []).filter((m) => (!unit || m.unitCode === unit) && (!category || m.category === category)),
    [data, unit, category]
  );
  const units = useMemo(() => [...new Set((data?.materials ?? []).map((m) => m.unitCode))].sort(), [data]);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Document repository</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Lecture notes, slides and readings for the modules you are registered for.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit" className={`${inputClass} w-auto`}>
          <option value="">All modules</option>
          {units.map((u) => <option key={u}>{u}</option>)}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Type" className={`${inputClass} w-auto`}>
          <option value="">All types</option>
          {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        {loading && !data ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-6">No documents yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((m) => <MaterialRow key={m.id} m={m} showUnit />)}
          </ul>
        )}
      </div>
    </section>
  );
}

/** The few most recent documents for one unit, for its module card. */
export function UnitDocumentsList({ materials, onOpenAll }: { materials: MaterialView[]; onOpenAll: () => void }) {
  const [open, setOpen] = useState(false);
  if (!materials.length) return null;
  return (
    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
          Documents ({materials.length})
        </button>
        <button type="button" onClick={onOpenAll} className="text-[11px] font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline">All</button>
      </div>
      {open && (
        <ul className="space-y-1 mt-1.5">
          {materials.slice(0, 3).map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{m.title}</span>
              {m.hasFile ? (
                <a href={`/api/materials/${m.id}/download`} target="_blank" rel="noopener" className="shrink-0 text-[#9E0B1E] dark:text-rose-400 hover:underline">Open</a>
              ) : m.linkUrl ? (
                <a href={m.linkUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[#9E0B1E] dark:text-rose-400 hover:underline">Link</a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
