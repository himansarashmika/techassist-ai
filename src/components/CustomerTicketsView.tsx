import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldAlert,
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
import { buildNewTicketNotification, formatPriorityMeta } from '../lib/priorityUtils';
import { useLanguage } from '../context/LanguageContext';
import type { KnowledgeCategory } from '../data/seedKnowledgeBase';
import type {
  DeviceRecord,
  SupportTicketRecord,
  TechnicianStatus,
  TicketPriority,
  TicketStatus,
  TicketUpdateRecord,
} from '../types';

interface CustomerTicketsViewProps {
  userId: string;
  userName: string;
  tickets: SupportTicketRecord[];
  devices: DeviceRecord[];
  technicians: TechnicianStatus[];
  initialSelectedTicketId?: string | null;
}

const STATUS_FILTERS: Array<{ id: 'all' | TicketStatus; label: string }> = [
  { id: 'all', label: 'All Tickets' },
  { id: 'open', label: 'Open' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'waiting_customer', label: 'Waiting Customer' },
  { id: 'resolved', label: 'Resolved' },
];

const CATEGORIES: KnowledgeCategory[] = [
  'Windows',
  'macOS',
  'Android & iOS',
  'Hardware',
  'Software',
  'Network',
  'Cybersecurity',
];

export function formatTicketStatus(status: TicketStatus): {
  label: string;
  textClass: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'resolved':
      return {
        label: 'Resolved',
        textClass: 'text-emerald-700',
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
      };
    case 'in_progress':
      return {
        label: 'In Progress',
        textClass: 'text-blue-700',
        icon: <UserCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />,
      };
    case 'waiting_customer':
      return {
        label: 'Waiting Customer',
        textClass: 'text-amber-700',
        icon: <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
      };
    case 'open':
    default:
      return {
        label: 'Open Queue',
        textClass: 'text-amber-700',
        icon: <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
      };
  }
}

export function CustomerTicketsView({
  userId,
  userName,
  tickets,
  devices,
  technicians,
  initialSelectedTicketId,
}: CustomerTicketsViewProps) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<'all' | TicketStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedTicketId || tickets[0]?.id || null
  );
  const [updates, setUpdates] = useState<TicketUpdateRecord[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<KnowledgeCategory>('Windows');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [deviceId, setDeviceId] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (initialSelectedTicketId) {
      setSelectedId(initialSelectedTicketId);
    } else if (!selectedId && tickets.length > 0) {
      setSelectedId(tickets[0].id);
    }
  }, [initialSelectedTicketId, tickets, selectedId]);

  const selectedTicket = tickets.find((t) => t.id === selectedId) || null;

  useEffect(() => {
    if (!selectedTicket) {
      setUpdates([]);
      return;
    }
    const path = `tickets/${selectedTicket.id}/updates`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setUpdates(snap.docs.map((d) => d.data() as TicketUpdateRecord));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [selectedTicket?.id]);

  const filteredTickets = tickets.filter((t) => {
    if (filter !== 'all' && t.status !== filter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      return (
        t.subject.toLowerCase().includes(q) ||
        t.ticketNumber.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreateDirectTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    setCreating(true);
    try {
      const id = makeSafeId('tkt');
      const ticketNumber = `TA-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const device = devices.find((d) => d.id === deviceId);
      await setDoc(doc(db, 'tickets', id), {
        id,
        ticketNumber,
        customerId: userId,
        customerName: userName,
        deviceId: device?.id || '',
        deviceLabel: device ? `${device.name} (${device.osVersion})` : '',
        subject: subject.trim().slice(0, 200),
        description: description.trim().slice(0, 4000),
        category,
        priority,
        status: 'open',
        approvedForKb: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const notifId = makeSafeId('ntf');
      const notifContent = buildNewTicketNotification({
        ticketNumber,
        customerName: userName,
        priority,
        category,
        subject: subject.trim(),
        isEscalation: false,
      });
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientRole: 'technician',
        recipientUid: 'technician_pool',
        ticketId: id,
        title: notifContent.title,
        body: notifContent.body,
        read: false,
        createdAt: serverTimestamp(),
      });

      setNewModalOpen(false);
      setSubject('');
      setDescription('');
      setSelectedId(id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'tickets');
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim() || selectedTicket.status === 'resolved') return;
    setSendingReply(true);
    try {
      const updateId = makeSafeId('upd');
      await setDoc(doc(db, 'tickets', selectedTicket.id, 'updates', updateId), {
        id: updateId,
        ticketId: selectedTicket.id,
        authorId: userId,
        authorName: userName,
        authorRole: 'customer',
        message: replyText.trim().slice(0, 4000),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'tickets', selectedTicket.id), {
        updatedAt: serverTimestamp(),
      });
      setReplyText('');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `tickets/${selectedTicket.id}/updates`
      );
    } finally {
      setSendingReply(false);
    }
  };

  const onlineTechs = technicians.filter((t) => t.availability === 'available');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            {t.ticketsTitle}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t.ticketsSubtitle}
            {onlineTechs.length > 0 && (
              <span className="ml-2 text-emerald-700 font-medium">
                · {t.techOnline(onlineTechs.length)}
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setNewModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t.newTicket}
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {STATUS_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t.searchTickets}
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {filteredTickets.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            {t.noMatchingTickets}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {t.noMatchingTicketsDesc}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
            {filteredTickets.map((t) => {
              const st = formatTicketStatus(t.status);
              const isSelected = selectedTicket?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-4 transition-colors hover:bg-slate-50 ${
                    isSelected ? 'bg-blue-50/60' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                    <span className="font-mono tabular-nums font-medium text-slate-700">
                      {t.ticketNumber}
                    </span>
                    <span className={`inline-flex items-center gap-1 font-medium ${st.textClass}`}>
                      {st.icon}
                      {st.label}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 line-clamp-1">
                    {t.subject}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                        formatPriorityMeta(t.priority).badgeClass
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          formatPriorityMeta(t.priority).dotClass
                        }`}
                      />
                      {formatPriorityMeta(t.priority).label}
                    </span>
                    <span>{t.category}</span>
                    {t.assignedTechName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">Assigned: {t.assignedTechName}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            {selectedTicket ? (
              <>
                <div className="border-b border-slate-200 pb-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {selectedTicket.ticketNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedTicket.category}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                          formatPriorityMeta(selectedTicket.priority).badgeClass
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            formatPriorityMeta(selectedTicket.priority).dotClass
                          }`}
                        />
                        {formatPriorityMeta(selectedTicket.priority).label} priority
                      </span>
                    </div>
                    {(() => {
                      const st = formatTicketStatus(selectedTicket.status);
                      return (
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${st.textClass}`}>
                          {st.icon}
                          {st.label}
                        </span>
                      );
                    })()}
                  </div>

                  <h2 className="text-lg font-semibold text-slate-900">
                    {selectedTicket.subject}
                  </h2>

                  {selectedTicket.deviceLabel && (
                    <div className="text-xs text-slate-600">
                      Device: <span className="font-medium">{selectedTicket.deviceLabel}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-500">
                    Reported Description
                  </div>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {selectedTicket.description}
                  </p>
                </div>

                {selectedTicket.aiSummary && (
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-slate-700">
                      AI Handoff Diagnostic Summary
                    </div>
                    <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {selectedTicket.aiSummary}
                    </p>
                  </div>
                )}

                {selectedTicket.resolutionNotes && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-md p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-emerald-900">
                      Verified Technician Resolution
                    </div>
                    <p className="text-sm text-emerald-900 whitespace-pre-wrap leading-relaxed">
                      {selectedTicket.resolutionNotes}
                    </p>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-700">
                    Ticket Activity &amp; Messages
                  </div>
                  {updates.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Waiting for a technician to accept this request and post an update.
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                      {updates.map((upd) => (
                        <div
                          key={upd.id}
                          className={`p-3.5 rounded-md border text-sm ${
                            upd.authorRole === 'technician'
                              ? 'bg-blue-50/50 border-blue-200'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                            <span className="font-medium text-slate-800">
                              {upd.authorName} ·{' '}
                              {upd.authorRole === 'technician' ? 'Technician' : 'Customer'}
                            </span>
                            {upd.statusChange && (
                              <span className="font-mono text-slate-600">
                                {upd.statusChange}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-800 whitespace-pre-wrap">
                            {upd.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedTicket.status !== 'resolved' && (
                    <form onSubmit={handleSendReply} className="flex gap-2 pt-2">
                      <input
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={t.replyTechPlaceholder}
                        className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Send className="w-4 h-4" />
                        {t.send}
                      </button>
                    </form>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {newModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-semibold text-slate-900">
                Submit Support Ticket
              </h2>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateDirectTicket} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of the technical issue"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TicketPriority)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Affected Device
                </label>
                <select
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">No specific device</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.osVersion})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Problem Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder="Describe symptoms, error messages, and what changed recently..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setNewModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {creating ? 'Submitting...' : 'Submit Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
