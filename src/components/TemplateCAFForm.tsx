import { useMemo, useRef, useState, type FormEvent } from 'react';
import type { CAFTemplate, CustomerApplicationForm, Document, ServiceType } from '../types';
import type { User } from '../lib/auth';
import { useApplications } from '../context/ApplicationContext';
import { DocumentUploader } from './DocumentUploader';
import type { UploadedFile } from '../lib/fileStorage';
import { renderBlueprint } from '../lib/blueprintPreview';
import { useApplicationFormText } from '../lib/applicationFormText';

const baseFields = [
  { id: 'fullName', label: 'Full name', type: 'text', required: true },
  { id: 'idType', label: 'Identity document type', type: 'select', required: true, options: ['National ID', 'Tazkira', 'Passport'] },
  { id: 'idNumber', label: 'Identity document number', type: 'text', required: true },
  { id: 'contactNumber', label: 'Contact number', type: 'text', required: true },
  { id: 'address', label: 'Address', type: 'textarea', required: true },
] as const;

const identityDetailFields = [
  { id: 'gender', label: 'Sex', type: 'text', required: false },
  { id: 'ethnicity', label: 'Ethnicity', type: 'text', required: false },
  { id: 'dateOfBirth', label: 'Date of birth', type: 'date', required: false },
  { id: 'issuingAuthority', label: 'Issuing authority', type: 'text', required: false },
  { id: 'validFrom', label: 'Valid from', type: 'date', required: false },
  { id: 'validUntil', label: 'Valid until', type: 'date', required: false },
] as const;

function serviceFor(template: CAFTemplate): ServiceType {
  const text = `${template.name} ${template.product}`.toLowerCase();
  return text.includes('postpaid') || text.includes('post pay') ? 'Postpaid'
    : text.includes('prepaid') ? 'Prepaid' : 'Data Only';
}

export function TemplateCAFForm({ template, initialData, user, onBack }: {
  template: CAFTemplate;
  initialData?: CustomerApplicationForm | null;
  user: User;
  onBack: () => void;
}) {
  const { submitTemplateApplication } = useApplications();
  const text = useApplicationFormText();
  const [values, setValues] = useState<Record<string, string>>(() => ({
    idType: '',
    ...(initialData?.templateValues ?? {}),
    ...(initialData ? {
      fullName: initialData.fullName, idType: initialData.idType, idNumber: initialData.idNumber,
      contactNumber: initialData.contactNumber, address: initialData.address,
    } : {}),
  }));
  const [files, setFiles] = useState<Record<string, UploadedFile>>({});
  const fileRevision = useRef(0);
  const [recognizing, setRecognizing] = useState(false);
  const [recognition, setRecognition] = useState('');
  const [showIdentityDetails, setShowIdentityDetails] = useState(() => !!initialData?.templateValues?.issuingAuthority);
  const [replaceRecognizedFields, setReplaceRecognizedFields] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<CustomerApplicationForm | null>(null);
  const fields = useMemo(() => {
    const configured = template.fields ?? [];
    return [...baseFields.map(field => configured.find(item => item.id === field.id) ?? field),
      ...configured.filter(field => !baseFields.some(base => base.id === field.id)),
      ...(showIdentityDetails ? identityDetailFields.filter(field => !configured.some(item => item.id === field.id)) : [])];
  }, [template, showIdentityDetails]);
  const requirements = useMemo(() => {
    const configured = template.documentRequirements || [{ code: 'identity', label: 'Identity document', required: true }];
    return configured.some(item => item.code === 'identity-back') ? configured : [...configured, { code: 'identity-back', label: 'Identity document reverse side', required: false }];
  }, [template]);
  const preview = useMemo(() => renderBlueprint(template, values, 'A4 · Portrait', true), [template, values]);

  async function recognize(simulate: boolean) {
    const sources = Object.values(files) as UploadedFile[];
    if (!sources.length || recognizing) return;
    const revision = fileRevision.current;
    setRecognizing(true);
    setRecognition('');
    try {
      const extracted: Record<string, string> = {};
      if (simulate) {
        Object.assign(extracted, {
          fullName: 'Zhang Zhixue', idType: 'National ID', idNumber: '230103198602230916',
          address: 'Room 601, Unit 5, No. 75 Renhe Street, Nangang District, Harbin',
          gender: 'Male', ethnicity: 'Han', dateOfBirth: '1986-02-23',
          issuingAuthority: 'Jiangyin Public Security Bureau', validFrom: '2020-08-19', validUntil: '2030-08-19',
        });
      } else {
        for (const file of sources) {
          const response = await fetch(`/api/document-index/${encodeURIComponent(file.id)}`, { method: 'POST' });
          if (!response.ok) throw new Error(text('Recognition failed. Please retry or enter the information manually.'));
          const result = await response.json();
          if (result.status === 'Failed') throw new Error(result.error || text('Unable to recognize this document.'));
          const aliases: Record<string, string[]> = {
            fullName: ['Full name', 'Legal name', 'Customer name', 'Name', 'Company name'],
            idType: ['ID type', 'Document type', 'Identity document type'],
            idNumber: ['ID number', 'Document number', 'Passport number', 'Identity document number'],
            contactNumber: ['Contact number', 'Phone', 'Mobile', 'Telephone'], address: ['Residential address', 'Address'],
          };
          const lines = String(result.text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          for (const field of fields) {
            const labels = [...(aliases[field.id] ?? []), field.label, field.id].map(label => label.toLowerCase());
            for (const line of lines) {
              const match = line.match(/^(.+?)\s*[:：]\s*(.+)$/);
              if (match && labels.includes(match[1].trim().toLowerCase())) {
                const value = match[2].trim();
                if (field.type !== 'select' || (field.options ?? []).includes(value)) extracted[field.id] ??= value;
              }
            }
          }
        }
      }
      if (fileRevision.current !== revision) return;
      if (simulate) setShowIdentityDetails(true);
      setValues(previous => {
        const next = { ...previous };
        for (const [key, value] of Object.entries(extracted)) if (replaceRecognizedFields || !next[key]?.trim()) next[key] = value;
        return next;
      });
      setRecognition(Object.keys(extracted).length
        ? [text(simulate ? 'Simulated OCR uses the supplied ID front and reverse sample. Enter the contact number and selected plan manually.' : 'Recognition completed.'), text(replaceRecognizedFields ? 'Recognized fields have been updated.' : 'Empty fields have been filled; existing entries were preserved.'), text('Check all values against the original documents before submitting.')].join(' ')
        : text('No matching fields were found. Please check document quality or enter the information manually.'));
    } catch (cause) {
      if (fileRevision.current === revision) setRecognition(cause instanceof Error ? cause.message : text('Recognition failed.'));
    } finally { setRecognizing(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!files.identity && !initialData?.documents.some(doc => doc.requirementCode === 'identity' && doc.fileId)) {
      setError(text('Upload the identity document before submitting the application.'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const day = new Date().toISOString().slice(0, 10);
      const existingFiles = initialData?.documents.filter(doc => doc.fileId) ?? [];
      const uploaded: Document[] = (Object.entries(files) as [string, UploadedFile][]).map(([category, file]) => ({
        id: file.id, requirementCode: category, name: file.name, type: category,
        uploadDate: day, status: 'Unverified', fileId: file.id,
      }));
      const documents: Document[] = [
        ...existingFiles.filter(doc => !uploaded.some(replacement => replacement.requirementCode === doc.requirementCode)),
        ...uploaded,
        { id: initialData?.documents.find(doc => doc.requirementCode === 'application-form')?.id ?? `FORM-${Date.now()}`,
          requirementCode: 'application-form', name: template.name, type: 'Application form',
          uploadDate: day, status: 'Unverified' },
      ];
      const result = await submitTemplateApplication({
        blueprintSnapshot: template,
        templateValues: values,
        customerType: template.customerType,
        fullName: values.fullName.trim(), idType: values.idType, idNumber: values.idNumber.trim(),
        contactNumber: values.contactNumber.trim(), address: values.address.trim(), email: values.email?.trim(),
        billingAddress: values.billingAddress?.trim(),
        serviceType: serviceFor(template), planName: values.planName?.trim() || template.product,
        createdBy: initialData?.createdBy ?? user.id,
        createdByUsername: initialData?.createdByUsername ?? user.username,
        documents,
      }, initialData?.id);
      setSaved(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text('Unable to submit the application.'));
    } finally {
      setBusy(false);
    }
  }

  if (saved) return <div className="mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-white p-8">
    <h2 className="text-xl font-semibold text-emerald-800">{text("Application submitted")}</h2>
    <p className="mt-2 text-slate-700">{saved.id} · {saved.fullName} · {text("Pending review")}</p>
    <button type="button" className="mt-6 rounded-lg bg-indigo-600 px-4 py-2 text-white" onClick={onBack}>{text("View applications")}</button>
  </div>;

  return <form onSubmit={submit} className="mx-auto max-w-6xl space-y-5 pb-12">
    <div className="flex items-center justify-between gap-4">
      <div><h2 className="text-2xl font-semibold">{text(initialData ? 'Correct application' : 'New application')}</h2>
        <p className="text-sm text-slate-500">{template.name} · v{template.version}</p></div>
      <button type="button" onClick={onBack} className="rounded-lg border px-4 py-2 text-sm">{text("Back to applications")}</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <section className="rounded-2xl border bg-white p-5">
      <h3 className="mb-1 font-semibold">{text("1. Upload supporting documents")}</h3>
      <p className="mb-4 text-xs text-slate-500">{text("Upload identity and supporting documents, preview the originals, then recognize applicant information.")}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {requirements.map(requirement => <div key={requirement.code}><DocumentUploader documentName={`${text(requirement.label)}${requirement.required ? ' *' : ''}`} category={requirement.code} uploadedFile={files[requirement.code]} onUpload={file => {fileRevision.current++;setRecognition('');setFiles(previous => ({ ...previous, [requirement.code]: file }));}} onRemove={() => {fileRevision.current++;setRecognition('');setFiles(previous => {const next={...previous};delete next[requirement.code];return next;});}} /></div>)}      </div>
      <div className="mt-4 flex flex-wrap gap-3"><button type="button" disabled={recognizing || !Object.keys(files).length} onClick={() => recognize(false)} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{text(recognizing ? 'Recognizing…' : 'Recognize and fill (OCR)')}</button><button type="button" disabled={recognizing || !Object.keys(files).length} onClick={() => recognize(true)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm disabled:opacity-40">{text("Simulate OCR for this ID sample")}</button></div>
      <label className="mt-3 flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={replaceRecognizedFields} onChange={event => setReplaceRecognizedFields(event.target.checked)} />{text("Replace existing recognized fields (contact and plan remain unchanged)")}</label>
      {recognition && <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{recognition}</p>}
      <p className="mt-3 text-xs text-slate-500">{text("The completed application form is generated from the selected template.")}</p>
    </section>
    <section className="rounded-2xl border bg-white p-5">
      <h3 className="mb-1 font-semibold">{text("2. Review applicant and service details")}</h3>
      <p className="mb-4 text-xs text-slate-500">{text("Check recognized information against the uploaded material and complete service details manually.")}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(field => <label key={field.id} className="block text-sm font-medium text-slate-700">
          {text(field.label)}{field.required && <span className="text-rose-600"> *</span>}
          {field.type === 'select' ? <select value={values[field.id] ?? ''} required={field.required}
            onChange={event => setValues(previous => ({ ...previous, [field.id]: event.target.value }))}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5">
            <option value="">{text("Select")}</option>{(field.options ?? []).map(option => <option key={option} value={option}>{text(option)}</option>)}
          </select> : field.type === 'textarea' ? <textarea value={values[field.id] ?? ''} required={field.required} rows={2}
            onChange={event => setValues(previous => ({ ...previous, [field.id]: event.target.value }))}
            className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5" />
            : <input type={field.type === 'number' || field.type === 'date' ? field.type : 'text'}
              value={values[field.id] ?? ''} required={field.required}
              onChange={event => setValues(previous => ({ ...previous, [field.id]: event.target.value }))}
              className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5" />}
        </label>)}
      </div>
    </section>
    <section className="rounded-2xl border bg-slate-100 p-5">
      <h3 className="mb-4 font-semibold">{text("3. Application form preview")}</h3>
      <div className="max-h-[600px] overflow-auto"><div dangerouslySetInnerHTML={{ __html: preview }} /></div>
    </section>
    <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-6 py-3 font-semibold text-white disabled:opacity-50">
      {text(busy ? 'Submitting…' : initialData ? 'Resubmit for review' : 'Submit for review')}
    </button>
  </form>;
}
