import React, { useEffect, useMemo, useState } from 'react';
import { Check, Image as ImageIcon, Inbox, Loader2, MessageSquareText, Share2, X } from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { CollabSpace } from '../../types/spaces';
import {
  NativeSharePayload,
  showNativeToast,
  triggerHaptic,
} from '../../utils/nativeBridge';
import { uploadSharedAttachments } from '../../utils/sharedAttachments';
import { Modal } from './Modal';
import { Button } from './Button';

interface NativeShareModalProps {
  payload: NativeSharePayload | null;
  spaces: CollabSpace[];
  defaultSpaceId: number | null;
  onClose: () => void;
  onSavedToThoughts: (spaceId: number) => void;
  onSavedToInbox: () => void;
}

function base64ToFile(base64: string, name: string, mimeType: string): File {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], name, { type: mimeType || 'image/jpeg' });
}

export const NativeShareModal: React.FC<NativeShareModalProps> = ({
  payload,
  spaces,
  defaultSpaceId,
  onClose,
  onSavedToThoughts,
  onSavedToInbox,
}) => {
  const { L } = useLanguage();

  const hasImages = Boolean(payload?.images && payload.images.length > 0);
  const [target, setTarget] = useState<'thoughts' | 'inbox'>(() =>
    spaces.length > 0 ? 'thoughts' : 'inbox'
  );
  const [selectedSpaceId, setSelectedSpaceId] = useState<number>(() => {
    if (defaultSpaceId && spaces.some((s) => s.id === defaultSpaceId)) return defaultSpaceId;
    return spaces[0]?.id || 0;
  });
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [removedImgIndices, setRemovedImgIndices] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!payload) return;
    const imgs = payload.images || [];
    setTarget(imgs.length > 0 && spaces.length > 0 ? 'thoughts' : spaces.length > 0 ? 'thoughts' : 'inbox');
    setSelectedSpaceId(
      defaultSpaceId && spaces.some((s) => s.id === defaultSpaceId)
        ? defaultSpaceId
        : spaces[0]?.id || 0
    );
    setTitle(payload.subject || '');
    setContent(payload.text || '');
    setRemovedImgIndices(new Set());
    setError('');
    setSaving(false);
  }, [payload, spaces, defaultSpaceId]);

  const activeImages = useMemo(() => {
    if (!payload?.images) return [];
    return payload.images
      .map((img, idx) => ({ img, idx }))
      .filter(({ idx }) => !removedImgIndices.has(idx));
  }, [payload, removedImgIndices]);

  if (!payload) return null;

  const canSave =
    target === 'inbox'
      ? Boolean((content.trim() || title.trim()).length > 0)
      : Boolean(selectedSpaceId > 0 && (content.trim() || title.trim() || activeImages.length > 0));

  const handleSave = async () => {
    if (!canSave || saving) return;
    setError('');
    try {
      setSaving(true);
      if (target === 'inbox') {
        const combined = [title.trim(), content.trim()].filter(Boolean).join('\n');
        await api.post('/journal/inbox', { content: combined });
        triggerHaptic('success');
        showNativeToast(
          L('3초 인박스에 저장했습니다!', '3秒インボックスに保存しました！', 'Saved to 3s Inbox!')
        );
        onClose();
        onSavedToInbox();
        return;
      }

      let attachmentIds: number[] = [];
      if (activeImages.length > 0) {
        const files = activeImages.map(({ img }) =>
          base64ToFile(img.base64, img.name, img.mimeType)
        );
        const uploaded = await uploadSharedAttachments(files);
        attachmentIds = uploaded.map((a) => a.id);
      }

      await api.post(`/spaces/${selectedSpaceId}/thoughts`, {
        thought_type: 'NOTE',
        title: title.trim(),
        content: content.trim(),
        tags: [],
        is_important: false,
        attachment_ids: attachmentIds,
        checklist_items: [],
      });

      triggerHaptic('success');
      showNativeToast(
        L('공유 메모장에 저장했습니다!', '共有メモに保存しました！', 'Saved to Shared Thoughts!')
      );
      const savedSpace = selectedSpaceId;
      onClose();
      onSavedToThoughts(savedSpace);
    } catch (err: any) {
      setError(
        err?.message ||
          L('저장에 실패했습니다. 다시 시도해 주세요.', '保存に失敗しました。', 'Failed to save.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(payload)}
      onClose={onClose}
      size="md"
      title={
        <div className="flex items-center gap-2 text-forest-900">
          <Share2 className="w-4 h-4 text-forest-700" />
          <span>{L('MindSync로 공유 저장', 'MindSyncへ共有保存', 'Save Shared Content')}</span>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Destination Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-ivory-100 border border-ivory-200">
          <button
            type="button"
            disabled={spaces.length === 0}
            onClick={() => {
              setTarget('thoughts');
              triggerHaptic('light');
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-40 ${
              target === 'thoughts'
                ? 'bg-forest-800 text-white shadow-xs'
                : 'text-charcoal-700 hover:bg-white'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>{L('공유 메모장', '共有メモ', 'Shared Thoughts')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTarget('inbox');
              triggerHaptic('light');
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
              target === 'inbox'
                ? 'bg-forest-800 text-white shadow-xs'
                : 'text-charcoal-700 hover:bg-white'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            <span>{L('3초 인박스', '3秒インボックス', '3s Inbox')}</span>
          </button>
        </div>

        {/* Space Selector (for Shared Thoughts) */}
        {target === 'thoughts' && spaces.length > 0 && (
          <div>
            <label className="block text-xs font-bold text-charcoal-700 mb-1">
              {L('저장할 스페이스', '保存先スペース', 'Target Space')}
            </label>
            <select
              value={selectedSpaceId}
              onChange={(e) => setSelectedSpaceId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-ivory-300 bg-white text-sm font-medium text-charcoal-900 focus:outline-none focus:border-forest-600"
            >
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Title (optional for Shared Thoughts) */}
        {target === 'thoughts' && (
          <div>
            <label className="block text-xs font-bold text-charcoal-700 mb-1">
              {L('제목 (선택)', 'タイトル（任意）', 'Title (optional)')}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={L('제목 입력', 'タイトルを入力', 'Optional title')}
              className="w-full px-3 py-2 rounded-xl border border-ivory-300 bg-white text-sm text-charcoal-900 focus:outline-none focus:border-forest-600"
            />
          </div>
        )}

        {/* Shared Text / URL */}
        <div>
          <label className="block text-xs font-bold text-charcoal-700 mb-1">
            {L('공유된 내용', '共有内容', 'Shared Content')}
          </label>
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={L('메모나 링크를 입력하세요', 'メモやURLを入力', 'Add a note or link')}
            className="w-full px-3 py-2 rounded-xl border border-ivory-300 bg-white text-sm text-charcoal-900 focus:outline-none focus:border-forest-600 resize-y"
          />
        </div>

        {/* Shared Images Preview */}
        {hasImages && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-charcoal-700">
              <span className="inline-flex items-center gap-1">
                <ImageIcon className="w-3.5 h-3.5 text-forest-700" />
                {L(
                  `공유된 사진 (${activeImages.length})`,
                  `共有写真 (${activeImages.length})`,
                  `Shared Photos (${activeImages.length})`
                )}
              </span>
              {target === 'inbox' && activeImages.length > 0 && (
                <span className="text-[11px] font-medium text-amber-700">
                  {L(
                    '사진 첨부는 공유 메모장에 저장됩니다',
                    '写真添付は共有メモのみ対応',
                    'Photos require Shared Thoughts'
                  )}
                </span>
              )}
            </div>
            {activeImages.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {activeImages.map(({ img, idx }) => (
                  <div
                    key={idx}
                    className="relative w-20 h-20 rounded-xl overflow-hidden border border-ivory-300 bg-ivory-100"
                  >
                    <img
                      src={`data:${img.mimeType};base64,${img.base64}`}
                      alt={img.name}
                      width={80}
                      height={80}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRemovedImgIndices((prev) => {
                          const next = new Set(prev);
                          next.add(idx);
                          return next;
                        })
                      }
                      aria-label={L(`${img.name} 제외`, `${img.name}を除外`, `Remove ${img.name}`)}
                      className="absolute top-1 right-1 p-0.5 rounded-full bg-black/65 text-white hover:bg-rose-600"
                      title={L('제외', '除外', 'Remove')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory-200">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            {L('취소', 'キャンセル', 'Cancel')}
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={!canSave || saving}>
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>
              {target === 'inbox'
                ? L('3초 인박스 저장', 'インボックスへ保存', 'Save to Inbox')
                : L('공유 메모장 등록', '共有メモへ投稿', 'Post to Thoughts')}
            </span>
          </Button>
        </div>
      </div>
    </Modal>
  );
};
