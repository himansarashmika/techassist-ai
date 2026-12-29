# TechAssist AI — Firestore Security Specification

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and is readable only by the owning user (`request.auth.uid == userId`) or an admin (`isAdmin()`). Non-PII technician availability is stored separately in `/technicians/{techId}`.
2. **No Self-Assigned Roles**: On `/users/{userId}` creation by a non-admin, `role` must equal `'customer'` and `availability` must equal `'offline'`. Non-admins cannot mutate `role` on update.
3. **Device Ownership**: Every `/devices/{deviceId}` document must have `ownerId == request.auth.uid` on create and immutable `ownerId` on update. Only the owner or a technician/admin may read it.
4. **Master Gate on Subcollections**:
   - `/conversations/{conversationId}/messages/{messageId}` checks parent `/conversations/{conversationId}` ownership (`customerId == request.auth.uid`) or `isTechnician()`.
   - `/tickets/{ticketId}/updates/{updateId}` checks parent `/tickets/{ticketId}` ownership (`customerId == request.auth.uid`) or `isTechnician()`.
5. **Action-Based Updates & Terminal State Locking**:
   - `/tickets/{ticketId}` separates customer reply/escalation actions from technician claim, status update, and resolution actions. Once `status == 'resolved'`, updates are locked except for `isAdmin()` corrections.
6. **Temporal & ID Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all string fields enforce explicit `.size()` bounds, and `createdAt`/`updatedAt` enforce `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Role Escalation**: Non-admin creating `/users/{uid}` with `role: "admin"` -> **DENIED**.
2. **PII Scraping**: Customer A reading `/users/{customerB}` or listing `/users` -> **DENIED**.
3. **Shadow Field Injection**: Creating `/devices/{id}` with extra field `isVerified: true` -> **DENIED** (`hasOnly`).
4. **Device Hijack**: Customer A creating `/devices/{id}` with `ownerId: customerB` -> **DENIED**.
5. **ID Poisoning**: Creating `/tickets/{1500_char_id}` -> **DENIED** (`isValidId`).
6. **Unbounded Message Payload**: Creating message with `text` > 12000 chars or `attachmentDataUrl` > 350000 chars -> **DENIED**.
7. **Orphaned Subcollection Write**: Creating message under non-existent `/conversations/fake_id` -> **DENIED** (`exists()`).
8. **Cross-Tenant List Query**: Customer A querying `/tickets` without `where('customerId', '==', uid)` -> **DENIED** (`resource.data.customerId == request.auth.uid`).
9. **Customer Modifying Ticket Status**: Customer updating `/tickets/{id}` `status` to `'resolved'` or `assignedTechId` -> **DENIED** (`affectedKeys().hasOnly(...)`).
10. **Customer Publishing Unverified KB Article**: Non-technician creating `/knowledge_articles/{id}` -> **DENIED** (`isTechnician()`).
11. **Terminal Ticket Tampering**: Updating a `resolved` ticket as a non-admin -> **DENIED**.
12. **Unverified Email Spoofing**: Account with `email_verified: false` attempting any write -> **DENIED**.
