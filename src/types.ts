import { Timestamp } from 'firebase/firestore';
import type { KnowledgeCategory } from './data/seedKnowledgeBase';

export type UserRole = 'customer' | 'technician' | 'admin';
export type AvailabilityStatus = 'available' | 'busy' | 'offline';
export type DeviceCategory = 'Windows' | 'macOS' | 'Android' | 'iOS' | 'Hardware' | 'Network';
export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TicketStatus = 'open' | 'in_progress' | 'waiting_customer' | 'resolved';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  organization?: string;
  role: UserRole;
  availability: AvailabilityStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface TechnicianStatus {
  uid: string;
  displayName: string;
  specialty: string;
  availability: AvailabilityStatus;
  activeTicketsCount: number;
  updatedAt: Timestamp;
}

export interface DeviceRecord {
  id: string;
  ownerId: string;
  name: string;
  category: DeviceCategory;
  osVersion: string;
  modelNumber?: string;
  serialLast4?: string;
  notes?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ConversationRecord {
  id: string;
  customerId: string;
  customerName: string;
  deviceId?: string;
  deviceLabel?: string;
  title: string;
  status: 'active' | 'resolved' | 'escalated';
  unresolvedFlag: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RetrievedSource {
  chunkId: string;
  articleId: string;
  title: string;
  category: KnowledgeCategory;
  sourceType: string;
  approvedBy: string;
  similarity: number;
  excerpt: string;
}

export interface ConversationMessageRecord {
  id: string;
  conversationId: string;
  senderRole: 'customer' | 'ai' | 'technician';
  senderId: string;
  senderName: string;
  text: string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  retrievedSourceIds?: string[];
  feedback: 'none' | 'helpful' | 'unhelpful';
  createdAt: Timestamp;
}

export interface SupportTicketRecord {
  id: string;
  ticketNumber: string;
  customerId: string;
  customerName: string;
  deviceId?: string;
  deviceLabel?: string;
  conversationId?: string;
  subject: string;
  description: string;
  category: KnowledgeCategory;
  priority: TicketPriority;
  status: TicketStatus;
  assignedTechId?: string;
  assignedTechName?: string;
  aiSummary?: string;
  resolutionNotes?: string;
  approvedForKb: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface TicketUpdateRecord {
  id: string;
  ticketId: string;
  authorId: string;
  authorName: string;
  authorRole: 'customer' | 'technician';
  message: string;
  statusChange?: string;
  createdAt: Timestamp;
}

export interface KnowledgeArticleRecord {
  id: string;
  title: string;
  category: KnowledgeCategory;
  summary: string;
  content: string;
  sourceType: 'seed' | 'uploaded_doc' | 'technician_approved';
  status: 'pending_review' | 'approved';
  authorId: string;
  approvedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface NotificationRecord {
  id: string;
  recipientRole: 'technician' | 'customer';
  recipientUid: string;
  ticketId: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: Timestamp;
}
