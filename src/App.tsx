import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Laptop,
  LogOut,
  MessageSquare,
  ShieldCheck,
  Smartphone,
  Ticket,
  User,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { AuthProvider, useAuth } from './context/AuthContext';
import {
  LanguageProvider,
  LanguageToggle,
  useLanguage,
} from './context/LanguageContext';
import { CURATED_KNOWLEDGE_ARTICLES } from './data/seedKnowledgeBase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CustomerSupportChat } from './components/CustomerSupportChat';
import { DevicesManager } from './components/DevicesManager';
import { CustomerTicketsView } from './components/CustomerTicketsView';
import { TechnicianMobileView } from './components/TechnicianMobileView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  extractCustomerFromNotification,
  extractPriorityFromNotification,
  formatPriorityMeta,
  playAlertChime,
  showBrowserTicketNotification,
} from './lib/priorityUtils';
import type {
  ConversationRecord,
  DeviceRecord,
  KnowledgeArticleRecord,
  NotificationRecord,
  SupportTicketRecord,
  TechnicianStatus,
  TicketPriority,
} from './types';

type CustomerSection = 'chat' | 'devices' | 'tickets';

function toMillis(ts: { toMillis?: () => number } | undefined | null): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function TechAssistWorkspace() {
  const {
    user,
    profile,
    authReady,
    isTechnician,
    isAdmin,
    signInWithGoogle,
    signOut,
    updateProfileDetails,
    authError,
  } = useAuth();
  const { t } = useLanguage();

  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const isTechRoute = pathname.startsWith('/technician');

  const navigateTo = useCallback((nextPath: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [section, setSection] = useState<CustomerSection>('chat');
  const [preselectedDeviceId, setPreselectedDeviceId] = useState<string | null>(
    null
  );
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [focusedTechTicketId, setFocusedTechTicketId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const param = new URLSearchParams(window.location.search).get('ticket');
    return param || null;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; ticketId?: string } | null;
      if (data?.type === 'OPEN_TICKET') {
        if (data.ticketId) {
          setFocusedTechTicketId(data.ticketId);
        }
        navigateTo('/technician');
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [navigateTo]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('techassist_alert_sound') !== 'off';
  });
  const [liveAlertToast, setLiveAlertToast] = useState<{
    notifId: string;
    ticketId: string;
    customerName: string;
    priority: TicketPriority;
    title: string;
    body: string;
  } | null>(null);

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef<boolean>(false);
  const ticketsRef = useRef<SupportTicketRecord[]>([]);
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('techassist_alert_sound', soundEnabled ? 'on' : 'off');
    }
  }, [soundEnabled]);

  useEffect(() => {
    if (!liveAlertToast) return;
    const timer = window.setTimeout(() => {
      setLiveAlertToast((prev) =>
        prev?.notifId === liveAlertToast.notifId ? null : prev
      );
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [liveAlertToast]);

  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [firestoreArticles, setFirestoreArticles] = useState<
    KnowledgeArticleRecord[]
  >([]);
  const [technicians, setTechnicians] = useState<TechnicianStatus[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    ticketsRef.current = tickets;
  }, [tickets]);

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editOrg, setEditOrg] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const approvedArticles = useMemo(
    () => firestoreArticles.filter((art) => art.status === 'approved'),
    [firestoreArticles]
  );

  const syncKnowledgeBase = useCallback(
    async (articles: KnowledgeArticleRecord[]) => {
      try {
        await fetch('/api/rag/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            articles: articles.map((a) => ({
              id: a.id,
              title: a.title,
              category: a.category,
              summary: a.summary,
              content: a.content,
              sourceType: a.sourceType,
              status: a.status,
              approvedBy: a.approvedBy,
            })),
          }),
        });
      } catch {
        // Non-blocking background sync
      }
    },
    []
  );

  useEffect(() => {
    if (!authReady || !user) {
      setDevices([]);
      setConversations([]);
      setTickets([]);
      setFirestoreArticles([]);
      setTechnicians([]);
      setNotifications([]);
      setWorkspaceError(null);
      setLiveAlertToast(null);
      seenNotifIdsRef.current.clear();
      notifInitializedRef.current = false;
      return;
    }

    const uid = user.uid;
    const captureError = (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (wrapped) {
        setWorkspaceError(
          wrapped instanceof Error ? wrapped.message : 'Database sync error'
        );
      }
    };

    const unsubDevices = onSnapshot(
      query(collection(db, 'devices'), where('ownerId', '==', uid), limit(50)),
      (snap) => setDevices(snap.docs.map((d) => d.data() as DeviceRecord)),
      (err) => captureError(err, OperationType.LIST, 'devices')
    );

    const convQuery = isTechnician
      ? query(collection(db, 'conversations'), limit(40))
      : query(
          collection(db, 'conversations'),
          where('customerId', '==', uid),
          limit(40)
        );
    const unsubConvs = onSnapshot(
      convQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => d.data() as ConversationRecord)
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setConversations(docs);
      },
      (err) => captureError(err, OperationType.LIST, 'conversations')
    );

    const ticketQuery = isTechnician
      ? query(collection(db, 'tickets'), limit(50))
      : query(
          collection(db, 'tickets'),
          where('customerId', '==', uid),
          limit(50)
        );
    const unsubTickets = onSnapshot(
      ticketQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => d.data() as SupportTicketRecord)
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setTickets(docs);
      },
      (err) => captureError(err, OperationType.LIST, 'tickets')
    );

    const kbQuery = isTechnician
      ? query(collection(db, 'knowledge_articles'), limit(60))
      : query(
          collection(db, 'knowledge_articles'),
          where('status', '==', 'approved'),
          limit(60)
        );
    const unsubKb = onSnapshot(
      kbQuery,
      (snap) => {
        const docs = snap.docs.map((d) => d.data() as KnowledgeArticleRecord);
        setFirestoreArticles(docs);
        syncKnowledgeBase(docs);

        if (
          isTechnician &&
          typeof window !== 'undefined' &&
          !window.localStorage.getItem('techassist_curated_kb_v1')
        ) {
          window.localStorage.setItem('techassist_curated_kb_v1', '1');
          const existingIds = new Set(docs.map((d) => d.id));
          CURATED_KNOWLEDGE_ARTICLES.forEach((art) => {
            if (!existingIds.has(art.id)) {
              void setDoc(doc(db, 'knowledge_articles', art.id), {
                id: art.id,
                title: art.title,
                category: art.category,
                summary: art.summary,
                content: art.content,
                sourceType: art.sourceType,
                status: art.status,
                authorId: uid,
                approvedBy: art.approvedBy,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
          });
        }
      },
      (err) => captureError(err, OperationType.LIST, 'knowledge_articles')
    );

    const unsubTechs = onSnapshot(
      query(collection(db, 'technicians'), limit(20)),
      (snap) =>
        setTechnicians(snap.docs.map((d) => d.data() as TechnicianStatus)),
      (err) => captureError(err, OperationType.LIST, 'technicians')
    );

    const notifQuery = isTechnician
      ? query(
          collection(db, 'notifications'),
          where('recipientRole', '==', 'technician'),
          limit(50)
        )
      : query(
          collection(db, 'notifications'),
          where('recipientUid', '==', uid),
          limit(30)
        );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => d.data() as NotificationRecord)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setNotifications(docs);

        if (isTechnician) {
          if (!notifInitializedRef.current) {
            docs.forEach((d) => seenNotifIdsRef.current.add(d.id));
            notifInitializedRef.current = true;
          } else {
            const newlyArrived = docs.filter(
              (d) =>
                !d.read &&
                d.recipientRole === 'technician' &&
                !seenNotifIdsRef.current.has(d.id)
            );
            docs.forEach((d) => seenNotifIdsRef.current.add(d.id));

            if (newlyArrived.length > 0) {
              const latest = newlyArrived[0];
              const linked = ticketsRef.current.find((tk) => tk.id === latest.ticketId);
              const priority = extractPriorityFromNotification(latest, linked);
              const customerName = extractCustomerFromNotification(latest, linked);
              setLiveAlertToast({
                notifId: latest.id,
                ticketId: latest.ticketId,
                customerName,
                priority,
                title: linked?.subject || latest.title,
                body: latest.body,
              });
              if (soundEnabledRef.current) {
                playAlertChime(priority);
              }
              void showBrowserTicketNotification({
                title: `[${priority.toUpperCase()}] ${customerName} booked a ticket`,
                body: linked?.subject || latest.body,
                tag: latest.id,
                ticketId: latest.ticketId,
                priority,
                onClick: () => {
                  setFocusedTechTicketId(latest.ticketId);
                  navigateTo('/technician');
                },
              });
            }
          }
        }
      },
      (err) => captureError(err, OperationType.LIST, 'notifications')
    );

    return () => {
      unsubDevices();
      unsubConvs();
      unsubTickets();
      unsubKb();
      unsubTechs();
      unsubNotifs();
    };
  }, [authReady, user, isTechnician, syncKnowledgeBase, navigateTo]);

  const openProfileModal = () => {
    setEditName(profile?.displayName || user?.displayName || '');
    setEditOrg(profile?.organization || '');
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) return;
    setSavingProfile(true);
    try {
      await updateProfileDetails(editName, editOrg);
      setProfileModalOpen(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const myTickets = tickets.filter((t) => t.customerId === user?.uid);
  const myConversations = conversations.filter(
    (c) => c.customerId === user?.uid
  );
  const myTechRecord = technicians.find((t) => t.uid === user?.uid) || null;

  const renderLiveAlertToast = () => {
    if (!liveAlertToast) return null;
    const pr = formatPriorityMeta(liveAlertToast.priority);
    return (
      <div
        role="alert"
        aria-live="assertive"
        className={`fixed top-16 right-4 z-[60] max-w-sm w-[calc(100vw-2rem)] bg-white border border-slate-200 shadow-xl rounded-xl p-4 space-y-2.5 ${pr.rowAccentClass}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-slate-800 shrink-0" />
            <span className="text-xs font-semibold text-slate-900 truncate">
              {t.newTicketBooked}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${pr.badgeClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${pr.dotClass}`} />
              {pr.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLiveAlertToast(null)}
            className="text-slate-400 hover:text-slate-700 p-0.5 rounded shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-slate-900 line-clamp-1">
            {liveAlertToast.title}
          </div>
          <div className="text-xs text-slate-600">
            {t.bookedBy}:{' '}
            <span className="font-semibold text-slate-900">
              {liveAlertToast.customerName}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setLiveAlertToast(null)}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={() => {
              const targetId = liveAlertToast.ticketId;
              setLiveAlertToast(null);
              setFocusedTechTicketId(targetId);
              navigateTo('/technician');
            }}
            className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            {t.viewTicket}
          </button>
        </div>
      </div>
    );
  };

  // Dedicated Technician Mobile App Route (/technician)
  if (isTechRoute) {
    return (
      <>
        {!authReady ? (
          <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center p-6">
            <p className="text-sm text-slate-300">
              Starting TechAssist Technician App...
            </p>
          </div>
        ) : !user ? (
          <div className="min-h-screen bg-slate-50 flex flex-col">
            <header className="bg-slate-900 text-white px-4 h-14 flex items-center justify-between gap-2">
              <div className="text-sm font-semibold tracking-tight truncate">
                {t.techBrand}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <LanguageToggle variant="dark" />
                <PWAInstallButton showManualGuide variant="dark" />
              </div>
            </header>

            <main className="flex-1 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-md w-full space-y-5">
                <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-xl font-semibold text-slate-900">
                    Technician Mobile App Sign-In
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Sign in with your verified technician Google account to manage escalated tickets, inspect AI transcripts and screenshots, and approve Knowledge Base solutions.
                  </p>
                </div>

                {authError && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                    {authError}
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    className="w-full min-h-[48px] px-4 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors"
                  >
                    {t.signInGoogle}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('/')}
                    className="w-full min-h-[44px] px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors"
                  >
                    {t.customerPortalBtn}
                  </button>
                </div>
              </div>
            </main>
          </div>
        ) : (
          <TechnicianMobileView
            userId={user.uid}
            userName={profile?.displayName || user.displayName || 'Technician'}
            userEmail={user.email || ''}
            isTechnician={isTechnician}
            isAdmin={isAdmin}
            tickets={tickets}
            conversations={conversations}
            notifications={notifications}
            technicianRecord={myTechRecord}
            approvedArticles={approvedArticles}
            onSyncKnowledgeBase={syncKnowledgeBase}
            onNavigateToPortal={() => navigateTo('/')}
            onSignOut={signOut}
            focusedTicketId={focusedTechTicketId}
            onClearFocusedTicket={() => setFocusedTechTicketId(null)}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((prev) => !prev)}
          />
        )}
        {renderLiveAlertToast()}
        <OfflineIndicator />
      </>
    );
  }

  // Customer Web Portal Route (/)
  const customerNavItems: Array<{ id: CustomerSection; label: string }> = [
    { id: 'chat', label: t.navChat },
    { id: 'devices', label: t.navDevices },
    { id: 'tickets', label: t.navTickets },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-[1400px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setSection('chat')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
          >
            TechAssist AI
          </button>

          {user ? (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
              {customerNavItems.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-blue-600 text-slate-900 font-semibold'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          ) : (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <a
                href="#capabilities"
                className="hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Capabilities
              </a>
              <a
                href="#rag-pipeline"
                className="hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                RAG Pipeline
              </a>
              <a
                href="#architecture"
                className="hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Architecture
              </a>
            </nav>
          )}

          <div className="shrink-0 flex items-center gap-2.5">
            <LanguageToggle variant="light" />
            {user ? (
              <button
                type="button"
                onClick={openProfileModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5" />
                {profile?.displayName || user.displayName || t.account}
              </button>
            ) : (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                {t.signInGoogle}
              </button>
            )}
          </div>
        </div>
      </header>

      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <p className="text-sm text-slate-600">Initializing customer portal...</p>
        </main>
      ) : !user ? (
        <main className="flex-1 max-w-[1200px] mx-auto w-full px-6 py-14 space-y-16">
          <section className="bg-white border border-slate-200 rounded-lg p-8 md:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-5">
              <div className="text-xs font-medium text-blue-700">
                {t.customerSupportBadge}
              </div>
              <h1 className="text-3xl md:text-4xl font-bold text-slate-900 tracking-tight text-balance">
                {t.heroTitle}
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                {t.heroDesc}
              </p>

              {authError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5">
                  {authError}
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  className="px-5 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap"
                >
                  {t.signInGoogle}
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="text-xs font-semibold text-slate-900">
                {t.supportWorkflow}
              </div>
              <ol className="space-y-3 text-sm text-slate-700">
                <li className="flex gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    01
                  </span>
                  <span>{t.workflow1}</span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    02
                  </span>
                  <span>{t.workflow2}</span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                    03
                  </span>
                  <span>{t.workflow3}</span>
                </li>
              </ol>
            </div>
          </section>

          <section
            id="capabilities"
            className="grid grid-cols-1 md:grid-cols-3 gap-6"
          >
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2.5">
              <MessageSquare className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Multimodal Support Chat
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Troubleshoot OS, software, hardware, and network errors with device-aware context and screenshot inspection.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2.5">
              <Ticket className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Human Technician Escalation
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Unresolved sessions automatically create prioritized support tickets with full transcripts sent to our support team.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2.5">
              <Laptop className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">
                My Devices Registry
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Register your Windows, macOS, mobile, and network devices so every support session includes accurate OS and hardware context.
              </p>
            </div>
          </section>

          <section
            id="rag-pipeline"
            className="bg-white border border-slate-200 rounded-lg p-8 space-y-6"
          >
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-slate-900">
                RAG &amp; Escalation Architecture
              </h2>
              <p className="text-sm text-slate-600">
                Every customer question moves through vector retrieval, grounded generation, confidence gating, and human support review.
              </p>
            </div>
            <div
              id="architecture"
              className="grid grid-cols-1 md:grid-cols-4 gap-4"
            >
              {[
                {
                  step: '01. Chunk & Embed',
                  detail:
                    'Verified guides are segmented into chunks and vectorized via Gemini Embeddings.',
                },
                {
                  step: '02. Similarity Search',
                  detail:
                    'Customer queries rank top-K matching technical documentation chunks.',
                },
                {
                  step: '03. Grounded Response',
                  detail:
                    'Gemini generates numbered troubleshooting steps with explicit citations.',
                },
                {
                  step: '04. Support Loop',
                  detail:
                    'Unresolved problems escalate directly to a human specialist for assistance.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5"
                >
                  <div className="text-sm font-semibold text-slate-900">
                    {item.step}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </main>
      ) : (
        <div className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
          {workspaceError && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-md px-4 py-2.5 text-xs flex items-center justify-between">
              <span className="break-all">{workspaceError}</span>
              <button
                type="button"
                onClick={() => setWorkspaceError(null)}
                className="ml-3 text-red-600 hover:text-red-900 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
            {customerNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  section === item.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <aside className="hidden xl:block xl:col-span-2 bg-white border border-slate-200 rounded-lg p-3 space-y-4">
              <div className="px-2 pt-1">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {profile?.displayName || user.displayName}
                </div>
                <div className="text-[11px] text-slate-500">
                  {t.customerPortalLabel}
                </div>
              </div>

              <div className="space-y-1 border-t border-slate-200 pt-3">
                {[
                  {
                    id: 'chat' as const,
                    label: t.navChat,
                    icon: MessageSquare,
                    count: myConversations.length,
                  },
                  {
                    id: 'devices' as const,
                    label: t.navDevices,
                    icon: Laptop,
                    count: devices.length,
                  },
                  {
                    id: 'tickets' as const,
                    label: t.navSupportTickets,
                    icon: Ticket,
                    count: myTickets.length,
                  },
                ].map((nav) => {
                  const Icon = nav.icon;
                  const active = section === nav.id;
                  return (
                    <button
                      key={nav.id}
                      type="button"
                      onClick={() => setSection(nav.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors ${
                        active
                          ? 'bg-blue-50 text-blue-700 font-semibold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        {nav.label}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {nav.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-slate-200 pt-3 px-2 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{t.cloudSyncActive}</span>
                </div>

                <button
                  type="button"
                  onClick={signOut}
                  className="w-full inline-flex items-center gap-2 py-1.5 text-xs font-medium text-slate-600 hover:text-red-600 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {t.signOut}
                </button>
              </div>
            </aside>

            <main className="xl:col-span-10 min-w-0">
              {section === 'chat' && (
                <CustomerSupportChat
                  userId={user.uid}
                  userName={
                    profile?.displayName || user.displayName || 'Customer'
                  }
                  devices={devices}
                  conversations={myConversations}
                  approvedArticles={approvedArticles}
                  technicians={technicians}
                  preselectedDeviceId={preselectedDeviceId}
                  onEscalatedToTicket={(ticketId) => {
                    setSelectedTicketId(ticketId);
                    setSection('tickets');
                  }}
                />
              )}

              {section === 'devices' && (
                <DevicesManager
                  userId={user.uid}
                  devices={devices}
                  onStartChatWithDevice={(device) => {
                    setPreselectedDeviceId(device.id);
                    setSection('chat');
                  }}
                />
              )}

              {section === 'tickets' && (
                <CustomerTicketsView
                  userId={user.uid}
                  userName={
                    profile?.displayName || user.displayName || 'Customer'
                  }
                  tickets={myTickets}
                  devices={devices}
                  technicians={technicians}
                  initialSelectedTicketId={selectedTicketId}
                />
              )}
            </main>
          </div>
        </div>
      )}

      {profileModalOpen && user && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-semibold text-slate-900">
                User Profile
              </h2>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  type="text"
                  value={user.email || ''}
                  disabled
                  className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-500 border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Organization / Department
                </label>
                <input
                  type="text"
                  value={editOrg}
                  onChange={(e) => setEditOrg(e.target.value)}
                  placeholder="Optional department or organization"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setProfileModalOpen(false);
                    signOut();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(false)}
                    className="px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                  >
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <TechAssistWorkspace />
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
