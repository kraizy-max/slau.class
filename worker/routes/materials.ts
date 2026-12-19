// Course documents (issue 8).
//
// The prototype kept each file as text inside a database record, which capped
// files at about 380 KB. Files now go to the R2 bucket, so the limit is the
// MAX_UPLOAD_MB setting (20 MB). Upload is two steps: create the record (JSON),
// then PUT the file's bytes to /api/materials/:id/file.
//
// Downloads are checked on every request: the unit's lecturer, an admin, or a
// student registered for the unit (published documents only).

import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { MaterialView, SessionUser } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { notify } from '../lib/notify';
import { addLetterhead } from '../lib/letterhead';
import { requireRole, signedInUser } from '../lib/session';
import { getSettings } from '../lib/settings';
import { staffUnit } from '../lib/units';
import { audit } from '../lib/users';

export const materialRoutes = new Hono<AppEnv>();

/** Allowed file types. The server decides the content type from the extension, never from the browser. */
const FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  zip: 'application/zip',
};
const SHOWN_INLINE = new Set(['application/pdf', 'image/png', 'image/jpeg']);

function extensionOf(fileName: string): string {
  return (fileName.split('.').pop() ?? '').toLowerCase();
}

function safeFileName(fileName: string): string {
  const cleaned = fileName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim();
  return cleaned.slice(-120) || 'document';
}

interface MaterialRow {
  id: string;
  course_unit_id: string;
  unit_code: string;
  unit_title: string;
  lecturer_id: string;
  title: string;
  category: MaterialView['category'];
  description: string | null;
  link_url: string | null;
  file_key: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  published: number;
  uploaded_by_name: string | null;
  created_at: string;
}

const MATERIAL_SELECT = `
  SELECT m.*, cu.code AS unit_code, cu.title AS unit_title, cu.lecturer_id, ub.display_name AS uploaded_by_name
  FROM materials m JOIN course_units cu ON cu.id = m.course_unit_id LEFT JOIN users ub ON ub.id = m.uploaded_by`;

function toMaterial(r: MaterialRow, viewer: SessionUser): MaterialView {
  return {
    id: r.id,
    courseUnitId: r.course_unit_id,
    unitCode: r.unit_code,
    unitTitle: r.unit_title,
    title: r.title,
    category: r.category,
    description: r.description,
    linkUrl: r.link_url,
    hasFile: Boolean(r.file_key),
    fileName: r.file_name,
    fileSize: r.file_size,
    mimeType: r.mime_type,
    published: Boolean(r.published),
    uploadedByName: r.uploaded_by_name,
    createdAt: r.created_at,
    canEdit: viewer.role === 'admin' || r.lecturer_id === viewer.id,
  };
}

async function canRead(db: D1Database, viewer: SessionUser, row: MaterialRow): Promise<boolean> {
  if (viewer.role === 'admin' || row.lecturer_id === viewer.id) return true;
  if (viewer.role !== 'student' || !row.published) return false;
  const enrolled = await db
    .prepare(`SELECT 1 FROM enrollments WHERE student_id = ? AND course_unit_id = ? AND status = 'enrolled'`)
    .bind(viewer.id, row.course_unit_id)
    .first();
  return Boolean(enrolled);
}

async function editable(c: Context<AppEnv>, id: string): Promise<MaterialRow> {
  const viewer = signedInUser(c);
  const row = await c.env.DB.prepare(`${MATERIAL_SELECT} WHERE m.id = ?`).bind(id).first<MaterialRow>();
  if (!row) throw new ApiError(404, 'No such document.', 'not_found');
  if (viewer.role !== 'admin' && row.lecturer_id !== viewer.id) {
    throw new ApiError(403, 'Only this unit’s lecturer or an administrator can change its documents.', 'forbidden');
  }
  return row;
}

async function announce(c: Context<AppEnv>, row: { course_unit_id: string; unit_code: string; title: string }) {
  const { results } = await c.env.DB.prepare(`SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled'`)
    .bind(row.course_unit_id)
    .all<{ student_id: string }>();
  await notify(
    c,
    results.map((s) => ({
      userId: s.student_id,
      type: 'material',
      title: `New document: ${row.unit_code}`,
      body: row.title,
      linkTab: 'documents',
    }))
  );
}

// ------------------------------------------------------------------ listing

materialRoutes.get('/materials', requireRole('student', 'lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const unitId = c.req.query('courseUnitId');
  const where: string[] = [];
  const args: unknown[] = [];
  if (viewer.role === 'student') {
    where.push(`m.published = 1 AND m.course_unit_id IN (SELECT course_unit_id FROM enrollments WHERE student_id = ? AND status = 'enrolled')`);
    args.push(viewer.id);
  } else if (viewer.role === 'lecturer') {
    where.push('cu.lecturer_id = ?');
    args.push(viewer.id);
  }
  if (unitId) {
    where.push('m.course_unit_id = ?');
    args.push(unitId);
  }
  // Records whose upload never finished (no file and no link) are hidden.
  where.push('(m.file_key IS NOT NULL OR m.link_url IS NOT NULL)');
  const { results } = await c.env.DB.prepare(`${MATERIAL_SELECT} WHERE ${where.join(' AND ')} ORDER BY m.created_at DESC LIMIT 500`)
    .bind(...args)
    .all<MaterialRow>();
  return c.json({ materials: results.map((r) => toMaterial(r, viewer)) });
});

// ------------------------------------------------------------------ creating and uploading

const httpsLink = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => {
    try {
      return new URL(v).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Links must start with https://');

const createSchema = z
  .object({
    title: z.string().trim().min(2, 'Enter a title.').max(160),
    category: z.enum(['lecture_notes', 'slides', 'syllabus', 'lab_guide', 'reading']),
    description: z.string().trim().max(1000).optional(),
    linkUrl: httpsLink.optional().or(z.literal('').transform(() => undefined)),
    published: z.boolean().default(true),
    file: z
      .object({
        name: z.string().trim().min(1).max(200),
        size: z.number().int().positive(),
      })
      .optional(),
  })
  .refine((v) => v.file || v.linkUrl, 'Attach a file or give a link.');

materialRoutes.post('/course-units/:id/materials', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const unit = await staffUnit(c.env.DB, viewer, c.req.param('id'));
  const body = await readJson(c, createSchema);
  const settings = await getSettings(c.env.DB);
  let fileName: string | null = null;
  let mimeType: string | null = null;
  if (body.file) {
    const limit = settings.maxUploadMb * 1024 * 1024;
    if (body.file.size > limit) {
      throw new ApiError(413, `That file is ${(body.file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${settings.maxUploadMb} MB per file.`, 'too_large');
    }
    mimeType = FILE_TYPES[extensionOf(body.file.name)] ?? null;
    if (!mimeType) {
      throw new ApiError(415, 'Upload PDF, Word, PowerPoint, Excel, text, CSV, image (PNG/JPG) or ZIP files.', 'file_type');
    }
    fileName = safeFileName(body.file.name);
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO materials (id, course_unit_id, title, category, description, link_url, file_name, file_size, mime_type,
       published, uploaded_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, unit.id, body.title, body.category, body.description || null, body.linkUrl ?? null, fileName,
      body.file?.size ?? null, mimeType, body.published ? 1 : 0, viewer.id, now, now)
    .run();
  await audit(c.env.DB, viewer.id, 'material.create', { type: 'material', id }, { unit: unit.code, title: body.title });
  // Link-only documents are ready now; file documents are announced once the upload completes.
  if (!body.file && body.published) await announce(c, { course_unit_id: unit.id, unit_code: unit.code, title: body.title });
  return c.json({ id, uploadUrl: body.file ? `/api/materials/${id}/file` : null }, 201);
});

/** The file's bytes. Sent as the raw request body (not JSON), at most MAX_UPLOAD_MB. */
materialRoutes.put('/materials/:id/file', requireRole('lecturer', 'admin'), async (c) => {
  const row = await editable(c, c.req.param('id'));
  if (!row.file_name || !row.mime_type) throw new ApiError(400, 'This document was created as a link, without a file.', 'no_file_expected');
  if (row.file_key) throw new ApiError(409, 'The file has already been uploaded. Delete the document to replace it.', 'already_uploaded');
  const settings = await getSettings(c.env.DB);
  const limit = settings.maxUploadMb * 1024 * 1024;
  const declared = Number(c.req.header('content-length') ?? '0');
  if (declared > limit) throw new ApiError(413, `The limit is ${settings.maxUploadMb} MB per file.`, 'too_large');

  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) throw new ApiError(400, 'The file is empty.', 'empty');
  if (bytes.byteLength > limit) throw new ApiError(413, `The limit is ${settings.maxUploadMb} MB per file.`, 'too_large');

  const key = `materials/${row.course_unit_id}/${row.id}/${row.file_name}`;
  await c.env.FILES.put(key, bytes, {
    httpMetadata: { contentType: row.mime_type },
    customMetadata: { materialId: row.id, uploadedBy: signedInUser(c).id },
  });
  await c.env.DB.prepare('UPDATE materials SET file_key = ?, file_size = ?, updated_at = ? WHERE id = ?')
    .bind(key, bytes.byteLength, nowIso(), row.id)
    .run();
  if (row.published) await announce(c, row);
  return c.json({ ok: true, size: bytes.byteLength });
});

materialRoutes.patch('/materials/:id', requireRole('lecturer', 'admin'), async (c) => {
  const row = await editable(c, c.req.param('id'));
  const body = await readJson(
    c,
    z.object({
      title: z.string().trim().min(2).max(160),
      category: z.enum(['lecture_notes', 'slides', 'syllabus', 'lab_guide', 'reading']),
      description: z.string().trim().max(1000).optional(),
      published: z.boolean(),
    })
  );
  await c.env.DB.prepare('UPDATE materials SET title = ?, category = ?, description = ?, published = ?, updated_at = ? WHERE id = ?')
    .bind(body.title, body.category, body.description || null, body.published ? 1 : 0, nowIso(), row.id)
    .run();
  if (body.published && !row.published && (row.file_key || row.link_url)) await announce(c, { ...row, title: body.title });
  return c.json({ ok: true });
});

materialRoutes.delete('/materials/:id', requireRole('lecturer', 'admin'), async (c) => {
  const row = await editable(c, c.req.param('id'));
  if (row.file_key) await c.env.FILES.delete(row.file_key);
  await c.env.DB.prepare('DELETE FROM materials WHERE id = ?').bind(row.id).run();
  await audit(c.env.DB, signedInUser(c).id, 'material.delete', { type: 'material', id: row.id }, { title: row.title });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ downloading

materialRoutes.get('/materials/:id/download', requireRole('student', 'lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await c.env.DB.prepare(`${MATERIAL_SELECT} WHERE m.id = ?`).bind(c.req.param('id')).first<MaterialRow>();
  if (!row || !row.file_key || !(await canRead(c.env.DB, viewer, row))) {
    throw new ApiError(404, 'Document not found.', 'not_found');
  }
  const object = await c.env.FILES.get(row.file_key);
  if (!object) throw new ApiError(404, 'The file is missing from storage. Ask the lecturer to upload it again.', 'missing_file');

  const mime = row.mime_type ?? 'application/octet-stream';
  const disposition = c.req.query('download') === '1' || !SHOWN_INLINE.has(mime) ? 'attachment' : 'inline';
  const encoded = encodeURIComponent(row.file_name ?? 'document');
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Content-Length': String(object.size),
    'Content-Disposition': `${disposition}; filename="${encoded}"; filename*=UTF-8''${encoded}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  // Anything not shown inline is sandboxed, so even a file containing a script
  // could never run as the portal. (Not applied to PDFs: Chrome's PDF viewer
  // refuses to open in a sandbox.)
  if (disposition === 'attachment') headers['Content-Security-Policy'] = "sandbox; default-src 'none'";

  // PDFs carry the university's name and logo, whether they are opened or downloaded.
  if (mime === 'application/pdf' && object.size <= 25 * 1024 * 1024) {
    const settings = await getSettings(c.env.DB);
    let logo: Uint8Array | null = null;
    try {
      const logoRes = await c.env.ASSETS.fetch(new URL('/slau-logo.png', c.req.url));
      if (logoRes.ok && (logoRes.headers.get('content-type') ?? '').startsWith('image/')) logo = new Uint8Array(await logoRes.arrayBuffer());
    } catch {
      // No logo available (for example in tests): the university name still goes on.
    }
    const branded = await addLetterhead(await object.arrayBuffer(), {
      brand: settings.brandName,
      logo,
      title: row.title,
      unitCode: row.unit_code,
      unitTitle: row.unit_title,
      lecturer: row.uploaded_by_name,
      fileName: row.file_name ?? 'document.pdf',
      forName: viewer.displayName,
      forReg: viewer.regNumber,
      when: new Date().toLocaleString('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' }),
    });
    if (branded) {
      headers['Content-Length'] = String(branded.byteLength);
      return new Response(branded, { headers });
    }
    // Unreadable as a PDF: fall back to the original bytes (the body was already read, so fetch it again).
    const original = await c.env.FILES.get(row.file_key);
    if (original) return new Response(original.body, { headers });
  }
  return new Response(object.body, { headers });
});
