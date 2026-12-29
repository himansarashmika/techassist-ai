export type KnowledgeCategory =
  | 'Windows'
  | 'macOS'
  | 'Android & iOS'
  | 'Hardware'
  | 'Software'
  | 'Network'
  | 'Cybersecurity';

export interface CuratedKnowledgeArticle {
  id: string;
  title: string;
  category: KnowledgeCategory;
  summary: string;
  content: string;
  sourceType: 'seed';
  status: 'approved';
  approvedBy: string;
}

export const CURATED_KNOWLEDGE_ARTICLES: CuratedKnowledgeArticle[] = [
  {
    id: 'kb_whatsapp_not_working',
    title: 'WhatsApp Not Working: Connection, Crashing & Verification Fixes (Official + Reddit)',
    category: 'Android & iOS',
    summary:
      'Official WhatsApp Help Center and Reddit r/whatsapp troubleshooting steps for connection issues, stuck messages, crashes, notifications, and SMS verification failures.',
    sourceType: 'seed',
    status: 'approved',
    approvedBy: 'Official WhatsApp Help & r/whatsapp',
    content: `Symptoms: WhatsApp stuck on "Connecting...", messages showing single grey tick, app crashing on launch, delayed notifications, or verification SMS not arriving (WhatsApp වැඩ කරන්නේ නැහැ / whatsapp wada karanne na / whatsapp connect wenne na).

1. Official WhatsApp Help Center Checks (faq.whatsapp.com):
- Verify Network Connectivity: Switch between Wi-Fi and Mobile Data. Toggle Airplane Mode ON for 15 seconds, then OFF to reset cellular routing.
- Official App Only: Uninstall any unofficial third-party WhatsApp builds (e.g., GB WhatsApp, WhatsApp Plus, FM WhatsApp) and install the official app from Google Play Store or Apple App Store.
- Update & Restart: Update WhatsApp and OS (Android/iOS) to the latest version, then restart the phone.
- Date & Time Sync: Set Settings -> System -> Date & Time to "Automatic / Network-provided time". Incorrect device clocks break WhatsApp TLS/server handshakes.
- Android Cache & Permissions: Go to Settings -> Apps -> WhatsApp -> Storage -> tap "Clear Cache" (do NOT tap Clear Data unless you have a Google Drive backup). Ensure Background Data, Unrestricted Battery, and Notifications are enabled.
- Check Global Outages: If neither Wi-Fi nor mobile data loads messages across multiple devices, check Meta/WhatsApp status before reinstalling.

2. Reddit r/whatsapp Community-Verified Fixes:
- Fix "Connecting..." on Wi-Fi: Disable any active VPN, AdGuard, or Private DNS temporarily, or switch router/phone DNS to 1.1.1.1 or 8.8.8.8. Several ISPs throttle WhatsApp IPv6 routes—switching to mobile data or disabling IPv6 on Wi-Fi resolves stuck downloads.
- Verification Code Not Arriving: Wait for the full SMS timer to expire instead of tapping Resend repeatedly (which triggers a 1–12 hour cooldown). Switch from Wi-Fi to cellular data and tap "Call me" to receive the 6-digit code via automated voice call.
- Fix App Crashes After Update: Force Stop WhatsApp, clear app cache, free up at least 2 GB of internal storage, and reboot the device.`,
  },
  {
    id: 'kb_whatsapp_banned',
    title: 'WhatsApp Account Banned ("This account can\'t use WhatsApp") Appeal & Recovery (Official + Reddit)',
    category: 'Android & iOS',
    summary:
      'Official WhatsApp ban review workflow and Reddit r/whatsapp fixes for temporary bans, permanent restrictions, "Couldn\'t submit your request" errors, and ban loops.',
    sourceType: 'seed',
    status: 'approved',
    approvedBy: 'Official WhatsApp Help & r/whatsapp',
    content: `Symptoms: "This account can't use WhatsApp", "This phone number is banned", temporary countdown timer suspension, or ban loop after recovery (WhatsApp ගිණුම ban වෙලා / WhatsApp තහනම් කරලා / whatsapp ban wela / account banned).

1. Official WhatsApp Ban Review Process (faq.whatsapp.com):
- Temporary Ban (Countdown Timer): Usually triggered by unofficial apps (WhatsApp Plus / GB WhatsApp) or automated scraping. Back up local chats if accessible, uninstall the unofficial mod immediately, install official WhatsApp, and wait for the timer to expire.
- In-App Review ("This account can't use WhatsApp"):
  1) Open the official WhatsApp app and enter your phone number.
  2) Tap "Request review".
  3) Enter the 6-digit SMS registration code if prompted and submit your review request.
  4) Reviews typically complete within 24 hours; WhatsApp sends the decision inside the app.
- Warning: NEVER pay third-party "unban services"—only WhatsApp Support can reverse a ban. If no "Request review" button appears, WhatsApp considers the ban final.

2. Reddit r/whatsapp Community Solutions & Workarounds:
- Recommended Polite Appeal Message (for Support Web Form / Review Notes):
  "Hello WhatsApp Support Team, my personal WhatsApp account was restricted unexpectedly. I do not send spam, bulk messages, or use unofficial apps, and I comply with WhatsApp Terms of Service. Please perform a manual review and restore my account."
- Fix "Couldn't submit your request" Error: Switch from Wi-Fi to Mobile Data (or vice versa), Force Stop WhatsApp, clear app cache, or reinstall the official Play Store/App Store build before retrying. If the in-app button still fails, submit an appeal via the official WhatsApp Contact web page (whatsapp.com/contact).
- Stop Repeat "Ban Loops" After Unbanning: Immediately after recovery, clear old app cache, link a verified email under Settings -> Account -> Email Address, and avoid forwarding messages/links to many unsaved contacts or adding strangers to groups for at least 7 days.
- Permanent Unrecoverable Bans: Permanently banned numbers are generally recycled/cleared by Meta systems after roughly 60 days of inactivity.`,
  },
  {
    id: 'kb_phone_speedup_tricks',
    title: 'Phone Speedup Tricks: Android & iPhone Performance Optimization (Google, Apple & Reddit)',
    category: 'Android & iOS',
    summary:
      'Official Google Android Help, Apple Support, and Reddit r/Android & r/iphone methods to fix lag, stutter, slow app launches, and battery throttling.',
    sourceType: 'seed',
    status: 'approved',
    approvedBy: 'Google Support, Apple Support & Reddit',
    content: `Symptoms: Phone running slowly, lagging animations, app freezes, slow keyboard response, or sluggish scrolling (ෆෝන් එක ස්ලෝ වෙලා / phone eka slow wela / speed up phone).

1. Android Speed-Up Steps (Official Google Android Help + Reddit r/Android):
- Reddit Animation Scale Trick (Instant UI Speed Boost):
  1) Open Settings -> About Phone -> Software Information (location varies by brand).
  2) Tap "Build Number" 7 times rapidly until "Developer options enabled" appears.
  3) Go back to Settings -> Developer Options -> scroll to Drawing.
  4) Change "Window animation scale", "Transition animation scale", and "Animator duration scale" from 1x to 0.5x (or Off). Do NOT change unknown Developer flags.
- Free Up Storage (Google Support): Keep at least 10%–15% (or minimum 5 GB) of storage free. Use "Files by Google" to remove junk, duplicate downloads, and large old videos. Full flash storage severely degrades read/write speed.
- Clear Heavy App Cache & Remove Bloat: Go to Settings -> Apps -> sort by size/heavy social apps (Chrome, TikTok, Instagram, WhatsApp) -> Storage -> Clear Cache. Uninstall unused apps running background services.
- Disable RAM Plus / Virtual RAM Expansion (Reddit Samsung/Android tip): On mid-range devices with slower storage, disabling virtual RAM expansion (Settings -> Device Care -> Memory -> RAM Plus -> Off) can reduce micro-stutters.
- Restart Weekly & Install Updates: Reboot the phone to flush stuck background processes and update Android + Play Store apps.

2. iPhone Speed-Up Steps (Official Apple Support + Reddit r/iphone):
- Maintain Free Storage (Apple Support): Keep at least 1–2 GB (ideally 10%) free under Settings -> General -> iPhone Storage. Offload unused apps.
- Check Battery Health & Throttling (Apple Support + Reddit r/iphone): Open Settings -> Battery -> Battery Health & Charging. If Maximum Capacity is below 80% or shows peak performance management, replacing the battery restores full CPU clock speed. Also ensure Low Power Mode is turned OFF when not needed.
- Reduce Motion & Haptic Touch (Reddit r/iphone):
  1) Turn ON Settings -> Accessibility -> Motion -> Reduce Motion to eliminate heavy zoom animations.
  2) Set Settings -> Accessibility -> Touch -> Haptic Touch to "Fast" for quicker long-press menus.
- Limit Background App Refresh: Go to Settings -> General -> Background App Refresh and set it to Off or Wi-Fi only for non-essential apps.
- Update iOS & Test Network: Check Settings -> General -> Software Update, and test Wi-Fi/cellular signal since slow loading is often network latency rather than CPU lag.`,
  },
];
