import React, { useState } from 'react';
import { PersonPhoto } from '../../types/tree';
import { uploadFileToServerDetailed } from '../../utils/fileStorage';
import { getResolvedMediaSrc, handleUploadImageError } from '../../utils/mediaSync';
import { DocumentLightboxModal, LightboxDocumentItem } from '../DocumentLightboxModal';
import {
  Image as ImageIcon,
  Upload,
  Trash2,
  ZoomIn,
  UserCheck,
  Pencil,
  Check,
  Plus,
} from 'lucide-react';

interface PhotosTabProps {
  photos: PersonPhoto[];
  currentAvatarUrl?: string;
  onChangePhotos: (photos: PersonPhoto[]) => void;
  onSetAsAvatar?: (url: string) => void;
  onError: (message: string) => void;
  onUploadingChange?: (isUploading: boolean) => void;
}

export const PhotosTab: React.FC<PhotosTabProps> = ({
  photos,
  currentAvatarUrl,
  onChangePhotos,
  onSetAsAvatar,
  onError,
  onUploadingChange,
}) => {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);

  const handleFilesUpload = async (files: File[]) => {
    if (files.length === 0) return;
    setIsUploading(true);
    setUploadPercent(0);
    onUploadingChange?.(true);
    try {
      const added: PersonPhoto[] = [];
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
          kind: 'album',
          onProgress: (pct) => setUploadPercent(Math.round(((i + pct / 100) / files.length) * 100)),
        });
        added.push({
          id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          url: res.url,
          caption: '',
        });
      }
      if (added.length > 0) {
        onChangePhotos([...photos, ...added]);
      }
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setIsUploading(false);
      setUploadPercent(0);
      onUploadingChange?.(false);
    }
  };

  const updatePhoto = (id: string, patch: Partial<PersonPhoto>) => {
    onChangePhotos(photos.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const editingPhoto = editingPhotoId ? photos.find((p) => p.id === editingPhotoId) || null : null;

  return (
    <div className="space-y-4 animate-in fade-in-50 duration-150">
      {/* Header + Compact Dropzone Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200 dark:border-zinc-800">
        <p className="text-xs text-stone-600 dark:text-zinc-400">
          Сімейні фотографії з життя ({photos.length})
        </p>

        {photos.length > 0 && (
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
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              isDragging
                ? 'bg-sky-600 text-white'
                : 'bg-sky-600 hover:bg-sky-700 text-white'
            }`}
          >
            <Plus size={13} />
            <span>{isUploading ? `Завантаження ${uploadPercent}%…` : 'Додати фото'}</span>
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
        )}
      </div>

      {/* Empty State Dropzone OR Visual Photo Gallery Grid */}
      {photos.length === 0 ? (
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
          className={`w-full flex flex-col items-center justify-center py-8 px-4 border-2 border-dashed rounded-xl cursor-pointer transition-colors group ${
            isDragging
              ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/30'
              : 'border-stone-300 dark:border-zinc-700 bg-stone-50/40 dark:bg-zinc-900/40 hover:border-sky-500'
          }`}
        >
          <Upload
            size={22}
            className="text-sky-600 dark:text-sky-400 mb-2 group-hover:scale-105 transition-transform"
          />
          <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
            {isUploading ? `Завантаження фото... ${uploadPercent}%` : 'Додати фотографії з життя або перетягніть сюди'}
          </span>
          <span className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1">
            Можна обрати декілька фото (JPG, PNG, WebP)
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
        <>
          {/* Selected Photo Inline Metadata Editor */}
          {editingPhoto && (
            <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/50 dark:bg-sky-950/20 space-y-2.5 animate-in fade-in duration-150">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
                  Редагування підпису фото
                </span>
                <button
                  type="button"
                  onClick={() => setEditingPhotoId(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white dark:bg-zinc-800 border border-stone-200 dark:border-zinc-700 text-[11px] font-semibold text-stone-700 dark:text-zinc-200 cursor-pointer"
                >
                  <Check size={12} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Готово</span>
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={editingPhoto.caption ?? editingPhoto.title ?? ''}
                  onChange={(e) =>
                    updatePhoto(editingPhoto.id, { caption: e.target.value, title: e.target.value })
                  }
                  placeholder="Підпис (напр. На весіллі, біля хати)"
                  className="flex-1 min-w-0 text-xs px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
                <input
                  type="text"
                  value={editingPhoto.date || ''}
                  onChange={(e) => updatePhoto(editingPhoto.id, { date: e.target.value })}
                  placeholder="Рік / дата"
                  className="text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-800 dark:text-zinc-200 sm:w-32 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>
              <input
                type="text"
                value={editingPhoto.notes || ''}
                onChange={(e) => updatePhoto(editingPhoto.id, { notes: e.target.value })}
                placeholder="Додаткова примітка (хто поруч, місце зйомки...)"
                className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-800 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-sky-600"
              />
            </div>
          )}

          {/* Clean Visual Photo Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {photos.map((photo, idx) => {
              const isCurrentAvatar = Boolean(currentAvatarUrl && currentAvatarUrl === photo.url);
              const isEditingThis = editingPhotoId === photo.id;
              const captionText = photo.caption || photo.title || '';

              return (
                <div
                  key={photo.id}
                  className={`group rounded-xl border overflow-hidden bg-white dark:bg-zinc-900 transition-colors ${
                    isEditingThis
                      ? 'border-sky-500 ring-2 ring-sky-500/25'
                      : 'border-stone-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="relative aspect-square bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setPreviewIndex(idx)}
                      className="w-full h-full block cursor-zoom-in"
                      title="Відкрити у збільшеному вигляді"
                    >
                      <img
                        src={getResolvedMediaSrc(photo.url)}
                        alt={captionText || 'Фото з життя'}
                        onError={(e) => handleUploadImageError(e, photo.url)}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </button>

                    {/* Top-right Quick Actions */}
                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => setPreviewIndex(idx)}
                        className="p-1.5 rounded-lg bg-black/65 hover:bg-black/85 text-white backdrop-blur-xs cursor-pointer"
                        title="Збільшити"
                      >
                        <ZoomIn size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPhotoId(isEditingThis ? null : photo.id)}
                        className={`p-1.5 rounded-lg backdrop-blur-xs cursor-pointer ${
                          isEditingThis
                            ? 'bg-sky-600 text-white'
                            : 'bg-black/65 hover:bg-black/85 text-white'
                        }`}
                        title="Редагувати підпис і дату"
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingThis) setEditingPhotoId(null);
                          onChangePhotos(photos.filter((p) => p.id !== photo.id));
                        }}
                        className="p-1.5 rounded-lg bg-black/65 hover:bg-rose-600 text-white backdrop-blur-xs cursor-pointer"
                        title="Видалити фото"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>

                    {/* Avatar Status Badge */}
                    {isCurrentAvatar && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-emerald-600/95 text-white text-[9.5px] font-semibold inline-flex items-center gap-1 shadow-xs">
                        <UserCheck size={10} />
                        <span>Аватар</span>
                      </span>
                    )}

                    {/* Bottom Scrim Metadata */}
                    {(captionText || photo.date) && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-5 pb-2 pointer-events-none">
                        {photo.date && (
                          <div className="text-[10px] font-mono text-sky-200 leading-none">
                            {photo.date}
                          </div>
                        )}
                        {captionText && (
                          <div className="text-[11px] font-medium text-white truncate mt-0.5">
                            {captionText}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Subtle Footer Strip */}
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] bg-stone-50/70 dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => setEditingPhotoId(isEditingThis ? null : photo.id)}
                      className="text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200 truncate text-left cursor-pointer"
                    >
                      {captionText || (photo.notes ? photo.notes : 'Додати підпис…')}
                    </button>

                    {onSetAsAvatar && !isCurrentAvatar && (
                      <button
                        type="button"
                        onClick={() => onSetAsAvatar(photo.url)}
                        className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-400 hover:underline shrink-0 cursor-pointer"
                        title="Встановити як головний аватар картки"
                      >
                        На аватар
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Lightbox Photo Preview */}
      {previewIndex !== null && (
        <DocumentLightboxModal
          isOpen={previewIndex !== null}
          items={photos.map(
            (photo): LightboxDocumentItem => ({
              id: photo.id,
              url: photo.url,
              title: photo.caption || photo.title || 'Фотографія з життя',
              date: photo.date,
              typeLabel: 'Фото з життя',
            })
          )}
          initialIndex={previewIndex}
          onClose={() => setPreviewIndex(null)}
        />
      )}
    </div>
  );
};
