import type {
  CreateReviewRequest,
  DocumentDetailDto,
  DocumentListItemDto,
  DocumentType,
  ExtractedValueDto,
} from '@lomi/shared';

const API_BASE =
  (import.meta.env.VITE_API_BASE_PATH as string | undefined) ?? '/api';

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        message = body.message.join(', ');
      } else if (typeof body.message === 'string') {
        message = body.message;
      }
    } catch {
      // Fall back to status message.
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function fetchDocuments(): Promise<DocumentListItemDto[]> {
  const res = await fetch(`${API_BASE}/documents`);
  return parseJson<DocumentListItemDto[]>(res);
}

export async function fetchDocumentDetail(
  documentId: string,
  versionNumber?: number,
): Promise<DocumentDetailDto> {
  const path =
    versionNumber !== undefined
      ? `${API_BASE}/documents/${encodeURIComponent(documentId)}/versions/${versionNumber}`
      : `${API_BASE}/documents/${encodeURIComponent(documentId)}`;
  const res = await fetch(path);
  return parseJson<DocumentDetailDto>(res);
}

export async function uploadDocument(params: {
  type: DocumentType;
  title?: string;
  file: File;
}): Promise<DocumentDetailDto> {
  const form = new FormData();
  form.append('type', params.type);
  if (params.title?.trim()) {
    form.append('title', params.title.trim());
  }
  form.append('file', params.file);

  const res = await fetch(`${API_BASE}/documents`, {
    method: 'POST',
    body: form,
  });
  return parseJson<DocumentDetailDto>(res);
}

export async function uploadDocumentVersion(
  documentId: string,
  file: File,
): Promise<DocumentDetailDto> {
  const form = new FormData();
  form.append('file', file);

  const res = await fetch(
    `${API_BASE}/documents/${encodeURIComponent(documentId)}/versions`,
    {
      method: 'POST',
      body: form,
    },
  );
  return parseJson<DocumentDetailDto>(res);
}

export async function retryDocumentExtraction(
  documentId: string,
): Promise<DocumentDetailDto> {
  const res = await fetch(
    `${API_BASE}/documents/${encodeURIComponent(documentId)}/retry`,
    {
      method: 'POST',
    },
  );
  return parseJson<DocumentDetailDto>(res);
}

export async function submitValueReview(
  valueId: string,
  payload: CreateReviewRequest,
): Promise<ExtractedValueDto> {
  const res = await fetch(
    `${API_BASE}/values/${encodeURIComponent(valueId)}/review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<ExtractedValueDto>(res);
}
