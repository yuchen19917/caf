import { WorkflowProgress } from './WorkflowProgress';
import { systemText } from '../lib/systemText';
import { FulfillmentPanel } from './FulfillmentPanel';
import { cafApi } from '../lib/api';
import { loadAttachment } from '../lib/attachmentFile';
import { PreviewDrawer } from './PreviewDrawer';
import { RecordList } from './RecordList';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertTriangle, CheckCircle2, XCircle, Eye, UserCheck, FileText, Download, ImageIcon, X, ClipboardCheck, Clock3, Archive } from 'lucide-react';
import { cn } from '../lib/utils';
import type { CustomerApplicationForm } from '../types';
import { useApplications } from '../context/ApplicationContext';
import { fileStorage, type UploadedFile } from '../lib/fileStorage';

function translateCafStatus(status: string, t: TFunction) {
  switch (status) {
    case 'Pending':
      return t('audit_portal.status_pending');
    case 'Rejected':
      return t('audit_portal.status_rejected');
    case 'Approved':
      return t('audit_portal.status_approved');
    case 'Correction':
      return t('audit_portal.status_correction');
    case 'Archived':
      return t('audit_portal.status_archived');
    default:
      return status;
  }
}

function AuditStatusBadge({ status, t }: { status: CustomerApplicationForm['status']; t: TFunction }) {
  const styles = {
    Pending: { Icon: Clock3, color: 'border-amber-200 bg-amber-50 text-amber-700' },
    Approved: { Icon: CheckCircle2, color: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
    Rejected: { Icon: XCircle, color: 'border-rose-200 bg-rose-50 text-rose-700' },
    Correction: { Icon: AlertTriangle, color: 'border-orange-200 bg-orange-50 text-orange-700' },
    Archived: { Icon: Archive, color: 'border-blue-200 bg-blue-50 text-blue-700' },
    Draft: { Icon: FileText, color: 'border-slate-200 bg-slate-50 text-slate-600' },
  };
  const { Icon, color } = styles[status];
  return <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold', color)}>
    <Icon size={14} aria-hidden="true" className="shrink-0" />
    {translateCafStatus(status, t)}
  </span>;
}

function translateServiceType(serviceType: string, t: TFunction) {
  if (serviceType === 'Prepaid') return t('audit_portal.service_prepaid');
  if (serviceType === 'Postpaid') return t('audit_portal.service_postpaid');
  if (serviceType === 'Data Only') return t('audit_portal.service_data_only');
  return serviceType;
}

function customerTypeLabel(ct: string, t: TFunction) {
  if (ct === 'Individual') return t('templates_page.customer_type_individual');
  if (ct === 'Corporate') return t('templates_page.customer_type_corporate');
  return ct;
}

function formatSubmissionDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value || '—' : new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export default function AuditPortal({ initialReviewId }: { initialReviewId?: string }) {
  const { t } = useTranslation();
  const { cafs, approveCAF, approveAndArchive, rejectCAF, requestCorrection, refresh } = useApplications();
  const queue = useMemo(
    () => cafs.filter((c) => c.status === 'Pending' || c.status === 'Approved' || c.status === 'Rejected'),
    [cafs]
  );
  const [selectedAudit, setSelectedAudit] = useState<CustomerApplicationForm | null>(() =>
    queue.find(caf => caf.id === initialReviewId) ?? null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'approved' | 'archived' | 'rejected' | 'correction'; cafId: string } | null>(null);
  const [previewFile, setPreviewFile] = useState<UploadedFile | null>(null);
  const [documentFiles, setDocumentFiles] = useState<Map<string, UploadedFile>>(new Map());
  const [reviewError, setReviewError] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [correctionCode, setCorrectionCode] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');

  function openReview(caf: CustomerApplicationForm) {
    setActionFeedback(null);
    setDocumentFiles(new Map());
    setReviewError('');
    setCorrectionCode('');
    setCorrectionReason('');
    setSelectedAudit(caf);
  }

  function closeReview() {
    setPreviewFile(null);
    setSelectedAudit(null);
  }

  // Load files for selected audit
  useEffect(() => {
    if (!selectedAudit) {
      setDocumentFiles(new Map());
      return;
    }

    let cancelled = false;
    const loadFiles = async () => {
      const filesMap = new Map<string, UploadedFile>();
      
      for (const doc of selectedAudit.documents) {
        try {
          const file = await loadAttachment(selectedAudit, doc);
          if (file) filesMap.set(doc.id, file);
        } catch (error) {
          console.error(`Error loading attachment ${doc.id}:`, error);
        }
      }
      
      if (!cancelled) setDocumentFiles(filesMap);
    };

    loadFiles();
    return () => { cancelled = true; };
  }, [selectedAudit]);

  async function submitReview(type: 'approved' | 'archived' | 'rejected' | 'correction') {
    if (!selectedAudit || reviewing) return;
    const cafId = selectedAudit.id;
    setReviewError('');
    setReviewing(true);
    try {
      if (type === 'approved') {
        await approveCAF(cafId);
      } else if (type === 'archived') {
        await approveAndArchive(cafId);
      } else if (type === 'rejected') {
        await cafApi.update(cafId, { status: 'Rejected', reason: correctionReason } as any); await refresh();
      } else {
        await requestCorrection(cafId, { requirementCode: correctionCode || 'identity', reason: correctionReason });
      }
      closeReview();
      setActionFeedback({ type, cafId });
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Unable to update the application.');
    } finally {
      setReviewing(false);
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <div><h2 className="text-3xl font-bold text-slate-800">{t('audit_portal.queue_title')}</h2>
        <p className="mt-1 text-sm text-slate-500">Review customer registration details, supporting documents and the selected service before making a decision.</p></div>
      <RecordList<CustomerApplicationForm> rows={queue}
        columns={[t('document_library.caf_number'), t('caf_list.col_customer'), 'MSISDN', systemText('Initiator'), t('caf_list.col_type'),
          t('record_list.service'), 'Plan / Product', 'Submitted', t('caf_list.col_status'), t('templates_page.table_actions')]}
        search={caf => [caf.id, caf.fullName, caf.msisdn, caf.createdByName, caf.createdByUsername, caf.serviceType, caf.planName, caf.blueprintSnapshot?.name || '']}
        filters={[{ label: t('caf_list.col_status'), value: caf => caf.status, display: value => translateCafStatus(value, t) }]}
        renderRow={caf => (
          <tr key={caf.id} className={selectedAudit?.id === caf.id ? 'bg-indigo-50' : 'hover:bg-slate-50'}>
            <td>{caf.id}</td>
            <td>{caf.fullName}</td>
            <td className="whitespace-nowrap">{caf.msisdn || '—'}</td>
            <td><span className="block">{caf.createdByName || caf.createdByUsername || '—'}</span><span className="text-xs text-slate-400">{caf.createdByUsername}</span></td>
            <td>{caf.customerType}</td>
            <td>{translateServiceType(caf.serviceType, t)}</td>
            <td>{caf.planName || caf.blueprintSnapshot?.product || '—'}</td>
            <td className="whitespace-nowrap">{formatSubmissionDate(caf.submissionDate)}</td>
            <td><AuditStatusBadge status={caf.status} t={t} /></td>
            <td><button type="button" onClick={() => openReview(caf)}
              aria-label={t('document_library.view_details') + ' ' + caf.id}
              className="rounded-lg p-2 text-indigo-600 hover:bg-indigo-100"><Eye size={16} /></button></td>
          </tr>
        )}
      />

      {actionFeedback && (
        <p role="status" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium">
          {actionFeedback.cafId} · {actionFeedback.type === 'archived' ? 'Archived' : actionFeedback.type === 'approved' ? 'Review step completed' : t('audit_portal.result_' + actionFeedback.type)}
        </p>
      )}

      {selectedAudit && (
        <PreviewDrawer label={selectedAudit.fullName} onClose={closeReview} busy={reviewing}>
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <h3 id="audit-drawer-title" className="break-words text-lg font-semibold text-slate-900">Customer registration review</h3>
                <p className="mt-1 text-sm text-slate-500">{selectedAudit.id} · {selectedAudit.fullName} · {translateCafStatus(selectedAudit.status, t)}</p>
              </div>
              <button type="button" onClick={closeReview} disabled={reviewing}
                aria-label={t('document_library.close')} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50">
                <X size={20} />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
              <WorkflowProgress cafId={selectedAudit.id} /><FulfillmentPanel caf={cafs.find(item=>item.id===selectedAudit.id) || selectedAudit} />
              <AuditReviewDetails caf={selectedAudit} files={documentFiles} onPreview={setPreviewFile} reviewing={reviewing} t={t} />
            {selectedAudit.status === 'Pending' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Attachment to replace
                  <select className="mt-1 block w-full rounded border p-2" value={correctionCode}
                    onChange={event => setCorrectionCode(event.target.value)}>
                    <option value="">Select an attachment</option>
                    {selectedAudit.documents.map(doc => <option key={doc.id} value={doc.requirementCode}>{doc.type}</option>)}
                  </select>
                </label>
                <label className="text-sm">Correction reason
                  <input className="mt-1 block w-full rounded border p-2" maxLength={500} value={correctionReason}
                    onChange={event => setCorrectionReason(event.target.value)} />
                </label>
              </div>
            )}
            {reviewError && <p role="alert" className="text-sm text-rose-700">{reviewError}</p>}
            </div>
            <footer className="grid shrink-0 grid-cols-1 gap-2 border-t border-slate-200 bg-white px-5 py-4 min-[420px]:grid-cols-3 sm:px-6">
              <button
                type="button"
                onClick={() => submitReview(selectedAudit.status === 'Approved' ? 'archived' : 'approved')}
                disabled={reviewing || !(selectedAudit.status === 'Approved' ? selectedAudit.access?.canArchive : selectedAudit.access?.canReview)}
                className="flex items-center justify-center gap-3 py-4 bg-indigo-600 text-white text-xs font-bold uppercase tracking-widest rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-900/10 active:scale-95"
              >
                <CheckCircle2 size={16} className="shrink-0" /> {selectedAudit.status === 'Approved' ? 'Archive' : t('audit_portal.approve')}
              </button>
              <button
                type="button"
                onClick={() => submitReview('correction')}
                disabled={reviewing || !selectedAudit.access?.canReview || (!!selectedAudit.templateSnapshot && (!correctionCode || !correctionReason.trim()))}
                className="flex items-center justify-center gap-3 py-4 bg-white border border-amber-200 text-amber-600 text-xs font-bold uppercase tracking-widest rounded-2xl hover:bg-amber-50 transition-all active:scale-95"
              >
                <AlertTriangle size={16} className="shrink-0" /> {t('audit_portal.correct')}
              </button>
              <button
                type="button"
                onClick={() => submitReview('rejected')}
                disabled={reviewing || !selectedAudit.access?.canReview}
                className="flex items-center justify-center gap-3 py-4 bg-white border border-rose-200 text-rose-600 text-xs font-bold uppercase tracking-widest rounded-2xl hover:bg-rose-50 transition-all active:scale-95"
              >
                <XCircle size={16} className="shrink-0" /> {t('audit_portal.reject')}
              </button>
            </footer>
          {previewFile && (
            <PreviewDrawer label={previewFile.name} onClose={() => setPreviewFile(null)} width="max-w-5xl">
            {/* Preview Header */}
            <div className="px-6 py-4 bg-slate-900 text-white border-b border-slate-700 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg">
                  {previewFile.type.startsWith('image/') ? (
                    <ImageIcon size={20} />
                  ) : (
                    <FileText size={20} />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-bold">{previewFile.name}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {previewFile.type} • {fileStorage.getFileSize(previewFile.size)} • {new Date(previewFile.uploadDate).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => fileStorage.downloadFile(previewFile)}
                  className="p-2 text-emerald-400 hover:bg-slate-800 rounded-lg transition-all"
                  title="Download"
                >
                  <Download size={18} />
                </button>
                <button 
                  onClick={() => setPreviewFile(null)}
                  className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-all"
                  title="Close"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Preview Content */}
            <div className="flex-1 overflow-auto bg-slate-950 p-6">
              {previewFile.type === 'text/html' ? (
                <iframe src={previewFile.data} sandbox="" title={previewFile.name} className="h-full min-h-[600px] w-full rounded-lg border border-slate-200" />
              ) : previewFile.type.startsWith('image/') ? (
                <div className="flex items-center justify-center min-h-full">
                  <img 
                    src={previewFile.data} 
                    alt={previewFile.name}
                    className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                  />
                </div>
              ) : previewFile.type === 'application/pdf' ? (
                <div className="w-full h-full min-h-[600px] bg-white rounded-lg shadow-2xl overflow-hidden">
                  <iframe
                    src={previewFile.data}
                    className="w-full h-full min-h-[600px]"
                    title={previewFile.name}
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center min-h-[400px] text-center">
                  <div className="w-20 h-20 bg-slate-800 rounded-2xl flex items-center justify-center mb-4">
                    <FileText size={40} className="text-slate-600" />
                  </div>
                  <h4 className="text-lg font-bold text-white mb-2">Preview Not Available</h4>
                  <p className="text-sm text-slate-400 mb-6">
                    This file type cannot be previewed in the browser.
                  </p>
                  <button
                    onClick={() => fileStorage.downloadFile(previewFile)}
                    className="px-6 py-3 bg-indigo-600 text-white text-sm font-bold uppercase tracking-widest rounded-xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-900/10 flex items-center gap-2"
                  >
                    <Download size={16} />
                    Download File
                  </button>
                </div>
              )}
            </div>

            {/* Preview Footer */}
            <div className="px-6 py-4 bg-slate-900 border-t border-slate-700 flex items-center justify-between shrink-0">
              <div className="text-xs text-slate-400">
                <span className="font-bold text-indigo-400">Category:</span> {previewFile.category || 'Uncategorized'}
                {previewFile.cafId && (
                  <>
                    <span className="mx-2">•</span>
                    <span className="font-bold text-indigo-400">CAF ID:</span> {previewFile.cafId}
                  </>
                )}
              </div>
              <button 
                onClick={() => setPreviewFile(null)}
                className="px-5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs font-bold uppercase tracking-widest text-slate-300 hover:bg-slate-700 hover:text-white transition-all"
              >
                Close
              </button>
            </div>
            </PreviewDrawer>
          )}
        </PreviewDrawer>
      )}
    </div>
  );
}

function AuditReviewDetails({ caf, files, onPreview, reviewing, t }: {
  caf: CustomerApplicationForm;
  files: Map<string, UploadedFile>;
  onPreview: (file: UploadedFile) => void;
  reviewing: boolean;
  t: TFunction;
}) {
  const template = caf.blueprintSnapshot;
  const identity = caf.documents.find(doc => /identity|id card|tazkira|passport|证件/i.test(`${doc.type} ${doc.name} ${doc.requirementCode || ''}`));
  const hasIdentityFile = !!identity && files.has(identity.id);
  const hasApplicationForm = caf.documents.some(doc => /application form|registration form|caf|申请表/i.test(`${doc.type} ${doc.name}`) && files.has(doc.id));
  const standardFields = [
    { label: 'Customer name', value: caf.fullName },
    { label: 'Customer type', value: customerTypeLabel(caf.customerType, t) },
    { label: 'ID type', value: caf.idType || '—' },
    { label: 'ID number', value: caf.idNumber || '—' },
    { label: 'Contact number', value: caf.contactNumber || '—' },
    { label: 'Address', value: caf.address || '—' },
    { label: 'Email', value: caf.email || '—' },
    { label: 'Billing address', value: caf.billingAddress || '—' },
  ];
  const extraFields = template?.fields.filter(field => !['fullName', 'idType', 'idNumber', 'contactNumber', 'address', 'email', 'billingAddress'].includes(field.id))
    .map(field => ({ label: field.label, value: caf.templateValues?.[field.id] || '—' })) ?? [];
  const profileFields = caf.templateSnapshot
    ? [...standardFields, ...caf.templateSnapshot.fields.filter(field => !['fullName', 'idType', 'idNumber', 'contactNumber'].includes(field.key)).map(field => ({ label: field.label, value: caf[field.key] || '—' }))]
    : [...standardFields, ...extraFields];
  return <>
    <section className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-5">
      <div className="flex items-start gap-3"><ClipboardCheck size={20} className="mt-0.5 shrink-0 text-indigo-600" /><div>
        <h4 className="font-semibold text-slate-900">What is being reviewed</h4>
        <p className="mt-1 text-sm leading-6 text-slate-700">{caf.customerType === 'Corporate' ? 'Corporate' : 'Individual'} customer registration for <strong>{translateServiceType(caf.serviceType, t)}</strong> service{caf.planName ? <> on the <strong>{caf.planName}</strong> plan</> : null}. Check the customer details, identity evidence and signed application before deciding.</p>
      </div></div>
    </section>

    <section>
      <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Application and service</h4>
      <dl className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white sm:grid-cols-2">
        {[
          ['CAF number', caf.id], ['Submitted', formatSubmissionDate(caf.submissionDate)],
          ['Business type', template?.businessType || caf.serviceType], ['Service type', translateServiceType(caf.serviceType, t)],
          ['Plan / product', caf.planName || template?.product || '—'], ['Channel', template?.channel || '—'],
          ['Template', template?.name || caf.templateSnapshot?.name || '—'], ['Template version', template?.version || caf.templateSnapshot?.version || '1.0'],
          ['Submitted by', caf.createdByUsername || caf.createdBy || '—'], ['Current status', translateCafStatus(caf.status, t)],
        ].map(([label, value]) => <div key={label} className="min-w-0 border-b border-slate-100 px-4 py-3 sm:odd:border-r"><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</dd></div>)}
      </dl>
    </section>

    <section>
      <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500"><UserCheck size={15} className="text-indigo-600" /> Customer and identity</h4>
      <dl className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white sm:grid-cols-2">
        {profileFields.map(({ label, value }) => <div key={label} className="min-w-0 border-b border-slate-100 px-4 py-3 sm:odd:border-r"><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</dd></div>)}
      </dl>
      {caf.corporateDetails && <dl className="mt-3 grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white sm:grid-cols-2">
        {[
          ['Company registration', caf.corporateDetails.companyRegNo], ['Tax ID', caf.corporateDetails.taxId],
          ['Authorized signatory', caf.corporateDetails.authorizedSignatory], ['Technical contact', caf.corporateDetails.technicalContact],
        ].map(([label, value]) => <div key={label} className="border-b border-slate-100 px-4 py-3 sm:odd:border-r"><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{value || '—'}</dd></div>)}
      </dl>}
      <p className="mt-2 text-xs text-slate-500">Identity details are application data. Open the uploaded ID to compare them with the source document.</p>
    </section>

    <section>
      <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500"><Eye size={15} className="text-indigo-600" /> Supporting documents ({caf.documents.length})</h4>
      <div className="space-y-2">
        {caf.documents.map(doc => {
          const file = files.get(doc.id);
          const image = file?.type.startsWith('image/');
          return <button key={doc.id} type="button" onClick={() => file && onPreview(file)} disabled={!file || reviewing} className="flex w-full items-center gap-4 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-indigo-300 hover:bg-indigo-50/30 disabled:cursor-not-allowed">
            <div className="flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">{image && file ? <img src={file.data} alt="" className="h-full w-full object-cover" /> : <FileText size={24} className="text-slate-400" />}</div>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{doc.type || doc.name}</p><p className="truncate text-xs text-slate-500">{doc.name}</p><p className="mt-1 text-xs text-slate-500">{file ? `${file.type.split('/')[1]?.toUpperCase() || 'FILE'} · ${fileStorage.getFileSize(file.size)}` : 'File unavailable'}</p></div>
            <span className={cn('shrink-0 rounded-full px-2 py-1 text-xs font-semibold', !file ? 'bg-slate-100 text-slate-500' : doc.status === 'Verified' ? 'bg-emerald-50 text-emerald-700' : doc.status === 'Rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700')}>{!file ? 'Missing' : doc.status}</span>
          </button>;
        })}
        {!caf.documents.length && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">No supporting documents are attached.</p>}
      </div>
    </section>

    <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Review checklist</h4>
      <ul className="space-y-2 text-sm text-slate-700">
        <li className="flex items-start gap-2"><span className={caf.fullName && caf.idType && caf.idNumber ? 'text-emerald-600' : 'text-amber-600'}>{caf.fullName && caf.idType && caf.idNumber ? '✓' : '!'}</span> Customer name, ID type and ID number {caf.fullName && caf.idType && caf.idNumber ? 'are recorded.' : 'need completion.'}</li>
        <li className="flex items-start gap-2"><span className={hasIdentityFile ? 'text-emerald-600' : 'text-amber-600'}>{hasIdentityFile ? '✓' : '!'}</span> Identity attachment {hasIdentityFile ? 'is available for visual comparison.' : 'is missing or unavailable.'}</li>
        <li className="flex items-start gap-2"><span className={hasApplicationForm ? 'text-emerald-600' : 'text-amber-600'}>{hasApplicationForm ? '✓' : '!'}</span> Application form {hasApplicationForm ? 'is available for review.' : 'is missing or unavailable.'}</li>
      </ul>
      <p className="mt-3 text-xs text-slate-500">These checks confirm data and file availability only; the reviewer must inspect the documents before approval.</p>
    </section>
  </>;
}
