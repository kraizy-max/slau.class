import { api, ApiRequestError, NetworkError } from './api';

/**
 * Creates a document record, then uploads the file's bytes with progress
 * reporting (fetch cannot report upload progress, so this uses XMLHttpRequest).
 */
export async function uploadMaterial(
  unitId: string,
  meta: { title: string; category: string; description?: string; published: boolean },
  file: File,
  onProgress: (percent: number) => void
): Promise<string> {
  const { id, uploadUrl } = await api.post<{ id: string; uploadUrl: string }>(`/course-units/${unitId}/materials`, {
    ...meta,
    file: { name: file.name, size: file.size },
  });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = `Upload failed (${xhr.status}).`;
      try {
        message = (JSON.parse(xhr.responseText) as { error?: string }).error ?? message;
      } catch {
        // Keep the generic message.
      }
      reject(new ApiRequestError(xhr.status, message));
    };
    xhr.onerror = () => reject(new NetworkError());
    xhr.send(file);
  });
  return id;
}

export function formatBytes(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
