import React, { createContext, useContext, useEffect, useState } from 'react';
import { Languages } from 'lucide-react';

export type AppLanguage = 'en' | 'si';

const STORAGE_KEY = 'techassist_lang';

const TRANSLATIONS = {
  en: {
    brand: 'TechAssist AI',
    techBrand: 'TechAssist Technician',
    signInGoogle: 'Sign In with Google',
    signOut: 'Sign Out',
    account: 'Account',
    customerPortalLabel: 'Customer Web Portal',
    customerSupportBadge: 'Customer Technical Support Portal',
    heroTitle:
      'AI troubleshooting grounded in verified documentation, with human technician escalation.',
    heroDesc:
      'Register your devices, ask technical questions in English or Sinhala, upload error screenshots for instant RAG guidance, and escalate unresolved issues directly to a support technician.',
    techMobileLink: 'Technician Mobile App',
    supportWorkflow: 'Support Workflow',
    workflow1: 'Register your Windows, macOS, mobile, or network devices.',
    workflow2:
      'Submit questions (in English or සිංහල) or upload screenshots for AI troubleshooting.',
    workflow3:
      'Escalate unresolved issues to a live technician and track ticket replies.',
    navChat: 'Support Chat',
    navDevices: 'My Devices',
    navTickets: 'Tickets',
    navSupportTickets: 'Support Tickets',
    cloudSyncActive: 'Cloud Sync Active',
    // Chat
    conversations: 'Conversations',
    newChat: 'New Chat',
    noConversations:
      'No troubleshooting sessions yet. Submit a question to start.',
    generalQuestion: 'General Technical Question',
    techOnline: (count: number) =>
      count > 0 ? `${count} technician online` : 'Technicians offline',
    escalateToTech: 'Escalate to Technician',
    creatingTicket: 'Creating Ticket...',
    escalatedQueue: 'Escalated to Human Queue',
    chatWelcomeTitle: 'Technical Support Assistant',
    chatWelcomeDesc:
      'Select a registered device above, describe your technical problem in English or සිංහල (Sinhala / Singlish), or attach a screenshot, PDF, or log file.',
    retrievedSources: 'Retrieved Knowledge Sources',
    humanTechRecommended: 'Human Technician Recommended',
    escalateNow: 'Escalate Now',
    wasHelpful: 'Was this solution helpful?',
    resolvedBtn: 'Resolved',
    unresolvedBtn: 'Unresolved',
    analyzingMsg: 'Analyzing your issue and preparing troubleshooting steps...',
    chatPlaceholder:
      'Describe your issue in English or සිංහල (e.g., WhatsApp ban, slow phone)...',
    askAi: 'Ask AI',
    // Devices
    devicesTitle: 'Registered Devices',
    devicesSubtitle:
      'Hardware and operating system context automatically informs AI troubleshooting and technician tickets.',
    registerDevice: 'Register Device',
    noDevicesTitle: 'No registered devices yet',
    noDevicesDesc:
      'Add your computer, smartphone, or router so TechAssist AI tailors diagnostic steps to your exact OS and hardware.',
    registerFirstDevice: 'Register First Device',
    troubleshoot: 'Troubleshoot',
    // Tickets
    ticketsTitle: 'Support Tickets',
    ticketsSubtitle:
      'Track escalated AI troubleshooting sessions, direct human requests, and technician responses.',
    newTicket: 'New Support Ticket',
    searchTickets: 'Search ticket ID or subject...',
    noMatchingTickets: 'No matching support tickets',
    noMatchingTicketsDesc:
      'Escalate an unresolved AI conversation or submit a new direct ticket to reach a human technician.',
    replyTechPlaceholder: 'Reply to technician with additional details...',
    send: 'Send',
    // Technician
    techQueue: 'Queue',
    techAlerts: 'Alerts',
    techUnresolved: 'Unresolved',
    techKb: 'KB',
    techStats: 'Stats',
    customerPortalBtn: 'Customer Portal',
    syncingCuratedKb: 'Syncing verified official & Reddit solutions...',
    enableAlerts: 'Enable Alerts',
    alertsOn: 'Alerts On',
    alertsBlocked: 'Alerts Blocked',
    markAllRead: 'Mark All Read',
    soundOn: 'Sound On',
    soundMuted: 'Muted',
    bookedBy: 'Booked by',
    newTicketBooked: 'New Ticket Booked',
    viewTicket: 'View Ticket',
    allPriorities: 'All',
    sortPriority: 'Highest Priority',
    sortNewest: 'Newest First',
    unreadAlertsLabel: (count: number) => `${count} unread`,
    noAlertsForFilter: 'No ticket notifications match this priority filter.',
    priorityLabel: 'Priority',
    testAlert: 'Test Bar Alert',
    testAlertSent: 'Test notification sent to your device notification bar.',
    bgAlertHint:
      'Alerts appear in your phone/PC notification bar while this app is open or minimized.',
    bgAlertHintBlocked:
      'Notifications are blocked in your browser/phone settings. Allow notifications for this site to see alerts in the notification bar.',
  },
  si: {
    brand: 'TechAssist AI',
    techBrand: 'TechAssist කාර්මික ඇප්',
    signInGoogle: 'Google මඟින් පිවිසෙන්න',
    signOut: 'පිටවන්න',
    account: 'ගිණුම',
    customerPortalLabel: 'පාරිභෝගික වෙබ් ද්වාරය',
    customerSupportBadge: 'පාරිභෝගික තාක්ෂණික සහාය ද්වාරය',
    heroTitle:
      'තහවුරු කළ තාක්ෂණික දැනුම මත පදනම් වූ AI සහාය සහ මානව කාර්මික සහාය.',
    heroDesc:
      'ඔබගේ උපාංග ලියාපදිංචි කරන්න, සිංහලෙන් හෝ ඉංග්‍රීසියෙන් ගැටලු විමසන්න, screenshot යොමු කර ක්ෂණික RAG විසඳුම් ලබාගන්න, හෝ කාර්මික නිලධාරියෙකුට යොමු කරන්න.',
    techMobileLink: 'කාර්මික ජංගම යෙදුම (Technician App)',
    supportWorkflow: 'සේවා ක්‍රියාවලිය',
    workflow1:
      'ඔබගේ Windows, macOS, ජංගම දුරකථන හෝ ජාල උපාංග ලියාපදිංචි කරන්න.',
    workflow2:
      'සිංහලෙන් හෝ ඉංග්‍රීසියෙන් ගැටලුව විස්තර කරන්න, නැතහොත් screenshot එකක් අමුණන්න.',
    workflow3:
      'විසඳාගත නොහැකි ගැටලු සෘජුවම කාර්මික නිලධාරියෙකුට යොමු කර ප්‍රතිචාර බලන්න.',
    navChat: 'AI සහාය චැට්',
    navDevices: 'මගේ උපාංග',
    navTickets: 'ටිකට් පත්',
    navSupportTickets: 'සහාය ටිකට් පත්',
    cloudSyncActive: 'Cloud සමමුහුර්තකරණය සක්‍රියයි',
    // Chat
    conversations: 'සංවාද',
    newChat: 'නව සංවාදයක්',
    noConversations: 'තවමත් සංවාද නොමැත. ආරම්භ කිරීමට ගැටලුවක් විමසන්න.',
    generalQuestion: 'සාමාන්‍ය තාක්ෂණික ගැටලුවක්',
    techOnline: (count: number) =>
      count > 0 ? `කාර්මික නිලධාරීන් ${count} සබැඳිව ඇත` : 'කාර්මික නිලධාරීන් නොබැඳියි',
    escalateToTech: 'කාර්මිකයෙකුට යොමු කරන්න',
    creatingTicket: 'ටිකට් පත සාදමින්...',
    escalatedQueue: 'කාර්මික පෝලිමට යොමු කෙරිණි',
    chatWelcomeTitle: 'තාක්ෂණික සහාය AI සහකරු',
    chatWelcomeDesc:
      'ඉහතින් උපාංගය තෝරා, සිංහලෙන්, Singlish වලින් හෝ ඉංග්‍රීසියෙන් ඔබගේ ගැටලුව යොමු කරන්න. Screenshot, PDF හෝ log ගොනුද අමුණා එවිය හැක.',
    retrievedSources: 'භාවිතා කළ තහවුරු කළ මූලාශ්‍ර',
    humanTechRecommended: 'මානව කාර්මික සහාය නිර්දේශිතයි',
    escalateNow: 'දැන්ම යොමු කරන්න',
    wasHelpful: 'මෙම විසඳුම උපකාරී වූවාද?',
    resolvedBtn: 'විසඳුනා',
    unresolvedBtn: 'විසඳුනේ නැත',
    analyzingMsg: 'ඔබගේ ගැටලුව පරීක්ෂා කර විසඳුම් පියවර සකසමින් පවතී...',
    chatPlaceholder:
      'ඔබගේ ගැටලුව සිංහලෙන් හෝ ඉංග්‍රීසියෙන් ලියන්න (උදා: WhatsApp ban වෙලා, phone slow)...',
    askAi: 'AI වෙත යොමු කරන්න',
    // Devices
    devicesTitle: 'ලියාපදිංචි කළ උපාංග',
    devicesSubtitle:
      'ඔබගේ උපාංගයේ OS සහ දෘඩාංග තොරතුරු AI විසඳුම් සඳහා ස්වයංක්‍රීයව භාවිතා වේ.',
    registerDevice: 'උපාංගයක් එක් කරන්න',
    noDevicesTitle: 'තවමත් උපාංග ලියාපදිංචි කර නොමැත',
    noDevicesDesc:
      'නිවැරදි OS පියවර ලබාගැනීමට ඔබගේ පරිගණකය, දුරකථනය හෝ රවුටරය එක් කරන්න.',
    registerFirstDevice: 'පළමු උපාංගය එක් කරන්න',
    troubleshoot: 'ගැටලු විසඳන්න',
    // Tickets
    ticketsTitle: 'සහාය ටිකට් පත්',
    ticketsSubtitle:
      'කාර්මික නිලධාරීන් වෙත යොමු කළ ගැටලු සහ ඔවුන්ගේ පිළිතුරු මෙහිදී බලන්න.',
    newTicket: 'නව ටිකට් පතක්',
    searchTickets: 'ටිකට් අංකය හෝ විෂය සොයන්න...',
    noMatchingTickets: 'ගැලපෙන ටිකට් පත් නොමැත',
    noMatchingTicketsDesc:
      'AI සංවාදයක් කාර්මිකයෙකුට යොමු කරන්න හෝ නව ටිකට් පතක් යොමු කරන්න.',
    replyTechPlaceholder: 'කාර්මික නිලධාරියාට අමතර විස්තර යවන්න...',
    send: 'යවන්න',
    // Technician
    techQueue: 'පෝලිම',
    techAlerts: 'දැනුම්දීම්',
    techUnresolved: 'නොවිසඳුණු',
    techKb: 'දැනුම් පද්ධතිය',
    techStats: 'සංඛ්‍යාලේඛන',
    customerPortalBtn: 'පාරිභෝගික ද්වාරය',
    syncingCuratedKb: 'නිල හා Reddit විසඳුම් සමමුහුර්ත වෙමින් පවතී...',
    enableAlerts: 'දැනුම්දීම් සක්‍රිය කරන්න',
    alertsOn: 'දැනුම්දීම් සක්‍රියයි',
    alertsBlocked: 'දැනුම්දීම් අවහිරයි',
    markAllRead: 'සියල්ල කියවූ ලෙස',
    soundOn: 'ශබ්දය සක්‍රියයි',
    soundMuted: 'නිහඬයි',
    bookedBy: 'වෙන් කළේ',
    newTicketBooked: 'නව ටිකට් පතක් වෙන් කරන ලදී',
    viewTicket: 'ටිකට් පත බලන්න',
    allPriorities: 'සියල්ල',
    sortPriority: 'ඉහළම ප්‍රමුඛතාවය',
    sortNewest: 'නවතම ඒවා පළමුව',
    unreadAlertsLabel: (count: number) => `නොකියවූ ${count}`,
    noAlertsForFilter: 'මෙම ප්‍රමුඛතාවයට ගැලපෙන දැනුම්දීම් නොමැත.',
    priorityLabel: 'ප්‍රමුඛතාවය',
    testAlert: 'පරීක්ෂා කරන්න',
    testAlertSent: 'පරීක්ෂණ දැනුම්දීම ඔබගේ දුරකථන/පරිගණක notification bar වෙත යවන ලදී.',
    bgAlertHint:
      'මෙම යෙදුම විවෘතව හෝ පසුබිමේ (minimized) ඇති විට notification bar හි දැනුම්දීම් පෙන්වයි.',
    bgAlertHintBlocked:
      'ඔබගේ browser/දුරකථන settings වල දැනුම්දීම් අවහිර කර ඇත. Notification bar හි දැනුම්දීම් ලබාගැනීමට Allow කරන්න.',
  },
} as const;

export type TranslationDict = (typeof TRANSLATIONS)[AppLanguage];

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  toggleLang: () => void;
  t: TranslationDict;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'si' ? 'si' : 'en';
  });

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, next);
    }
  };

  const toggleLang = () => {
    setLang(lang === 'en' ? 'si' : 'en');
  };

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'si' ? 'si' : 'en';
    }
  }, [lang]);

  return (
    <LanguageContext.Provider
      value={{ lang, setLang, toggleLang, t: TRANSLATIONS[lang] }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}

export function LanguageToggle({
  variant = 'light',
}: {
  variant?: 'light' | 'dark';
}) {
  const { lang, toggleLang } = useLanguage();
  const baseClass =
    variant === 'dark'
      ? 'inline-flex items-center gap-1.5 min-h-[44px] lg:min-h-[36px] px-2.5 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0';

  return (
    <button
      type="button"
      onClick={toggleLang}
      title={lang === 'en' ? 'Switch to සිංහල (Sinhala)' : 'Switch to English'}
      className={baseClass}
    >
      <Languages className="w-3.5 h-3.5 shrink-0" />
      <span>{lang === 'en' ? 'සිංහල' : 'English'}</span>
    </button>
  );
}
