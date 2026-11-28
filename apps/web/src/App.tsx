import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AlertCircle, Loader2, Upload } from 'lucide-react';
import type { CreateReviewRequest, DocumentType } from '@lomi/shared';
import { DocumentDetail } from './components/DocumentDetail';
import { DocumentList } from './components/DocumentList';
import { UploadModal } from './components/UploadModal';
import {
  fetchDocumentDetail,
  fetchDocuments,
  retryDocumentExtraction,
  submitValueReview,
  uploadDocument,
  uploadDocumentVersion,
} from './lib/api';
import { isActiveExtractionStatus } from './lib/format';

export function App() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewedVersion, setViewedVersion] = useState<number | undefined>(undefined);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [submittingValueId, setSubmittingValueId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['documents'],
    queryFn: fetchDocuments,
    // Poll every 2s only while at least one document is queued or extracting.
    refetchInterval: (query) => {
      const items = query.state.data;
      if (!items) return false;
      return items.some((doc) => isActiveExtractionStatus(doc.status)) ? 2000 : false;
    },
  });

  const documents = listQuery.data ?? [];
  const activeDocumentId = selectedId ?? documents[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['document', activeDocumentId, viewedVersion ?? 'current'],
    queryFn: () => fetchDocumentDetail(activeDocumentId!, viewedVersion),
    enabled: Boolean(activeDocumentId),
    // Poll every 2s only while the current or viewed version is queued or extracting.
    refetchInterval: (query) => {
      const detail = query.state.data;
      if (!detail) return false;
      if (
        isActiveExtractionStatus(detail.status) ||
        isActiveExtractionStatus(detail.viewedVersion.status)
      ) {
        return 2000;
      }
      return false;
    },
  });

  const uploadDocMutation = useMutation({
    mutationFn: (params: { type: DocumentType; title?: string; file: File }) =>
      uploadDocument(params),
    onSuccess: (created) => {
      setSelectedId(created.id);
      setViewedVersion(undefined);
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      void queryClient.invalidateQueries({ queryKey: ['document', created.id] });
    },
  });

  const uploadVersionMutation = useMutation({
    mutationFn: (file: File) => uploadDocumentVersion(activeDocumentId!, file),
    onSuccess: (updated) => {
      setViewedVersion(undefined);
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      void queryClient.invalidateQueries({ queryKey: ['document', updated.id] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: () => retryDocumentExtraction(activeDocumentId!),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      void queryClient.invalidateQueries({ queryKey: ['document', updated.id] });
    },
  });

  async function handleReview(valueId: string, payload: CreateReviewRequest) {
    setSubmittingValueId(valueId);
    try {
      await submitValueReview(valueId, payload);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['documents'] }),
        queryClient.invalidateQueries({ queryKey: ['document', activeDocumentId] }),
      ]);
    } finally {
      setSubmittingValueId(null);
    }
  }

  const anyExtracting = documents.some((d) => isActiveExtractionStatus(d.status));
  const totalPendingFields = documents.reduce(
    (sum, d) => sum + (d.status === 'extracted' ? d.progress.pending : 0),
    0,
  );

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-seal" aria-hidden="true">
              L
            </span>
            <span className="brand-title">Lomi Proof</span>
          </div>
          <span className="topbar-divider" aria-hidden="true" />
          <span className="topbar-context">
            {anyExtracting ? (
              <span className="topbar-live">
                <Loader2 size={13} className="spin" />
                Extracting documents
              </span>
            ) : totalPendingFields > 0 ? (
              <span>{totalPendingFields} pending fields across queue</span>
            ) : (
              <span>All extractions verified</span>
            )}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setUploadOpen(true)}
        >
          <Upload size={14} />
          Upload PDF
        </button>
      </header>

      <div className="workspace">
        <DocumentList
          documents={documents}
          selectedId={activeDocumentId}
          onSelect={(id) => {
            setSelectedId(id);
            setViewedVersion(undefined);
          }}
          isLoading={listQuery.isLoading}
        />

        <main className="workspace-main">
          {listQuery.isError ? (
            <div className="empty-screen">
              <AlertCircle size={20} />
              <p>Could not load documents: {listQuery.error.message}</p>
            </div>
          ) : !activeDocumentId ? (
            <div className="empty-screen">
              <p>Select a document from the queue or upload a PDF to begin proofing.</p>
            </div>
          ) : detailQuery.isLoading ? (
            <div className="empty-screen">
              <Loader2 size={20} className="spin" />
              <p>Loading verification desk...</p>
            </div>
          ) : detailQuery.isError || !detailQuery.data ? (
            <div className="empty-screen">
              <AlertCircle size={20} />
              <p>
                Could not load document:{' '}
                {detailQuery.error instanceof Error
                  ? detailQuery.error.message
                  : 'Unknown error'}
              </p>
            </div>
          ) : (
            <DocumentDetail
              key={`${detailQuery.data.id}-${detailQuery.data.viewedVersion.id}`}
              detail={detailQuery.data}
              viewedVersionNumber={viewedVersion}
              onSelectVersion={setViewedVersion}
              onUploadNewVersion={async (file) => {
                await uploadVersionMutation.mutateAsync(file);
              }}
              onRetry={async () => {
                await retryMutation.mutateAsync();
              }}
              onReview={handleReview}
              isUploadingVersion={uploadVersionMutation.isPending}
              isRetrying={retryMutation.isPending}
              submittingValueId={submittingValueId}
            />
          )}
        </main>
      </div>

      <UploadModal
        isOpen={uploadOpen}
        isSubmitting={uploadDocMutation.isPending}
        onClose={() => setUploadOpen(false)}
        onSubmit={async (params) => {
          await uploadDocMutation.mutateAsync(params);
        }}
      />
    </div>
  );
}
