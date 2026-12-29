import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Bell,
  BellRing,
  BookCheck,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  Inbox,
  Laptop,
  LogOut,
  MessageSquare,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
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
import {
  extractCustomerFromNotification,
  extractPriorityFromNotification,
  formatPriorityMeta,
  formatRelativeTime,
  playAlertChime,
  PRIORITY_WEIGHT,
  showBrowserTicketNotification,
} from '../lib/priorityUtils';
import { formatTicketStatus } from './CustomerTicketsView';
import { KnowledgeBaseConsole } from './KnowledgeBaseConsole';
import { PWAInstallButton } from './PWAInstallButton';
import { LanguageToggle, useLanguage } from '../context/LanguageContext';
import type { KnowledgeCategory } from '../data/seedKnowledgeBase';
import type {
  AvailabilityStatus,
  ConversationMessageRecord,
  ConversationRecord,
  KnowledgeArticleRecord,
  NotificationRecord,
  SupportTicketRecord,
  TechnicianStatus,
  TicketPriority,
  TicketStatus,
  TicketUpdateRecord,
} from '../types';

interface TechnicianMobileViewProps {
  userId: string;
  userName: string;
  userEmail: string;
  isTechnician: boolean;
  isAdmin: boolean;
  tickets: SupportTicketRecord[];
  conversations: ConversationRecord[];
  notifications: NotificationRecord[];
  technicianRecord: TechnicianStatus | null;
  approvedArticles: KnowledgeArticleRecord[];
  onSyncKnowledgeBase: (articles: KnowledgeArticleRecord[]) => Promise<void>;
  onNavigateToPortal: () => void;
  onSignOut: () => Promise<void>;
  focusedTicketId?: string | null;
  onClearFocusedTicket?: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

type TechTab = 'queue' | 'alerts' | 'unresolved' | 'kb' | 'stats';

export function TechnicianMobileView({
  userId,
  userName,
  userEmail,
  isTechnician,
  isAdmin,
  tickets,
  conversations,
  notifications,
  technicianRecord,
  approvedArticles,
  onSyncKnowledgeBase,
  onNavigateToPortal,
  onSignOut,
  focusedTicketId,
  onClearFocusedTicket,
  soundEnabled,
  onToggleSound,
}: TechnicianMobileViewProps) {
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<TechTab>('queue');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    focusedTicketId || tickets[0]?.id || null
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(focusedTicketId));
  const [alertPriorityFilter, setAlertPriorityFilter] = useState<'all' | TicketPriority>('all');
  const [queueSortMode, setQueueSortMode] = useState<'priority' | 'newest'>('priority');
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [testAlertStatus, setTestAlertStatus] = useState<string | null>(null);

  const [ticketUpdates, setTicketUpdates] = useState<TicketUpdateRecord[]>([]);
  const [convMessages, setConvMessages] = useState<ConversationMessageRecord[]>([]);

  const [replyText, setReplyText] = useState('');
  const [resolutionText, setResolutionText] = useState('');
  const [savingAction, setSavingAction] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Selected unresolved AI conversation inspection on mobile/desktop
  const [inspectedConvId, setInspectedConvId] = useState<string | null>(null);
  const [mobileUnresolvedOpen, setMobileUnresolvedOpen] = useState(false);
  const [inspectedConvMessages, setInspectedConvMessages] = useState<
    ConversationMessageRecord[]
  >([]);
  const [unresolvedError, setUnresolvedError] = useState<string | null>(null);
  const [unresolvedActionMsg, setUnresolvedActionMsg] = useState<string | null>(null);
  const [unresolvedReplyText, setUnresolvedReplyText] = useState('');
  const [savingUnresolved, setSavingUnresolved] = useState(false);

  // KB Approval Draft Modal
  const [kbModalOpen, setKbModalOpen] = useState(false);
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState<KnowledgeCategory>('Windows');
  const [kbSummary, setKbSummary] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [draftingKb, setDraftingKb] = useState(false);

  useEffect(() => {
    if (focusedTicketId) {
      setSelectedTicketId(focusedTicketId);
      setActiveTab('queue');
      setMobileDetailOpen(true);
      onClearFocusedTicket?.();
    }
  }, [focusedTicketId, onClearFocusedTicket]);

  useEffect(() => {
    if (!selectedTicketId && tickets.length > 0) {
      setSelectedTicketId(tickets[0].id);
    }
  }, [selectedTicketId, tickets]);

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  useEffect(() => {
    if (!selectedTicket) {
      setTicketUpdates([]);
      setConvMessages([]);
      return;
    }

    const updPath = `tickets/${selectedTicket.id}/updates`;
    const unsubUpd = onSnapshot(
      query(collection(db, updPath), orderBy('createdAt', 'asc'), limit(60)),
      (snap) => {
        setTicketUpdates(snap.docs.map((d) => d.data() as TicketUpdateRecord));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, updPath);
        } catch (wrapped) {
          setActionMsg(
            wrapped instanceof Error ? wrapped.message : 'Unable to sync ticket updates.'
          );
        }
      }
    );

    let unsubConv = () => {};
    if (selectedTicket.conversationId) {
      const msgPath = `conversations/${selectedTicket.conversationId}/messages`;
      unsubConv = onSnapshot(
        query(collection(db, msgPath), orderBy('createdAt', 'asc'), limit(60)),
        (snap) => {
          setConvMessages(
            snap.docs.map((d) => d.data() as ConversationMessageRecord)
          );
        },
        () => {
          // Ignore if conversation no longer exists
        }
      );
    } else {
      setConvMessages([]);
    }

    return () => {
      unsubUpd();
      unsubConv();
    };
  }, [selectedTicket?.id, selectedTicket?.conversationId]);

  useEffect(() => {
    if (!inspectedConvId) {
      setInspectedConvMessages([]);
      setUnresolvedError(null);
      return;
    }
    setUnresolvedError(null);
    const msgPath = `conversations/${inspectedConvId}/messages`;
    const unsub = onSnapshot(
      query(collection(db, msgPath), orderBy('createdAt', 'asc'), limit(60)),
      (snap) => {
        setInspectedConvMessages(
          snap.docs.map((d) => d.data() as ConversationMessageRecord)
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, msgPath);
        } catch (wrapped) {
          setUnresolvedError(
            wrapped instanceof Error
              ? wrapped.message
              : 'Unable to load conversation messages.'
          );
        }
      }
    );
    return () => unsub();
  }, [inspectedConvId]);

  const handleSendUnresolvedReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTechnician || !inspectedConvId || !unresolvedReplyText.trim()) return;
    setSavingUnresolved(true);
    setUnresolvedError(null);
    setUnresolvedActionMsg(null);
    try {
      const msgId = makeSafeId('msg');
      await setDoc(doc(db, 'conversations', inspectedConvId, 'messages', msgId), {
        id: msgId,
        conversationId: inspectedConvId,
        senderRole: 'technician',
        senderId: userId,
        senderName: userName,
        text: unresolvedReplyText.trim().slice(0, 12000),
        feedback: 'none',
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'conversations', inspectedConvId), {
        updatedAt: serverTimestamp(),
      });
      setUnresolvedReplyText('');
      setUnresolvedActionMsg('Reply sent directly to customer chat.');
    } catch (err) {
      setUnresolvedError(
        err instanceof Error ? err.message : 'Failed to send reply.'
      );
    } finally {
      setSavingUnresolved(false);
    }
  };

  const handleMarkConvResolved = async (convId: string) => {
    if (!isTechnician || savingUnresolved) return;
    setSavingUnresolved(true);
    setUnresolvedError(null);
    setUnresolvedActionMsg(null);
    try {
      await updateDoc(doc(db, 'conversations', convId), {
        status: 'resolved',
        unresolvedFlag: false,
        updatedAt: serverTimestamp(),
      });
      setUnresolvedActionMsg('Conversation marked as resolved.');
      setMobileUnresolvedOpen(false);
      setInspectedConvId(null);
    } catch (err) {
      setUnresolvedError(
        err instanceof Error ? err.message : 'Failed to mark conversation resolved.'
      );
    } finally {
      setSavingUnresolved(false);
    }
  };

  const handleAvailabilityChange = async (next: AvailabilityStatus) => {
    if (!isTechnician || !technicianRecord) return;
    try {
      await updateDoc(doc(db, 'technicians', userId), {
        availability: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'Unable to update availability.'
      );
    }
  };

  const handleSelectTicket = (ticketId: string) => {
    setSelectedTicketId(ticketId);
    setActionMsg(null);
    setMobileDetailOpen(true);
  };

  const handleMarkNotifRead = async (notif: NotificationRecord) => {
    if (!isTechnician) return;
    try {
      if (!notif.read) {
        await updateDoc(doc(db, 'notifications', notif.id), { read: true });
      }
      setSelectedTicketId(notif.ticketId);
      setActiveTab('queue');
      setMobileDetailOpen(true);
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'Unable to open notification ticket.'
      );
    }
  };

  const handleMarkAllRead = async () => {
    if (!isTechnician || markingAllRead) return;
    const unread = notifications.filter((n) => n.recipientRole === 'technician' && !n.read);
    if (unread.length === 0) return;
    setMarkingAllRead(true);
    try {
      await Promise.all(
        unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true }))
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to mark alerts as read.');
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        await handleSendTestAlert();
      }
    } catch {
      setNotifPermission('denied');
    }
  };

  const handleSendTestAlert = async () => {
    setTestAlertStatus(null);
    if (soundEnabled) {
      playAlertChime('high');
    }
    const sent = await showBrowserTicketNotification({
      title: '[HIGH] Sample Alert — Customer Booked Ticket',
      body: 'Booked by Test Customer · Notifications are active in your device notification bar.',
      tag: 'techassist-test-alert',
      priority: 'high',
    });
    if (sent) {
      setTestAlertStatus(t.testAlertSent);
      window.setTimeout(() => setTestAlertStatus(null), 5000);
    } else if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(Notification.permission);
    }
  };

  const handleAcceptTicket = async () => {
    if (!isTechnician || !selectedTicket) return;
    setSavingAction(true);
    setActionMsg(null);
    try {
      await updateDoc(doc(db, 'tickets', selectedTicket.id), {
        status: 'in_progress',
        assignedTechId: userId,
        assignedTechName: userName,
        updatedAt: serverTimestamp(),
      });
      const updId = makeSafeId('upd');
      await setDoc(doc(db, 'tickets', selectedTicket.id, 'updates', updId), {
        id: updId,
        ticketId: selectedTicket.id,
        authorId: userId,
        authorName: userName,
        authorRole: 'technician',
        message: `${userName} accepted this ticket and began investigation.`,
        statusChange: 'open -> in_progress',
        createdAt: serverTimestamp(),
      });
      setActionMsg('Ticket claimed and set to In Progress.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to accept ticket.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleStatusUpdate = async (nextStatus: TicketStatus) => {
    if (!isTechnician || !selectedTicket) return;
    setSavingAction(true);
    setActionMsg(null);
    try {
      const payload: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'resolved' && resolutionText.trim()) {
        payload.resolutionNotes = resolutionText.trim().slice(0, 3000);
      }
      await updateDoc(doc(db, 'tickets', selectedTicket.id), payload);

      const updId = makeSafeId('upd');
      await setDoc(doc(db, 'tickets', selectedTicket.id, 'updates', updId), {
        id: updId,
        ticketId: selectedTicket.id,
        authorId: userId,
        authorName: userName,
        authorRole: 'technician',
        message:
          nextStatus === 'resolved' && resolutionText.trim()
            ? `Resolved: ${resolutionText.trim()}`
            : `Updated ticket status to ${nextStatus.replace('_', ' ')}.`,
        statusChange: `${selectedTicket.status} -> ${nextStatus}`,
        createdAt: serverTimestamp(),
      });

      const ntfId = makeSafeId('ntf');
      await setDoc(doc(db, 'notifications', ntfId), {
        id: ntfId,
        recipientRole: 'customer',
        recipientUid: selectedTicket.customerId,
        ticketId: selectedTicket.id,
        title: `Ticket ${selectedTicket.ticketNumber} Updated`,
        body: `Status changed to ${nextStatus.replace('_', ' ')} by ${userName}.`,
        read: false,
        createdAt: serverTimestamp(),
      });
      setActionMsg(`Ticket marked ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleSendTechReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTechnician || !selectedTicket || !replyText.trim()) return;
    setSavingAction(true);
    try {
      const updId = makeSafeId('upd');
      await setDoc(doc(db, 'tickets', selectedTicket.id, 'updates', updId), {
        id: updId,
        ticketId: selectedTicket.id,
        authorId: userId,
        authorName: userName,
        authorRole: 'technician',
        message: replyText.trim().slice(0, 4000),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'tickets', selectedTicket.id), {
        updatedAt: serverTimestamp(),
      });

      const ntfId = makeSafeId('ntf');
      await setDoc(doc(db, 'notifications', ntfId), {
        id: ntfId,
        recipientRole: 'customer',
        recipientUid: selectedTicket.customerId,
        ticketId: selectedTicket.id,
        title: `Reply on ${selectedTicket.ticketNumber}`,
        body: `${userName}: ${replyText.trim().slice(0, 120)}`,
        read: false,
        createdAt: serverTimestamp(),
      });

      setReplyText('');
      setActionMsg('Reply sent to customer.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleOpenKbDraft = async () => {
    if (!selectedTicket) return;
    setDraftingKb(true);
    setKbCategory(selectedTicket.category);
    setKbModalOpen(true);
    try {
      const res = await fetch('/api/ai/draft-kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: selectedTicket.subject,
          category: selectedTicket.category,
          description: selectedTicket.description,
          resolutionNotes:
            resolutionText.trim() ||
            selectedTicket.resolutionNotes ||
            ticketUpdates
              .filter((u) => u.authorRole === 'technician')
              .map((u) => u.message)
              .join('\n'),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setKbTitle(data.title || selectedTicket.subject);
        setKbSummary(data.summary || '');
        setKbContent(data.content || '');
      }
    } catch {
      setKbTitle(selectedTicket.subject);
      setKbSummary(selectedTicket.description.slice(0, 200));
      setKbContent(resolutionText || selectedTicket.resolutionNotes || '');
    } finally {
      setDraftingKb(false);
    }
  };

  const handleApproveToKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTechnician || !kbTitle.trim() || !kbContent.trim()) return;
    setSavingAction(true);
    try {
      const artId = makeSafeId('kb');
      const newArticle = {
        id: artId,
        title: kbTitle.trim().slice(0, 200),
        category: kbCategory,
        summary: (kbSummary.trim() || kbTitle.trim()).slice(0, 500),
        content: kbContent.trim().slice(0, 20000),
        sourceType: 'technician_approved' as const,
        status: 'approved' as const,
        authorId: userId,
        approvedBy: userName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'knowledge_articles', artId), newArticle);

      if (selectedTicket) {
        await updateDoc(doc(db, 'tickets', selectedTicket.id), {
          approvedForKb: true,
          updatedAt: serverTimestamp(),
        });
      }

      await onSyncKnowledgeBase([
        ...approvedArticles,
        {
          ...newArticle,
          createdAt: approvedArticles[0]?.createdAt,
          updatedAt: approvedArticles[0]?.updatedAt,
        } as KnowledgeArticleRecord,
      ]);

      setKbModalOpen(false);
      setActionMsg('Verified solution approved and indexed into the RAG Knowledge Base.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to publish article.');
    } finally {
      setSavingAction(false);
    }
  };

  const ticketsById = new Map(tickets.map((tk) => [tk.id, tk]));

  const techNotifications = notifications.filter(
    (n) => n.recipientRole === 'technician'
  );
  const unreadAlerts = techNotifications.filter((n) => !n.read);
  const enrichedAlerts = techNotifications.map((n) => {
    const linkedTicket = ticketsById.get(n.ticketId);
    const priority = extractPriorityFromNotification(n, linkedTicket);
    const customerName = extractCustomerFromNotification(n, linkedTicket);
    return { notif: n, linkedTicket, priority, customerName };
  });
  const filteredAlerts =
    alertPriorityFilter === 'all'
      ? enrichedAlerts
      : enrichedAlerts.filter((a) => a.priority === alertPriorityFilter);

  const urgentUnreadCount = enrichedAlerts.filter(
    (a) => !a.notif.read && a.priority === 'urgent'
  ).length;
  const highUnreadCount = enrichedAlerts.filter(
    (a) => !a.notif.read && a.priority === 'high'
  ).length;

  const sortedTickets = [...tickets].sort((a, b) => {
    if (queueSortMode === 'priority') {
      const aResolved = a.status === 'resolved' ? 1 : 0;
      const bResolved = b.status === 'resolved' ? 1 : 0;
      if (aResolved !== bResolved) return aResolved - bResolved;
      const weightDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (weightDiff !== 0) return weightDiff;
    }
    const aMs = a.updatedAt?.toMillis?.() || 0;
    const bMs = b.updatedAt?.toMillis?.() || 0;
    return bMs - aMs;
  });

  const unresolvedConvs = conversations.filter(
    (c) => c.unresolvedFlag || c.status === 'escalated'
  );
  const inspectedConv =
    unresolvedConvs.find((c) => c.id === inspectedConvId) ||
    conversations.find((c) => c.id === inspectedConvId) ||
    null;

  useEffect(() => {
    if (
      activeTab === 'unresolved' &&
      !inspectedConvId &&
      unresolvedConvs.length > 0
    ) {
      setInspectedConvId(unresolvedConvs[0].id);
    }
  }, [activeTab, inspectedConvId, unresolvedConvs]);
  const openCount = tickets.filter((t) => t.status === 'open').length;
  const inProgressCount = tickets.filter((t) => t.status === 'in_progress').length;
  const resolvedCount = tickets.filter((t) => t.status === 'resolved').length;
  const availability = technicianRecord?.availability || 'available';

  if (!isTechnician) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <Smartphone className="w-10 h-10 text-slate-600 mx-auto" />
          <h1 className="text-xl font-semibold text-slate-900">
            Technician Access Required
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Signed in as <span className="font-medium text-slate-900">{userEmail}</span>. This mobile app is restricted to verified TechAssist technicians. Customers should use the Customer Web Portal.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={onNavigateToPortal}
              className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors"
            >
              Open Customer Portal
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 py-2.5 text-sm font-medium border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderTicketDetailWorkspace = () => {
    if (!selectedTicket) {
      return (
        <div className="py-16 px-4 text-center space-y-2 bg-white border border-slate-200 rounded-2xl">
          <ClipboardCheck className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            No Ticket Selected
          </h2>
          <p className="text-sm text-slate-600">
            Select an escalated support request from the Queue to inspect customer diagnostics, AI transcripts, and screenshots.
          </p>
        </div>
      );
    }

    const ticketStatusMeta = formatTicketStatus(selectedTicket.status);
    const ticketPriorityMeta = formatPriorityMeta(selectedTicket.priority);

    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {selectedTicket.ticketNumber}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold uppercase tracking-wide ${ticketPriorityMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${ticketPriorityMeta.dotClass}`} />
                {lang === 'si' ? ticketPriorityMeta.labelSi : ticketPriorityMeta.label} {t.priorityLabel}
              </span>
              <span className={`font-semibold ${ticketStatusMeta.textClass}`}>
                {ticketStatusMeta.label}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-800">
                {t.bookedBy}: {selectedTicket.customerName}
              </span>
              <span aria-hidden="true">·</span>
              <span>{selectedTicket.category}</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              {selectedTicket.subject}
            </h2>
            {selectedTicket.deviceLabel && (
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <Laptop className="w-3.5 h-3.5 text-slate-400" />
                {selectedTicket.deviceLabel}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {selectedTicket.status === 'open' && (
              <button
                type="button"
                onClick={handleAcceptTicket}
                disabled={savingAction}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 text-xs font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <UserCheck className="w-4 h-4" />
                Accept
              </button>
            )}

            {selectedTicket.status !== 'resolved' && (
              <>
                <button
                  type="button"
                  onClick={() => handleStatusUpdate('waiting_customer')}
                  disabled={savingAction}
                  className="min-h-[44px] px-3.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-xl hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                  Wait on Customer
                </button>
                <button
                  type="button"
                  onClick={() => handleStatusUpdate('resolved')}
                  disabled={savingAction}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 text-xs font-medium bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Resolve
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleOpenKbDraft}
              disabled={selectedTicket.approvedForKb}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 text-xs font-medium bg-slate-900 text-white rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <BookCheck className="w-4 h-4" />
              {selectedTicket.approvedForKb ? 'In KB' : 'Approve to KB'}
            </button>
          </div>
        </div>

        {actionMsg && (
          <div className="text-xs bg-blue-50 border border-blue-200 text-blue-900 rounded-xl px-3.5 py-2.5">
            {actionMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1">
            <div className="text-xs font-semibold text-slate-700">
              Customer Issue
            </div>
            <p className="text-sm text-slate-800 whitespace-pre-wrap">
              {selectedTicket.description}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1">
            <div className="text-xs font-semibold text-slate-700">
              AI Escalation Brief
            </div>
            <p className="text-sm text-slate-700 whitespace-pre-wrap">
              {selectedTicket.aiSummary ||
                'Direct customer escalation without prior AI brief.'}
            </p>
          </div>
        </div>

        {convMessages.length > 0 && (
          <div className="border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
              AI Transcript &amp; Screenshots ({convMessages.length})
            </div>
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {convMessages.map((m) => (
                <div
                  key={m.id}
                  className="text-xs border border-slate-200 rounded-lg p-2.5 bg-slate-50 space-y-1.5"
                >
                  <div className="font-semibold text-slate-800">
                    {m.senderName} ({m.senderRole})
                  </div>
                  {m.attachmentDataUrl && (
                    <img
                      src={m.attachmentDataUrl}
                      alt={m.attachmentName || 'Customer attachment'}
                      referrerPolicy="no-referrer"
                      className="max-h-44 rounded-lg border border-slate-200 bg-white object-contain"
                    />
                  )}
                  <p className="text-slate-700 whitespace-pre-wrap">{m.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {selectedTicket.status !== 'resolved' && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Verified Resolution Notes (saved when resolving &amp; drafting KB solution)
            </label>
            <textarea
              value={resolutionText}
              onChange={(e) => setResolutionText(e.target.value)}
              rows={2}
              placeholder="Document the verified root cause and fix steps..."
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        )}

        <div className="border-t border-slate-200 pt-4 space-y-3">
          <div className="text-xs font-semibold text-slate-700">
            Customer Communication Thread
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {ticketUpdates.length === 0 ? (
              <p className="text-xs text-slate-500">
                No technician updates yet. Accept the request or reply below.
              </p>
            ) : (
              ticketUpdates.map((u) => (
                <div
                  key={u.id}
                  className={`p-3 rounded-xl border text-sm ${
                    u.authorRole === 'technician'
                      ? 'bg-blue-50/60 border-blue-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-medium text-slate-800">
                      {u.authorName} · {u.authorRole}
                    </span>
                    {u.statusChange && (
                      <span className="font-mono">{u.statusChange}</span>
                    )}
                  </div>
                  <p className="text-slate-800 whitespace-pre-wrap">{u.message}</p>
                </div>
              ))
            )}
          </div>

          {selectedTicket.status !== 'resolved' && (
            <form onSubmit={handleSendTechReply} className="flex gap-2">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Send instructions to customer..."
                className="flex-1 min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={savingAction || !replyText.trim()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 text-sm font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Send className="w-4 h-4" />
                Reply
              </button>
            </form>
          )}
        </div>
      </div>
    );
  };

  const renderQueueList = () => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-medium text-slate-600">
          {sortedTickets.length} tickets
        </span>
        <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg text-[11px]">
          <button
            type="button"
            onClick={() => setQueueSortMode('priority')}
            className={`px-2 py-1 rounded-md font-medium transition-colors ${
              queueSortMode === 'priority'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.sortPriority}
          </button>
          <button
            type="button"
            onClick={() => setQueueSortMode('newest')}
            className={`px-2 py-1 rounded-md font-medium transition-colors ${
              queueSortMode === 'newest'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.sortNewest}
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
        {sortedTickets.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No customer support tickets in the queue yet.
          </div>
        ) : (
          sortedTickets.map((tk) => {
            const st = formatTicketStatus(tk.status);
            const pr = formatPriorityMeta(tk.priority);
            const isSelected = selectedTicketId === tk.id;
            return (
              <button
                key={tk.id}
                type="button"
                onClick={() => handleSelectTicket(tk.id)}
                className={`w-full min-h-[68px] px-4 py-3 text-left flex items-center gap-3 transition-colors ${pr.rowAccentClass} ${
                  isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono tabular-nums font-semibold text-slate-800">
                        {tk.ticketNumber}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${pr.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${pr.dotClass}`} />
                        {lang === 'si' ? pr.labelSi : pr.label}
                      </span>
                    </div>
                    <span className={`font-medium ${st.textClass}`}>{st.label}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {tk.subject}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="truncate font-medium">
                      {tk.customerName}{' '}
                      <span className="font-normal text-slate-500">· {tk.category}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatRelativeTime(tk.createdAt)}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  const renderAlertsList = () => (
    <div className="space-y-3">
      {/* Alert controls bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              {t.unreadAlertsLabel(unreadAlerts.length)}
            </span>
            {urgentUnreadCount > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-800 border border-red-200">
                {urgentUnreadCount} Urgent
              </span>
            )}
            {highUnreadCount > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-800 border border-orange-200">
                {highUnreadCount} High
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleSound}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors"
              title={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-blue-600" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
              {soundEnabled ? t.soundOn : t.soundMuted}
            </button>

            {notifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={handleEnableBrowserAlerts}
                disabled={notifPermission === 'granted' || notifPermission === 'denied'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors ${
                  notifPermission === 'granted'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : notifPermission === 'denied'
                    ? 'bg-slate-100 text-slate-500 border-slate-200'
                    : 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                }`}
              >
                <BellRing className="w-3.5 h-3.5" />
                {notifPermission === 'granted'
                  ? t.alertsOn
                  : notifPermission === 'denied'
                  ? t.alertsBlocked
                  : t.enableAlerts}
              </button>
            )}

            {notifPermission === 'granted' && (
              <button
                type="button"
                onClick={handleSendTestAlert}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-emerald-200 bg-emerald-50/70 rounded-lg text-emerald-800 hover:bg-emerald-100 transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
                {t.testAlert}
              </button>
            )}

            {unreadAlerts.length > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={markingAllRead}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {t.markAllRead}
              </button>
            )}
          </div>
        </div>

        <p
          className={`text-[11px] leading-relaxed ${
            notifPermission === 'denied' ? 'text-amber-700' : 'text-slate-500'
          }`}
        >
          {testAlertStatus
            ? testAlertStatus
            : notifPermission === 'denied'
            ? t.bgAlertHintBlocked
            : t.bgAlertHint}
        </p>

        {/* Priority Filter */}
        <div className="flex items-center gap-1 overflow-x-auto pt-1">
          {(['all', 'urgent', 'high', 'medium', 'low'] as const).map((level) => {
            const active = alertPriorityFilter === level;
            const meta = level === 'all' ? null : formatPriorityMeta(level);
            return (
              <button
                key={level}
                type="button"
                onClick={() => setAlertPriorityFilter(level)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {level === 'all'
                  ? t.allPriorities
                  : lang === 'si'
                  ? meta?.labelSi
                  : meta?.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Alert items */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
        {filteredAlerts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {techNotifications.length === 0
              ? 'No customer ticket booking alerts yet.'
              : t.noAlertsForFilter}
          </div>
        ) : (
          filteredAlerts.map(({ notif: n, linkedTicket, priority, customerName }) => {
            const pr = formatPriorityMeta(priority);
            const unreadBg =
              priority === 'urgent'
                ? 'bg-red-50/70 hover:bg-red-50'
                : priority === 'high'
                ? 'bg-orange-50/60 hover:bg-orange-50'
                : 'bg-blue-50/50 hover:bg-blue-50';
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => handleMarkNotifRead(n)}
                className={`w-full min-h-[76px] px-4 py-3 text-left flex items-start gap-3 transition-colors ${
                  pr.rowAccentClass
                } ${n.read ? 'bg-white hover:bg-slate-50' : unreadBg}`}
              >
                <div
                  className={`w-9 h-9 mt-0.5 rounded-full flex items-center justify-center shrink-0 ${
                    n.read
                      ? 'bg-slate-100 text-slate-500'
                      : priority === 'urgent'
                      ? 'bg-red-100 text-red-700'
                      : priority === 'high'
                      ? 'bg-orange-100 text-orange-700'
                      : 'bg-blue-100 text-blue-700'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${pr.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${pr.dotClass}`} />
                        {lang === 'si' ? pr.labelSi : pr.label}
                      </span>
                      {linkedTicket && (
                        <span className="font-mono text-[11px] font-semibold text-slate-700">
                          {linkedTicket.ticketNumber}
                        </span>
                      )}
                      {!n.read && (
                        <span className="inline-block w-2 h-2 rounded-full bg-red-600" aria-label="Unread" />
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {linkedTicket?.subject || n.title}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                    <span className="text-slate-500">{t.bookedBy}:</span>
                    <span className="font-semibold text-slate-900">{customerName}</span>
                    {linkedTicket?.category && (
                      <>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-slate-600">{linkedTicket.category}</span>
                      </>
                    )}
                  </div>

                  {!linkedTicket && (
                    <p className="text-xs text-slate-500 line-clamp-2">{n.body}</p>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-2" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  const renderUnresolvedDetailWorkspace = () => {
    if (!inspectedConv) {
      return (
        <div className="py-16 px-4 text-center space-y-2 bg-white border border-slate-200 rounded-2xl">
          <AlertCircle className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            No Unresolved AI Session Selected
          </h2>
          <p className="text-sm text-slate-600">
            Select an unresolved or escalated AI chat to inspect its transcript, reply directly to the customer, or mark it resolved.
          </p>
        </div>
      );
    }

    const linkedTicket = tickets.find(
      (tk) => tk.conversationId === inspectedConv.id
    );

    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold capitalize">
                {inspectedConv.status}
              </span>
              <span className="font-medium text-slate-800">
                {inspectedConv.customerName}
              </span>
              {inspectedConv.deviceLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{inspectedConv.deviceLabel}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatRelativeTime(inspectedConv.updatedAt)}</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              {inspectedConv.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {linkedTicket && (
              <button
                type="button"
                onClick={() => {
                  setSelectedTicketId(linkedTicket.id);
                  setActiveTab('queue');
                  setMobileDetailOpen(true);
                  setMobileUnresolvedOpen(false);
                }}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 text-xs font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                <Inbox className="w-4 h-4" />
                Open {linkedTicket.ticketNumber}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleMarkConvResolved(inspectedConv.id)}
              disabled={savingUnresolved}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 text-xs font-medium bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Mark Resolved
            </button>
          </div>
        </div>

        {unresolvedActionMsg && (
          <div className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-3.5 py-2.5">
            {unresolvedActionMsg}
          </div>
        )}

        {unresolvedError && (
          <div className="text-xs bg-red-50 border border-red-200 text-red-800 rounded-xl px-3.5 py-2.5">
            {unresolvedError}
          </div>
        )}

        <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
          {inspectedConvMessages.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No messages found in this session yet.
            </p>
          ) : (
            inspectedConvMessages.map((m) => (
              <div
                key={m.id}
                className={`text-sm border rounded-xl p-3 space-y-1.5 ${
                  m.senderRole === 'technician'
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : m.senderRole === 'customer'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
                    m.senderRole === 'customer' ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  <span className="font-semibold">
                    {m.senderName} ({m.senderRole})
                  </span>
                  <div className="flex items-center gap-2">
                    {m.feedback === 'unhelpful' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                        Marked Unresolved
                      </span>
                    )}
                    {m.feedback === 'helpful' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        Helpful
                      </span>
                    )}
                    <span>{formatRelativeTime(m.createdAt)}</span>
                  </div>
                </div>
                {m.attachmentDataUrl && (
                  <img
                    src={m.attachmentDataUrl}
                    alt={m.attachmentName || 'Attachment'}
                    referrerPolicy="no-referrer"
                    className="max-h-48 rounded-lg border border-slate-200 bg-white object-contain"
                  />
                )}
                <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={handleSendUnresolvedReply}
          className="border-t border-slate-200 pt-4 flex gap-2"
        >
          <input
            type="text"
            value={unresolvedReplyText}
            onChange={(e) => setUnresolvedReplyText(e.target.value)}
            placeholder="Reply directly to customer inside this chat..."
            className="flex-1 min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={savingUnresolved || !unresolvedReplyText.trim()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 text-sm font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            Reply
          </button>
        </form>
      </div>
    );
  };

  const renderUnresolvedList = () => (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
      {unresolvedConvs.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">
          No unresolved or escalated AI sessions.
        </div>
      ) : (
        unresolvedConvs.map((c) => {
          const isSelected = inspectedConvId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setInspectedConvId(c.id);
                setUnresolvedActionMsg(null);
                setUnresolvedError(null);
                setMobileUnresolvedOpen(true);
              }}
              className={`w-full min-h-[64px] px-4 py-3 text-left flex items-center gap-3 transition-colors ${
                isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
              }`}
            >
              <div className="w-9 h-9 rounded-full bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {c.title}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {c.customerName} · {c.deviceLabel || 'General'} · {c.status}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          );
        })
      )}
    </div>
  );

  const renderStatsPanel = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">Open Queue</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {openCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">In Progress</div>
          <div className="text-2xl font-bold text-blue-700 font-mono tabular-nums mt-1">
            {inProgressCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">Resolved</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {resolvedCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">KB Articles</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {approvedArticles.length}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-800">
          Technician Availability
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['available', 'busy', 'offline'] as AvailabilityStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => handleAvailabilityChange(st)}
              className={`min-h-[44px] text-xs font-medium rounded-xl capitalize transition-colors ${
                availability === st
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-800">
          Signed-in Account
        </div>
        <div className="text-sm text-slate-700">
          {userName} · <span className="text-slate-500">{userEmail}</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            type="button"
            onClick={onNavigateToPortal}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 text-xs font-medium border border-slate-300 text-slate-800 rounded-xl hover:bg-slate-50 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Customer Web Portal
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 text-xs font-medium text-red-700 border border-red-200 bg-red-50 rounded-xl hover:bg-red-100 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Compact Sticky App Bar (48px mobile / 64px desktop) */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-md text-white border-b border-slate-800">
        <div className="max-w-[1400px] mx-auto px-3 sm:px-6 h-12 lg:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {(mobileDetailOpen && activeTab === 'queue') ||
            (mobileUnresolvedOpen && activeTab === 'unresolved') ? (
              <button
                type="button"
                onClick={() => {
                  setMobileDetailOpen(false);
                  setMobileUnresolvedOpen(false);
                }}
                className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-white hover:bg-slate-800 rounded-lg"
                aria-label="Back to list"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : null}
            <div className="min-w-0">
              <div className="text-sm lg:text-base font-semibold tracking-tight truncate">
                {mobileDetailOpen && selectedTicket && activeTab === 'queue'
                  ? selectedTicket.ticketNumber
                  : mobileUnresolvedOpen && inspectedConv && activeTab === 'unresolved'
                  ? inspectedConv.customerName
                  : 'TechAssist Technician'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Desktop Availability Toggle */}
            <div className="hidden lg:flex items-center gap-1 p-1 bg-slate-800 rounded-lg">
              {(['available', 'busy', 'offline'] as AvailabilityStatus[]).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleAvailabilityChange(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                      availability === st
                        ? 'bg-white text-slate-900'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {st}
                  </button>
                )
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTab('alerts');
                setMobileDetailOpen(false);
              }}
              className="relative min-h-[44px] min-w-[44px] lg:min-h-[36px] lg:min-w-[36px] flex items-center justify-center text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
              aria-label="Ticket booking alerts"
              title="Ticket Booking Alerts"
            >
              <Bell className="w-4 h-4" />
              {unreadAlerts.length > 0 && (
                <span className="absolute top-1 right-1 bg-red-600 text-white text-[9px] font-mono font-bold px-1 rounded leading-tight">
                  {unreadAlerts.length}
                </span>
              )}
            </button>

            <LanguageToggle variant="dark" />
            <PWAInstallButton showManualGuide variant="dark" />

            <button
              type="button"
              onClick={onNavigateToPortal}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[44px] lg:min-h-[36px] px-3 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {t.customerPortalBtn}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] min-w-[44px] lg:min-h-[36px] lg:min-w-0 lg:px-2.5 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
              aria-label="Sign out"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-3 sm:px-6 pt-4 pb-20 lg:py-6">
        {/* Mobile Layout (< lg): single-focus view with full-screen ticket detail sub-view */}
        <div className="lg:hidden space-y-4">
          {activeTab === 'queue' &&
            (mobileDetailOpen && selectedTicket
              ? renderTicketDetailWorkspace()
              : renderQueueList())}

          {activeTab === 'alerts' && renderAlertsList()}
          {activeTab === 'unresolved' &&
            (mobileUnresolvedOpen && inspectedConv
              ? renderUnresolvedDetailWorkspace()
              : renderUnresolvedList())}
          {activeTab === 'kb' && (
            <KnowledgeBaseConsole
              userId={userId}
              userName={userName}
              isTechnician={isTechnician}
              isAdmin={isAdmin}
              articles={approvedArticles}
              onSyncKnowledgeBase={onSyncKnowledgeBase}
            />
          )}
          {activeTab === 'stats' && renderStatsPanel()}
        </div>

        {/* Desktop Layout (lg+): multi-column workspace */}
        <div className="hidden lg:block space-y-6">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'queue' as const, label: `Ticket Queue (${tickets.length})` },
              {
                id: 'alerts' as const,
                label: `Alerts${unreadAlerts.length > 0 ? ` (${unreadAlerts.length})` : ''}`,
              },
              {
                id: 'unresolved' as const,
                label: `Unresolved AI (${unresolvedConvs.length})`,
              },
              {
                id: 'kb' as const,
                label: `Knowledge Base (${approvedArticles.length})`,
              },
              { id: 'stats' as const, label: 'Stats & Status' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'kb' ? (
            <KnowledgeBaseConsole
              userId={userId}
              userName={userName}
              isTechnician={isTechnician}
              isAdmin={isAdmin}
              articles={approvedArticles}
              onSyncKnowledgeBase={onSyncKnowledgeBase}
            />
          ) : activeTab === 'stats' ? (
            <div className="max-w-2xl">{renderStatsPanel()}</div>
          ) : (
            <div className="grid grid-cols-12 gap-6 items-start">
              <div className="col-span-4 space-y-3">
                {activeTab === 'queue' && renderQueueList()}
                {activeTab === 'alerts' && renderAlertsList()}
                {activeTab === 'unresolved' && renderUnresolvedList()}
              </div>
              <div className="col-span-8">
                {activeTab === 'unresolved'
                  ? renderUnresolvedDetailWorkspace()
                  : renderTicketDetailWorkspace()}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Fixed Bottom Thumb Navigation Bar (Mobile < lg, h-14 = 56px) */}
      <nav
        aria-label="Technician app navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {[
            { id: 'queue' as const, label: t.techQueue, icon: Inbox, count: openCount },
            {
              id: 'alerts' as const,
              label: t.techAlerts,
              icon: Bell,
              count: unreadAlerts.length,
            },
            {
              id: 'unresolved' as const,
              label: t.techUnresolved,
              icon: AlertCircle,
              count: unresolvedConvs.length,
            },
            { id: 'kb' as const, label: t.techKb, icon: BookOpen, count: 0 },
            { id: 'stats' as const, label: t.techStats, icon: BarChart3, count: 0 },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id !== 'queue') {
                    setMobileDetailOpen(false);
                  }
                  if (tab.id !== 'unresolved') {
                    setMobileUnresolvedOpen(false);
                  }
                }}
                className={`relative min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {tab.count > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 bg-red-600 text-white text-[9px] font-mono font-semibold px-1 rounded leading-tight">
                      {tab.count}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium tracking-tight">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Technician Knowledge Base Approval Modal */}
      {kbModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-600" />
                <h2 className="text-base sm:text-lg font-semibold text-slate-900">
                  Approve Solution to Knowledge Base
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setKbModalOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center -mr-2 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {draftingKb ? (
              <div className="py-10 text-center text-sm text-slate-600 flex items-center justify-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                Structuring PII-free troubleshooting guide from ticket resolution...
              </div>
            ) : (
              <form onSubmit={handleApproveToKb} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Article Title
                  </label>
                  <input
                    type="text"
                    value={kbTitle}
                    onChange={(e) => setKbTitle(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Knowledge Category
                  </label>
                  <select
                    value={kbCategory}
                    onChange={(e) =>
                      setKbCategory(e.target.value as KnowledgeCategory)
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {[
                      'Windows',
                      'macOS',
                      'Android & iOS',
                      'Hardware',
                      'Software',
                      'Network',
                      'Cybersecurity',
                    ].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Summary
                  </label>
                  <input
                    type="text"
                    value={kbSummary}
                    onChange={(e) => setKbSummary(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Verified Troubleshooting Content
                  </label>
                  <textarea
                    value={kbContent}
                    onChange={(e) => setKbContent(e.target.value)}
                    rows={8}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setKbModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingAction}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50"
                  >
                    {savingAction
                      ? 'Publishing & Indexing...'
                      : 'Approve & Index for RAG'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
