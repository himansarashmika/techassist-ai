import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Laptop,
  MessageSquarePlus,
  Paperclip,
  Send,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { buildNewTicketNotification } from '../lib/priorityUtils';
import { prepareFileAttachment, PreparedAttachment } from '../lib/imageUtils';
import { useLanguage } from '../context/LanguageContext';
import type { KnowledgeCategory } from '../data/seedKnowledgeBase';
import type {
  ConversationMessageRecord,
  ConversationRecord,
  DeviceRecord,
  KnowledgeArticleRecord,
  RetrievedSource,
  TechnicianStatus,
} from '../types';

interface CustomerSupportChatProps {
  userId: string;
  userName: string;
  devices: DeviceRecord[];
  conversations: ConversationRecord[];
  approvedArticles: KnowledgeArticleRecord[];
  technicians: TechnicianStatus[];
  preselectedDeviceId?: string | null;
  onEscalatedToTicket: (ticketId: string) => void;
}

interface TurnMetadata {
  confidence?: 'high' | 'medium' | 'low';
  shouldEscalate?: boolean;
  escalationReason?: string;
  suggestedCategory?: KnowledgeCategory;
  retrievedSources?: RetrievedSource[];
}

export function CustomerSupportChat({
  userId,
  userName,
  devices,
  conversations,
  approvedArticles,
  technicians,
  preselectedDeviceId,
  onEscalatedToTicket,
}: CustomerSupportChatProps) {
  const { lang, t } = useLanguage();
  const [activeConvId, setActiveConvId] = useState<string | null>(
    conversations[0]?.id || null
  );
  const [isNewChatDraft, setIsNewChatDraft] = useState<boolean>(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    preselectedDeviceId || devices[0]?.id || ''
  );
  const [messages, setMessages] = useState<ConversationMessageRecord[]>([]);
  const [turnMetaMap, setTurnMetaMap] = useState<Record<string, TurnMetadata>>({});

  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<PreparedAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (preselectedDeviceId) {
      setSelectedDeviceId(preselectedDeviceId);
    } else if (!selectedDeviceId && devices.length > 0) {
      setSelectedDeviceId(devices[0].id);
    }
  }, [preselectedDeviceId, devices, selectedDeviceId]);

  useEffect(() => {
    if (!activeConvId && !isNewChatDraft && conversations.length > 0) {
      setActiveConvId(conversations[0].id);
    }
  }, [activeConvId, isNewChatDraft, conversations]);

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) || null;

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    const path = `conversations/${activeConvId}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(80));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as ConversationMessageRecord));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, path);
        } catch (wrapped) {
          setChatError(wrapped instanceof Error ? wrapped.message : 'Unable to load messages.');
        }
      }
    );
    return unsub;
  }, [activeConvId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleNewConversation = () => {
    setIsNewChatDraft(true);
    setActiveConvId(null);
    setMessages([]);
    setInput('');
    setAttachment(null);
    setChatError(null);
    chatInputRef.current?.focus();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setChatError(null);
    try {
      const prepared = await prepareFileAttachment(file);
      setAttachment(prepared);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not attach file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !attachment) || sending) return;

    setSending(true);
    setChatError(null);
    const questionText =
      input.trim() || `Please inspect the attached file (${attachment?.name}).`;
    const activeDevice = devices.find((d) => d.id === selectedDeviceId);
    const safeUserName = (userName || 'Customer').trim().slice(0, 120) || 'Customer';

    try {
      let convId = activeConvId;
      if (!convId) {
        convId = makeSafeId('conv');
        await setDoc(doc(db, 'conversations', convId), {
          id: convId,
          customerId: userId,
          customerName: safeUserName,
          deviceId: activeDevice?.id || '',
          deviceLabel: (activeDevice
            ? `${activeDevice.name} · ${activeDevice.osVersion}`
            : 'General Device'
          ).slice(0, 160),
          title: (questionText.slice(0, 80) || 'Support Request'),
          status: 'active',
          unresolvedFlag: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setIsNewChatDraft(false);
        setActiveConvId(convId);
      }

      const customerMsgId = makeSafeId('msg');
      await setDoc(doc(db, 'conversations', convId, 'messages', customerMsgId), {
        id: customerMsgId,
        conversationId: convId,
        senderRole: 'customer',
        senderId: userId,
        senderName: safeUserName,
        text: questionText.slice(0, 12000),
        ...(attachment ? { attachmentName: attachment.name.slice(0, 160) } : {}),
        ...(attachment?.dataUrl ? { attachmentDataUrl: attachment.dataUrl } : {}),
        feedback: 'none',
        createdAt: serverTimestamp(),
      });

      const currentAttachment = attachment;
      setInput('');
      setAttachment(null);

      const response = await fetch('/api/rag/troubleshoot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: questionText,
          deviceContext: activeDevice
            ? {
                name: activeDevice.name,
                category: activeDevice.category,
                osVersion: activeDevice.osVersion,
                modelNumber: activeDevice.modelNumber,
              }
            : undefined,
          history: messages.slice(-6).map((m) => ({
            role: m.senderRole,
            text: m.text,
          })),
          attachment: currentAttachment
            ? {
                name: currentAttachment.name,
                mimeType: currentAttachment.mimeType,
                base64Data: currentAttachment.base64Data,
              }
            : undefined,
          approvedArticles: approvedArticles.map((a) => ({
            id: a.id,
            title: a.title,
            category: a.category,
            summary: a.summary,
            content: a.content,
            sourceType: a.sourceType,
            status: a.status,
            approvedBy: a.approvedBy,
          })),
          preferredLanguage: lang,
        }),
      });

      const rawBody = await response.text();
      let data: Record<string, any> = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        throw new Error(`Unexpected server response (${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(data.error || 'Troubleshooting request failed.');
      }

      const aiMsgId = makeSafeId('msg');
      const sourceIds = Array.isArray(data.retrievedSources)
        ? data.retrievedSources
            .slice(0, 6)
            .map((s: RetrievedSource) => s.articleId)
        : [];

      await setDoc(doc(db, 'conversations', convId, 'messages', aiMsgId), {
        id: aiMsgId,
        conversationId: convId,
        senderRole: 'ai',
        senderId: 'techassist_ai',
        senderName: 'TechAssist AI',
        text: String(data.answer || 'No response generated.').slice(0, 12000),
        retrievedSourceIds: sourceIds,
        feedback: 'none',
        createdAt: serverTimestamp(),
      });

      if (data.shouldEscalate) {
        await updateDoc(doc(db, 'conversations', convId), {
          unresolvedFlag: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'conversations', convId), {
          updatedAt: serverTimestamp(),
        });
      }

      setTurnMetaMap((prev) => ({
        ...prev,
        [aiMsgId]: {
          confidence: data.confidence,
          shouldEscalate: data.shouldEscalate,
          escalationReason: data.escalationReason,
          suggestedCategory: data.suggestedCategory,
          retrievedSources: data.retrievedSources || [],
        },
      }));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach AI troubleshooting engine.');
    } finally {
      setSending(false);
    }
  };

  const handleFeedback = async (
    messageId: string,
    feedback: 'helpful' | 'unhelpful'
  ) => {
    if (!activeConvId) return;
    setChatError(null);
    try {
      await updateDoc(
        doc(db, 'conversations', activeConvId, 'messages', messageId),
        { feedback }
      );
      if (feedback === 'unhelpful') {
        await updateDoc(doc(db, 'conversations', activeConvId), {
          unresolvedFlag: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        const hasOtherUnhelpful = messages.some(
          (m) => m.id !== messageId && m.senderRole === 'ai' && m.feedback === 'unhelpful'
        );
        if (!hasOtherUnhelpful && activeConversation?.status !== 'escalated') {
          await updateDoc(doc(db, 'conversations', activeConvId), {
            unresolvedFlag: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Unable to save feedback. Please try again.'
      );
    }
  };

  const handleEscalateToTechnician = async () => {
    if (!activeConvId || messages.length === 0 || escalating) return;
    setEscalating(true);
    setChatError(null);

    try {
      const activeDevice = devices.find((d) => d.id === selectedDeviceId);
      const lastMeta = Object.values(turnMetaMap).slice(-1)[0];
      const resp = await fetch('/api/ai/summarize-escalation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceLabel: activeConversation?.deviceLabel || activeDevice?.name,
          messages: messages.map((m) => ({
            senderRole: m.senderRole,
            text: m.text,
          })),
        }),
      });
      const summaryData = await resp.json();
      const aiSummary = resp.ok ? summaryData.summary : '';

      const ticketId = makeSafeId('tkt');
      const ticketNumber = `TA-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const firstUserMsg = messages.find((m) => m.senderRole === 'customer');
      const category: KnowledgeCategory =
        lastMeta?.suggestedCategory ||
        (activeDevice?.category === 'Android' || activeDevice?.category === 'iOS'
          ? 'Android & iOS'
          : (activeDevice?.category as KnowledgeCategory) || 'Windows');

      const escalationPriority = lastMeta?.shouldEscalate ? 'high' : 'medium';
      const escalationSubject = (
        activeConversation?.title ||
        firstUserMsg?.text ||
        'Escalated Issue'
      ).slice(0, 180);

      await setDoc(doc(db, 'tickets', ticketId), {
        id: ticketId,
        ticketNumber,
        customerId: userId,
        customerName: userName,
        deviceId: activeDevice?.id || activeConversation?.deviceId || '',
        deviceLabel:
          activeConversation?.deviceLabel ||
          (activeDevice ? `${activeDevice.name} (${activeDevice.osVersion})` : ''),
        conversationId: activeConvId,
        subject: escalationSubject,
        description: (firstUserMsg?.text || 'Customer requested human technician escalation.').slice(
          0,
          4000
        ),
        category,
        priority: escalationPriority,
        status: 'open',
        aiSummary: (aiSummary || lastMeta?.escalationReason || '').slice(0, 3000),
        approvedForKb: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'conversations', activeConvId), {
        status: 'escalated',
        unresolvedFlag: true,
        updatedAt: serverTimestamp(),
      });

      const notifId = makeSafeId('ntf');
      const notifContent = buildNewTicketNotification({
        ticketNumber,
        customerName: userName,
        priority: escalationPriority,
        category,
        subject: escalationSubject,
        isEscalation: true,
      });
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientRole: 'technician',
        recipientUid: 'technician_pool',
        ticketId,
        title: notifContent.title,
        body: notifContent.body,
        read: false,
        createdAt: serverTimestamp(),
      });

      onEscalatedToTicket(ticketId);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to escalate ticket.');
    } finally {
      setEscalating(false);
    }
  };

  const availableTechCount = technicians.filter(
    (t) => t.availability === 'available'
  ).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            {t.conversations}
          </h2>
          <button
            type="button"
            onClick={handleNewConversation}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              isNewChatDraft
                ? 'bg-blue-600 text-white'
                : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            {t.newChat}
          </button>
        </div>

        <div className="space-y-1 max-h-[540px] overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              {t.noConversations}
            </p>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  setIsNewChatDraft(false);
                  setActiveConvId(conv.id);
                  setChatError(null);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                  activeConvId === conv.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-800 border-transparent hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-medium line-clamp-1">
                  {conv.title}
                </div>
                <div
                  className={`mt-1 flex items-center gap-1.5 text-[11px] ${
                    activeConvId === conv.id ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  <span className="capitalize">{conv.status}</span>
                  {conv.deviceLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{conv.deviceLabel}</span>
                    </>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="lg:col-span-9 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[680px] max-h-[780px]">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Laptop className="w-4 h-4 text-slate-500 shrink-0" />
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              aria-label="Select affected device"
              className="text-sm font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 max-w-xs truncate"
            >
              <option value="">{t.generalQuestion}</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.osVersion})
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500 hidden sm:inline whitespace-nowrap">
              · {t.techOnline(availableTechCount)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {activeConvId &&
              activeConversation?.status !== 'escalated' &&
              messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleEscalateToTechnician}
                  disabled={escalating}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-md hover:bg-amber-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {escalating ? t.creatingTicket : t.escalateToTech}
                </button>
              )}
            {activeConversation?.status === 'escalated' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t.escalatedQueue}
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 ? (
            <div className="max-w-xl mx-auto py-16 text-center space-y-3">
              <h2 className="text-xl font-semibold text-slate-900">
                {t.chatWelcomeTitle}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {t.chatWelcomeDesc}
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const meta = turnMetaMap[msg.id];
              const isCustomer = msg.senderRole === 'customer';
              const isTech = msg.senderRole === 'technician';

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isCustomer ? 'items-end' : 'items-start'
                  } space-y-2`}
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      {msg.senderName}
                    </span>
                    {meta?.confidence && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">
                          {meta.confidence} confidence
                        </span>
                      </>
                    )}
                  </div>

                  <div
                    className={`max-w-3xl rounded-lg p-4 text-sm leading-relaxed space-y-3 ${
                      isCustomer
                        ? 'bg-slate-900 text-white'
                        : isTech
                        ? 'bg-emerald-50 border border-emerald-200 text-slate-900'
                        : 'bg-slate-50 border border-slate-200 text-slate-900'
                    }`}
                  >
                    {msg.attachmentDataUrl && (
                      <div className="space-y-1">
                        <img
                          src={msg.attachmentDataUrl}
                          alt={msg.attachmentName || 'Uploaded screenshot'}
                          referrerPolicy="no-referrer"
                          className="max-h-56 rounded border border-slate-200 object-contain bg-white"
                        />
                        {msg.attachmentName && (
                          <div className="text-[11px] opacity-75 font-mono">
                            {msg.attachmentName}
                          </div>
                        )}
                      </div>
                    )}

                    {!msg.attachmentDataUrl && msg.attachmentName && (
                      <div className="text-xs font-mono opacity-80">
                        Attached file: {msg.attachmentName}
                      </div>
                    )}

                    <div className="whitespace-pre-wrap">{msg.text}</div>

                    {meta?.retrievedSources && meta.retrievedSources.length > 0 && (
                      <div className="border-t border-slate-200 pt-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                          {t.retrievedSources}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {meta.retrievedSources.slice(0, 2).map((src) => (
                            <div
                              key={src.chunkId}
                              className="bg-white border border-slate-200 rounded p-2.5 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 line-clamp-1">
                                  {src.title}
                                </span>
                                <span className="font-mono tabular-nums text-blue-700 font-semibold shrink-0">
                                  {src.similarity}%
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {src.category} · Approved by {src.approvedBy}
                              </div>
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                {src.excerpt}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {meta?.shouldEscalate && activeConversation?.status !== 'escalated' && (
                      <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2 text-xs text-amber-900">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-semibold">
                              {t.humanTechRecommended}
                            </div>
                            <p className="text-amber-800 mt-0.5">
                              {meta.escalationReason ||
                                'This issue may require direct technician review.'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleEscalateToTechnician}
                          disabled={escalating}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          {t.escalateNow}
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {msg.senderRole === 'ai' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>{t.wasHelpful}</span>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg.id, 'helpful')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded transition-colors ${
                            msg.feedback === 'helpful'
                              ? 'bg-emerald-100 text-emerald-800 font-medium'
                              : 'hover:bg-slate-100 text-slate-600'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          {t.resolvedBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg.id, 'unhelpful')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded transition-colors ${
                            msg.feedback === 'unhelpful'
                              ? 'bg-amber-100 text-amber-800 font-medium'
                              : 'hover:bg-slate-100 text-slate-600'
                          }`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                          {t.unresolvedBtn}
                        </button>
                      </div>

                      {msg.feedback === 'unhelpful' &&
                        activeConversation?.status !== 'escalated' && (
                          <div className="max-w-xl bg-amber-50 border border-amber-200 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                            <span>
                              Flagged for technician review. Need direct human help?
                            </span>
                            <button
                              type="button"
                              onClick={handleEscalateToTechnician}
                              disabled={escalating}
                              className="inline-flex items-center gap-1 px-2.5 py-1 font-medium bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                            >
                              {escalating ? t.creatingTicket : t.escalateNow}
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 max-w-md text-xs text-slate-600">
              {t.analyzingMsg}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        <form
          onSubmit={handleSendMessage}
          className="border-t border-slate-200 p-4 space-y-3 bg-slate-50/70 rounded-b-lg"
        >
          {chatError && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
              {chatError}
            </div>
          )}

          {attachment && (
            <div className="flex items-center justify-between bg-white border border-slate-200 rounded-md px-3 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="font-mono text-slate-800 truncate">
                  {attachment.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                className="text-slate-500 hover:text-slate-900 p-0.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.log,.md,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload screenshot, PDF, or diagnostic log"
              className="p-2.5 text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <input
              ref={chatInputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.chatPlaceholder}
              className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={sending || (!input.trim() && !attachment)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              {t.askAi}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
