import { useState } from 'react';
import { supabase } from '@/lib/supabase';

interface ImportRowResult {
  row: number;
  status: 'valid' | 'inserted' | 'duplicate' | 'failed';
  message?: string;
}

interface ImportResult {
  action: 'validate' | 'insert';
  inserted: number;
  valid: number;
  duplicates: number;
  failed: number;
  results: ImportRowResult[];
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function fileFormat(filename: string): string | null {
  const extension = filename.split('.').pop()?.toLowerCase();
  return extension === 'csv' || extension === 'json' || extension === 'sql' ? extension : null;
}

export function QuestionUploadPanel({ onImported }: { onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const runImport = async (action: 'validate' | 'insert') => {
    if (!file) return;
    const format = fileFormat(file.name);
    if (!format) {
      setError('Choose a CSV, JSON, or SQL file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The upload exceeds the 5 MB limit. Split it into smaller files.');
      return;
    }
    if (action === 'insert' && !preview) {
      setError('Validate this exact file before inserting it.');
      return;
    }
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const content = await file.text();
      const { data, error: invokeError } = await supabase.functions.invoke<ImportResult & { error?: string }>('question-upload', {
        body: { action, format, content },
      });
      if (invokeError || data?.error) {
        setError(data?.error ?? invokeError?.message ?? 'The question upload could not be completed.');
        return;
      }
      if (!data || !Array.isArray(data.results)) {
        setError('The upload service returned an invalid report.');
        return;
      }
      setResult(data);
      if (action === 'validate') setPreview(data);
      else {
        setPreview(null);
        onImported();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The question upload could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const selectFile = (selected: File | null) => {
    setFile(selected);
    setPreview(null);
    setResult(null);
    setError('');
  };

  return (
    <section className="space-y-4">
      <header>
        <p className="text-xs font-semibold uppercase text-teal-700">Bulk question import</p>
        <h2 className="mt-1 text-xl font-heading font-bold text-slate-900">Upload question file</h2>
      </header>
      <div className="card p-5 space-y-4">
        <label className="block">
          <span className="text-sm font-semibold text-slate-700">CSV, JSON, or SQL INSERT file</span>
          <input
            type="file"
            accept=".csv,.json,.sql,text/csv,application/json,text/plain"
            className="input-field mt-1"
            onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
          />
        </label>
        {file && <p className="text-xs text-slate-500">{file.name} · {(file.size / 1024).toFixed(1)} KB</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" disabled={!file || busy} onClick={() => void runImport('validate')}>
            {busy && !result ? 'Checking…' : 'Validate file'}
          </button>
          <button type="button" className="btn-primary" disabled={!file || !preview || busy} onClick={() => void runImport('insert')}>
            {busy && result?.action === 'validate' ? 'Inserting…' : 'Insert valid questions'}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {result && (
        <section className="card p-5 space-y-4" aria-live="polite">
          <h3 className="font-heading font-bold text-slate-900">{result.action === 'validate' ? 'Validation report' : 'Import report'}</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              [result.action === 'validate' ? 'Ready' : 'Inserted', result.action === 'validate' ? result.valid : result.inserted],
              ['Duplicates', result.duplicates],
              ['Failed', result.failed],
              ['Rows', result.results.length],
            ].map(([label, count]) => <div key={label} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-bold text-slate-900">{count}</p></div>)}
          </div>
          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-100"><tr><th className="p-2">Row</th><th className="p-2">Status</th><th className="p-2">Details</th></tr></thead>
              <tbody>{result.results.map((item, index) => <tr key={`${item.row}-${index}`} className="border-t">
                <td className="p-2">{item.row}</td>
                <td className="p-2 capitalize">{item.status}</td>
                <td className="p-2 text-slate-600">{item.message ?? 'Validated'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}
