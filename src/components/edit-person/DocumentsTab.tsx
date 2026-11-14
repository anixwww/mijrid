import React, { useState } from 'react';
import { MetricDocument } from '../../types/tree';
import { uploadFileToServerDetailed } from '../../utils/fileStorage';
import { getResolvedMediaSrc, handleUploadImageError } from '../../utils/mediaSync';
import {
  isExternalMetricLink,
  normalizeExternalMetricUrl,
  getDefaultMetricLinkTitle,
  getMetricLinkDomainLabel,
} from '../../utils/metricLinks';
import { DocumentLightboxModal, LightboxDocumentItem } from '../DocumentLightboxModal';
import {
  FileText,
  Upload,
  Trash2,
  ZoomIn,
  Link2,
  ExternalLink,
  Plus,
  Pencil,
  Check,
  X,
} from 'lucide-react';

interface DocumentsTabProps {
  metricDocuments: MetricDocument[];
  onChangeDocuments: (docs: MetricDocument[]) => void;
  onError: (message: string) => void;
  onUploadingChange?: (isUploading: boolean) => void;
}

function getDocTypeLabel(type: MetricDocument['type']): string {
  switch (type) {
    case 'birth':
      return 'Народження';
    case 'marriage':
      return 'Шлюб';
    case 'children':
      return 'Діти';
    case 'death':
      return 'Смерть';
    default:
      return 'Інше';
  }
}

export const DocumentsTab: React.FC<DocumentsTabProps> = ({
  metricDocuments,
  onChangeDocuments,
  onError,
  onUploadingChange,
}) => {
  const [isAddOpen, setIsAddOpen] = useState(() => metricDocuments.length === 0);
  const [addMode, setAddMode] = useState<'file' | 'link'>('file');
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkTypeInput, setLinkTypeInput] = useState<MetricDocument['type']>('birth');

  const handleAddExternalLink = () => {
    const normalized = normalizeExternalMetricUrl(linkUrlInput);
    if (!normalized) {
      onError('Введіть коректне посилання, наприклад https://www.familysearch.org/...');
      return;
    }
    const newDoc: MetricDocument = {
      id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: linkTypeInput,
      kind: 'link',
      url: normalized,
      title: getDefaultMetricLinkTitle(normalized, linkTypeInput),
    };
    onChangeDocuments([...metricDocuments, newDoc]);
    setLinkUrlInput('');
    setIsAddOpen(false);
  };

  const handleFilesUpload = async (files: File[]) => {
    if (files.length === 0) return;
    setIsUploading(true);
    setUploadPercent(0);
    onUploadingChange?.(true);
    try {
      const added: MetricDocument[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!file.type.startsWith('image/') && !/\.(jpe?g|png|gif|webp|avif|bmp|tiff?|svg|ico|heic|heif)$/i.test(file.name)) {
          onError(`Файл ${file.name} не є підтримуваним зображенням.`);
          continue;
        }
        if (file.size > 50 * 1024 * 1024) {
          onError(`Файл ${file.name} занадто великий (>50MB). Будь ласка, оберіть файл до 50 MB.`);
          continue;
        }
        const res = await uploadFileToServerDetailed(file, {
          kind: 'metric',
          isDocument: true,
          onProgress: (pct) => setUploadPercent(Math.round(((i + pct / 100) / files.length) * 100)),
        });
        added.push({
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'other',
          kind: 'image',
          url: res.url,
          title: file.name.replace(/\.[^/.]+$/, ''),
        });
      }
      if (added.length > 0) {
        onChangeDocuments([...metricDocuments, ...added]);
        setIsAddOpen(false);
      }
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setIsUploading(false);
      setUploadPercent(0);
      onUploadingChange?.(false);
    }
  };

  const imageDocuments = metricDocuments.filter((d) => !isExternalMetricLink(d));

  return (
    <div className="space-y-4 animate-in fade-in-50 duration-150">
      {/* Header Row with Unified "+ Додати" Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200 dark:border-zinc-800">
        <p className="text-xs text-stone-600 dark:text-zinc-400">
          Скан-копії метрик та посилання на FamilySearch або архіви.
        </p>
        <button
          type="button"
          onClick={() => setIsAddOpen((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
            isAddOpen
              ? 'bg-stone-200 dark:bg-zinc-800 text-stone-800 dark:text-zinc-200'
              : 'bg-emerald-700 hover:bg-emerald-800 text-white'
          }`}
        >
          {isAddOpen ? <X size={13} /> : <Plus size={13} />}
          <span>{isAddOpen ? 'Згорнути' : 'Додати документ'}</span>
        </button>
      </div>

      {/* Unified Add Document / Link Disclosure Panel */}
      {isAddOpen && (
        <div className="p-3.5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-900/60 space-y-3 animate-in fade-in duration-150">
          <div className="inline-flex p-0.5 rounded-lg bg-stone-200/75 dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700">
            <button
              type="button"
              onClick={() => setAddMode('file')}
              className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                addMode === 'file'
                  ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
              }`}
            >
              <Upload size={12.5} />
              <span>Скан / фото</span>
            </button>
            <button
              type="button"
              onClick={() => setAddMode('link')}
              className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                addMode === 'link'
                  ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200'
              }`}
            >
              <Link2 size={12.5} />
              <span>Посилання (архів)</span>
            </button>
          </div>

          {addMode === 'file' ? (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFilesUpload(Array.from(e.dataTransfer.files || []));
              }}
              className={`w-full flex flex-col items-center justify-center py-4 px-4 border-2 border-dashed rounded-xl cursor-pointer transition-colors group ${
                isDragging
                  ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : 'border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900/80 hover:border-emerald-500'
              }`}
            >
              <Upload
                size={20}
                className="text-emerald-700 dark:text-emerald-400 mb-1 group-hover:scale-105 transition-transform"
              />
              <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                {isUploading ? `Завантаження файлів... ${uploadPercent}%` : 'Оберіть або перетягніть скан документа'}
              </span>
              <span className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                JPG, PNG, WebP · можна декілька файлів одразу
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={isUploading}
                onChange={(e) => {
                  handleFilesUpload(Array.from(e.target.files || []));
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={linkTypeInput}
                onChange={(e) => setLinkTypeInput(e.target.value as MetricDocument['type'])}
                className="text-xs font-semibold px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-900 text-stone-800 dark:text-zinc-100 border border-stone-300 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/35 cursor-pointer shrink-0"
              >
                <option value="birth">Народження</option>
                <option value="marriage">Шлюб</option>
                <option value="children">Діти</option>
                <option value="death">Смерть</option>
                <option value="other">Інше</option>
              </select>
              <input
                type="url"
                value={linkUrlInput}
                onChange={(e) => setLinkUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExternalLink();
                  }
                }}
                placeholder="https://www.familysearch.org/ark:/61903/..."
                className="flex-1 min-w-0 text-xs px-3 py-2 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/35"
              />
              <button
                type="button"
                onClick={handleAddExternalLink}
                disabled={!linkUrlInput.trim()}
                className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                Додати
              </button>
            </div>
          )}
        </div>
      )}

      {/* Compact View-First Document List */}
      {metricDocuments.length === 0 ? (
        <div className="text-center py-8 border border-stone-200 dark:border-zinc-800 rounded-xl bg-stone-50/40 dark:bg-zinc-900/40">
          <FileText size={28} className="mx-auto text-stone-300 dark:text-zinc-600 mb-2" />
          <p className="text-xs text-stone-500 dark:text-zinc-400 font-medium">
            Документів і посилань ще не додано
          </p>
        </div>
      ) : (
        <div className="divide-y divide-stone-200/80 dark:divide-zinc-800 border border-stone-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-900/80 overflow-hidden">
          {metricDocuments.map((doc) => {
            const isLink = isExternalMetricLink(doc);
            const isEditing = editingDocId === doc.id;
            const imageIdx = isLink ? -1 : imageDocuments.findIndex((img) => img.id === doc.id);

            return (
              <div key={doc.id} className="p-3 space-y-2.5">
                <div className="flex items-center gap-3">
                  {isLink ? (
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-12 h-12 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/50 rounded-lg border border-sky-200 dark:border-sky-800 shrink-0 flex flex-col items-center justify-center gap-0.5 text-sky-700 dark:text-sky-300 transition-colors px-1 text-center"
                      title={`Відкрити посилання: ${doc.url}`}
                    >
                      <ExternalLink size={15} />
                      <span className="text-[8px] font-bold uppercase truncate max-w-full">
                        {getMetricLinkDomainLabel(doc.url)}
                      </span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPreviewIndex(imageIdx >= 0 ? imageIdx : 0)}
                      className="relative w-12 h-12 bg-stone-100 dark:bg-zinc-800 rounded-lg overflow-hidden border border-stone-200 dark:border-zinc-700 shrink-0 group cursor-pointer"
                      title="Відкрити у збільшеному вигляді"
                    >
                      <img
                        src={getResolvedMediaSrc(doc.url)}
                        alt={doc.title}
                        onError={(e) => handleUploadImageError(e, doc.url)}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                        <ZoomIn size={14} />
                      </span>
                    </button>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-zinc-400">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-400">
                        {getDocTypeLabel(doc.type)}
                      </span>
                      {doc.date && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{doc.date}</span>
                        </>
                      )}
                      {isLink && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{getMetricLinkDomainLabel(doc.url)}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate mt-0.5">
                      {doc.title || 'Без назви'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingDocId(isEditing ? null : doc.id)}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        isEditing
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800'
                      }`}
                      title={isEditing ? 'Завершити редагування' : 'Редагувати деталі'}
                    >
                      {isEditing ? <Check size={14} /> : <Pencil size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeDocuments(metricDocuments.filter((d) => d.id !== doc.id))
                      }
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                      title="Видалити документ"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-2.5 border-t border-stone-100 dark:border-zinc-800 space-y-2 animate-in fade-in duration-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={doc.type}
                        onChange={(e) => {
                          const nextType = e.target.value as MetricDocument['type'];
                          onChangeDocuments(
                            metricDocuments.map((d) => (d.id === doc.id ? { ...d, type: nextType } : d))
                          );
                        }}
                        className="text-xs font-semibold px-2.5 py-1.5 rounded-md bg-stone-50 dark:bg-zinc-800 text-stone-800 dark:text-zinc-200 border border-stone-200 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                      >
                        <option value="birth">Народження</option>
                        <option value="marriage">Шлюб</option>
                        <option value="children">Діти</option>
                        <option value="death">Смерть</option>
                        <option value="other">Інше</option>
                      </select>

                      <input
                        type="text"
                        value={doc.date || ''}
                        onChange={(e) =>
                          onChangeDocuments(
                            metricDocuments.map((d) =>
                              d.id === doc.id ? { ...d, date: e.target.value } : d
                            )
                          )
                        }
                        placeholder="Рік або дата"
                        className="text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-800 text-stone-700 dark:text-zinc-200 w-32 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                      />
                    </div>

                    <input
                      type="text"
                      value={doc.title}
                      onChange={(e) =>
                        onChangeDocuments(
                          metricDocuments.map((d) =>
                            d.id === doc.id ? { ...d, title: e.target.value } : d
                          )
                        )
                      }
                      placeholder="Назва документа (напр. FamilySearch / Запис у метриці)"
                      className="block w-full text-xs font-medium px-2.5 py-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                    />

                    {isLink && (
                      <input
                        type="url"
                        value={doc.url}
                        onChange={(e) =>
                          onChangeDocuments(
                            metricDocuments.map((d) =>
                              d.id === doc.id ? { ...d, url: e.target.value } : d
                            )
                          )
                        }
                        placeholder="https://www.familysearch.org/..."
                        className="block w-full text-[11px] font-mono px-2.5 py-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-800 text-sky-800 dark:text-sky-300 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Document Preview */}
      {previewIndex !== null && imageDocuments.length > 0 && (
        <DocumentLightboxModal
          isOpen={previewIndex !== null}
          items={imageDocuments.map(
            (doc): LightboxDocumentItem => ({
              id: doc.id,
              url: doc.url,
              title: doc.title || 'Документ',
              date: doc.date,
              typeLabel: getDocTypeLabel(doc.type),
            })
          )}
          initialIndex={previewIndex}
          onClose={() => setPreviewIndex(null)}
        />
      )}
    </div>
  );
};
