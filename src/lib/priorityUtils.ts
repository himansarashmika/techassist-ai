import type { NotificationRecord, SupportTicketRecord, TicketPriority } from '../types';

export const PRIORITY_WEIGHT: Record<TicketPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export interface PriorityMeta {
  priority: TicketPriority;
  label: string;
  labelSi: string;
  badgeClass: string;
  dotClass: string;
  rowAccentClass: string;
}

export function formatPriorityMeta(priority?: TicketPriority | string): PriorityMeta {
  switch (priority) {
    case 'urgent':
      return {
        priority: 'urgent',
        label: 'Urgent',
        labelSi: 'හදිසි',
        badgeClass: 'bg-red-100 text-red-800 border border-red-200',
        dotClass: 'bg-red-600',
        rowAccentClass: 'border-l-4 border-l-red-600',
      };
    case 'high':
      return {
        priority: 'high',
        label: 'High',
        labelSi: 'ඉහළ',
        badgeClass: 'bg-orange-100 text-orange-800 border border-orange-200',
        dotClass: 'bg-orange-500',
        rowAccentClass: 'border-l-4 border-l-orange-500',
      };
    case 'low':
      return {
        priority: 'low',
        label: 'Low',
        labelSi: 'අඩු',
        badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
        dotClass: 'bg-slate-400',
        rowAccentClass: 'border-l-4 border-l-slate-300',
      };
    case 'medium':
    default:
      return {
        priority: 'medium',
        label: 'Medium',
        labelSi: 'මධ්‍යම',
        badgeClass: 'bg-blue-100 text-blue-800 border border-blue-200',
        dotClass: 'bg-blue-500',
        rowAccentClass: 'border-l-4 border-l-blue-500',
      };
  }
}

export function extractPriorityFromNotification(
  notif: NotificationRecord,
  linkedTicket?: SupportTicketRecord
): TicketPriority {
  if (linkedTicket?.priority) return linkedTicket.priority;
  const combined = `${notif.title} ${notif.body}`.toLowerCase();
  if (combined.includes('[urgent]') || combined.includes('priority: urgent')) {
    return 'urgent';
  }
  if (combined.includes('[high]') || combined.includes('priority: high')) {
    return 'high';
  }
  if (combined.includes('[low]') || combined.includes('priority: low')) {
    return 'low';
  }
  return 'medium';
}

export function extractCustomerFromNotification(
  notif: NotificationRecord,
  linkedTicket?: SupportTicketRecord
): string {
  if (linkedTicket?.customerName) return linkedTicket.customerName;
  const bodyMatch = notif.body.match(/Customer:\s*([^|]+)/i);
  if (bodyMatch?.[1]?.trim()) return bodyMatch[1].trim();
  const titleDash = notif.title.split('—')[1]?.trim();
  if (titleDash) return titleDash;
  const submittedMatch = notif.body.match(/^(.+?)\s+(submitted|escalated)\b/i);
  if (submittedMatch?.[1]?.trim()) return submittedMatch[1].trim();
  return 'Customer';
}

export function formatRelativeTime(
  ts: { toMillis?: () => number } | undefined | null
): string {
  if (!ts || typeof ts.toMillis !== 'function') return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts.toMillis()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function buildNewTicketNotification(params: {
  ticketNumber: string;
  customerName: string;
  priority: TicketPriority;
  category: string;
  subject: string;
  isEscalation?: boolean;
}): { title: string; body: string } {
  const safeCustomer = params.customerName.trim() || 'Customer';
  const safeSubject = params.subject.trim() || 'Technical support request';
  const priorityTag = params.priority.toUpperCase();
  const kind = params.isEscalation ? 'Escalated Ticket' : 'New Ticket';
  const title = `[${priorityTag}] ${kind} ${params.ticketNumber} — ${safeCustomer}`.slice(0, 160);
  const body = `Customer: ${safeCustomer} | Priority: ${priorityTag} | Category: ${params.category} | Issue: ${safeSubject}`.slice(
    0,
    400
  );
  return { title, body };
}

export function playAlertChime(priority: TicketPriority): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = priority === 'urgent' ? [880, 1175, 880] : priority === 'high' ? [740, 988] : [660];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.13);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore audio errors when autoplay is blocked
  }
}

export async function showBrowserTicketNotification(params: {
  title: string;
  body: string;
  tag: string;
  ticketId?: string;
  priority?: TicketPriority;
  onClick?: () => void;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const priority = params.priority || 'medium';
  const targetUrl = params.ticketId
    ? `/technician?ticket=${encodeURIComponent(params.ticketId)}`
    : '/technician';

  // Prefer Service Worker showNotification() — required for Android Chrome,
  // installed PWAs, and OS notification bar delivery with vibration & actions.
  if ('serviceWorker' in navigator) {
    try {
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
      ]);
      if (registration && 'showNotification' in registration) {
        const swOptions: NotificationOptions & {
          renotify?: boolean;
          vibrate?: number[];
          actions?: Array<{ action: string; title: string }>;
        } = {
          body: params.body,
          tag: params.tag,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          renotify: true,
          requireInteraction: priority === 'urgent' || priority === 'high',
          vibrate:
            priority === 'urgent'
              ? [250, 100, 250, 100, 350]
              : priority === 'high'
              ? [200, 100, 200]
              : [120],
          data: {
            ticketId: params.ticketId || '',
            priority,
            url: targetUrl,
          },
          actions: [{ action: 'open', title: 'View Ticket' }],
        };
        await registration.showNotification(params.title, swOptions);
        return true;
      }
    } catch {
      // Fall through to standard Notification API on desktop
    }
  }

  try {
    const n = new Notification(params.title, {
      body: params.body,
      tag: params.tag,
      icon: '/pwa-192x192.png',
      requireInteraction: priority === 'urgent' || priority === 'high',
    });
    n.onclick = () => {
      window.focus();
      params.onClick?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
