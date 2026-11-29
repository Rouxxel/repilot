import { useState, type FormEvent } from 'react';
import {
  Camera,
  Check,
  ClipboardCopy,
  ListChecks,
  Loader2,
  Mail,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { FollowupDraftResponse } from '../../types/visit.types';

export type FollowupDrawerProps = {
  isOpen: boolean;
  onClose: () => void;
  draft: FollowupDraftResponse | null;
  itemTitles?: Record<string, string>;
  isGenerating: boolean;
  isIngesting: boolean;
  onGenerateDraft: () => Promise<void> | void;
  onIngestMessage: (
    sender: string,
    messageText: string,
  ) => Promise<void> | void;
};

export default function FollowupDrawer({
  isOpen,
  onClose,
  draft,
  itemTitles,
  isGenerating,
  isIngesting,
  onGenerateDraft,
  onIngestMessage,
}: FollowupDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [sender, setSender] = useState('Homeowner');
  const [messageText, setMessageText] = useState('');
  const [ingestNotice, setIngestNotice] = useState<string | null>(null);

  if (!isOpen) {
    return null;
  }

  const handleCopyDraft = async () => {
    if (!draft) {
      return;
    }
    const formatted = `Subject: ${draft.subject}\n\n${draft.messageBody}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(formatted);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const canIngest = !isIngesting && messageText.trim().length > 0;

  const handleIngestSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canIngest) {
      return;
    }
    setIngestNotice(null);
    await onIngestMessage(sender.trim() || 'Homeowner', messageText.trim());
    setMessageText('');
    setIngestNotice('Homeowner reply ingested and checklist updated.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-slate-950/50 backdrop-blur-[1px] sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-labelledby="followup-drawer-title"
    >
      {/* Backdrop click target */}
      <button
        type="button"
        aria-label="Close follow-up drawer backdrop"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default"
      />

      {/* Drawer Panel */}
      <div className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border-l border-[#C8E2DC] bg-white shadow-2xl sm:max-h-dvh sm:max-w-lg sm:rounded-none sm:rounded-l-2xl">
        {/* Header (Warm Amber / Eco-Teal Accent) */}
        <div className="flex items-center justify-between gap-3 border-b-2 border-[#D97706] bg-gradient-to-r from-[#0F766E] to-[#0D9488] px-5 py-4 text-white rounded-t-2xl sm:rounded-none sm:rounded-tl-2xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D97706]/90 ring-1 ring-white/25">
              <Mail className="h-4 w-4 text-white" />
            </span>
            <div className="min-w-0">
              <h2
                id="followup-drawer-title"
                className="truncate text-sm font-semibold"
              >
                Homeowner Follow-Up &amp; Reply Ingest
              </h2>
              <p className="truncate text-[11px] text-[#CCFBF1]">
                Close missing checklist items &amp; photo slots asynchronously
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close follow-up drawer"
            className="rounded-lg p-1.5 text-[#CCFBF1] hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Draft Generator Section */}
          <section aria-labelledby="followup-draft-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="followup-draft-heading"
                className="text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Homeowner Request Draft
              </h3>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void onGenerateDraft()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                    Generating…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-white" />
                    {draft ? 'Regenerate Draft' : 'Generate Draft'}
                  </>
                )}
              </button>
            </div>

            {!draft ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center">
                <p className="text-xs text-slate-600">
                  Generate a plain-language email or SMS asking the homeowner
                  for any missing photos or unresolved technical answers.
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                {/* Missing Items & Photo Slots Badges */}
                {(draft.missingItemIds.length > 0 ||
                  draft.missingPhotoSlots.length > 0) && (
                  <div className="space-y-2">
                    {draft.missingItemIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                          <ListChecks className="h-3.5 w-3.5 text-amber-600" />
                          Missing items:
                        </span>
                        {draft.missingItemIds.map((itemId) => (
                          <span
                            key={itemId}
                            title={itemId}
                            className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                          >
                            {itemTitles?.[itemId]?.trim() || itemId}
                          </span>
                        ))}
                      </div>
                    )}

                    {draft.missingPhotoSlots.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                          <Camera className="h-3.5 w-3.5 text-reonic-cobalt" />
                          Missing photos:
                        </span>
                        {draft.missingPhotoSlots.map((slot) => (
                          <span
                            key={slot}
                            className="rounded-full bg-reonic-navy/10 px-2 py-0.5 text-[11px] font-medium text-reonic-navy"
                          >
                            {slot}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Subject & Body */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Subject
                    </span>
                    <p className="mt-0.5 text-xs font-semibold text-slate-900">
                      {draft.subject}
                    </p>
                  </div>
                  <div className="border-t border-slate-100 pt-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Message Body
                    </span>
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                      {draft.messageBody}
                    </p>
                  </div>
                </div>

                {/* 1-Click Copy Button */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleCopyDraft()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3.5 w-3.5 text-reonic-cobalt" />
                        Copy Request
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Ingest Homeowner Reply Section */}
          <form
            onSubmit={(e) => void handleIngestSubmit(e)}
            aria-labelledby="ingest-reply-heading"
            className="space-y-3 border-t border-slate-200 pt-5"
          >
            <div>
              <h3
                id="ingest-reply-heading"
                className="text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Ingest Homeowner Email / Reply
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Paste a reply from the homeowner to automatically extract new
                facts and fill open checklist gaps.
              </p>
            </div>

            <div>
              <label
                htmlFor="followup-sender-input"
                className="block text-xs font-medium text-slate-700"
              >
                Sender
              </label>
              <input
                id="followup-sender-input"
                type="text"
                value={sender}
                onChange={(e) => setSender(e.target.value)}
                disabled={isIngesting}
                placeholder="Homeowner"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/20 disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="followup-message-textarea"
                className="block text-xs font-medium text-slate-700"
              >
                Homeowner Email or Text Reply
              </label>
              <textarea
                id="followup-message-textarea"
                rows={4}
                value={messageText}
                onChange={(e) => {
                  setMessageText(e.target.value);
                  if (ingestNotice) {
                    setIngestNotice(null);
                  }
                }}
                disabled={isIngesting}
                placeholder="e.g. Our boiler doorway is 74 cm wide and 200 cm high, and the HAK fuse is 63A."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/20 disabled:bg-slate-100"
              />
            </div>

            {ingestNotice && (
              <p
                role="status"
                className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
              >
                {ingestNotice}
              </p>
            )}

            <button
              type="submit"
              disabled={!canIngest}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-reonic-navy px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-reonic-cobalt disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isIngesting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-reonic-pv" />
                  Ingesting Reply…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 text-reonic-pv" />
                  Ingest Reply &amp; Fill Gaps
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
