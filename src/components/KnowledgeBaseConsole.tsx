import React, { useRef, useState } from 'react';
import {
  BookOpen,
  FileUp,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, makeSafeId, OperationType } from '../lib/firebase';
import { prepareFileAttachment } from '../lib/imageUtils';
import type { KnowledgeCategory } from '../data/seedKnowledgeBase';
import type { KnowledgeArticleRecord } from '../types';

interface KnowledgeBaseConsoleProps {
  userId: string;
  userName: string;
  isTechnician: boolean;
  isAdmin: boolean;
  articles: KnowledgeArticleRecord[];
  onSyncKnowledgeBase: (articles: KnowledgeArticleRecord[]) => Promise<void>;
}

const CATEGORIES: Array<'All' | KnowledgeCategory> = [
  'All',
  'Windows',
  'macOS',
  'Android & iOS',
  'Hardware',
  'Software',
  'Network',
  'Cybersecurity',
];

const ARTICLE_CATEGORIES: KnowledgeCategory[] = [
  'Windows',
  'macOS',
  'Android & iOS',
  'Hardware',
  'Software',
  'Network',
  'Cybersecurity',
];

interface SearchChunkResult {
  chunkId: string;
  articleId: string;
  title: string;
  category: string;
  similarity: number;
  text: string;
}

export function KnowledgeBaseConsole({
  userId,
  userName,
  isTechnician,
  isAdmin,
  articles,
  onSyncKnowledgeBase,
}: KnowledgeBaseConsoleProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | KnowledgeCategory>('All');
  const [selectedArticleId, setSelectedArticleId] = useState<string>(
    articles[0]?.id || ''
  );

  // Live Vector Similarity Search Tester
  const [vectorQuery, setVectorQuery] = useState('');
  const [searchingVector, setSearchingVector] = useState(false);
  const [vectorResults, setVectorResults] = useState<SearchChunkResult[]>([]);
  const [vectorError, setVectorError] = useState<string | null>(null);

  // Document Ingestion & Manual Creation
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [ingestMessage, setIngestMessage] = useState<string | null>(null);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<KnowledgeCategory>('Windows');
  const [newSummary, setNewSummary] = useState('');
  const [newContent, setNewContent] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  const filteredArticles = articles.filter(
    (a) => categoryFilter === 'All' || a.category === categoryFilter
  );
  const selectedArticle =
    filteredArticles.find((a) => a.id === selectedArticleId) ||
    filteredArticles[0] ||
    null;

  const handleVectorSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vectorQuery.trim()) return;
    setSearchingVector(true);
    setVectorError(null);
    try {
      await onSyncKnowledgeBase(articles);
      const res = await fetch('/api/rag/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: vectorQuery.trim(), topK: 4 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vector search failed.');
      setVectorResults(data.results || []);
      if ((data.results || []).length === 0) {
        setVectorError('No documents indexed yet. Add or upload a technical guide first.');
      }
    } catch (err) {
      setVectorError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearchingVector(false);
    }
  };

  const handleIngestDocument = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isTechnician) return;
    setIngesting(true);
    setIngestMessage(null);

    try {
      const prepared = await prepareFileAttachment(file);
      const res = await fetch('/api/rag/extract-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: prepared.name,
          mimeType: prepared.mimeType,
          base64Data: prepared.base64Data,
        }),
      });
      const extracted = await res.json();
      if (!res.ok) throw new Error(extracted.error || 'Document extraction failed.');

      const id = makeSafeId('kb');
      const newDoc = {
        id,
        title: String(extracted.title || file.name).slice(0, 200),
        category: (extracted.category || 'Software') as KnowledgeCategory,
        summary: String(extracted.summary || 'Uploaded technical guide').slice(0, 500),
        content: String(extracted.content || '').slice(0, 20000),
        sourceType: 'uploaded_doc' as const,
        status: 'approved' as const,
        authorId: userId,
        approvedBy: userName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'knowledge_articles', id), newDoc);
      await onSyncKnowledgeBase([
        ...articles,
        {
          ...newDoc,
          createdAt: articles[0]?.createdAt,
          updatedAt: articles[0]?.updatedAt,
        } as KnowledgeArticleRecord,
      ]);

      setSelectedArticleId(id);
      setIngestMessage(`Extracted, chunked, and embedded "${newDoc.title}" into RAG vector store.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'knowledge_articles');
      } catch (wrapped) {
        setIngestMessage(wrapped instanceof Error ? wrapped.message : 'Failed to ingest document.');
      }
    } finally {
      setIngesting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCreateManualArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTechnician || !newTitle.trim() || !newContent.trim()) return;
    setSavingNew(true);
    setIngestMessage(null);
    try {
      const id = makeSafeId('kb');
      const newDoc = {
        id,
        title: newTitle.trim().slice(0, 200),
        category: newCategory,
        summary: (newSummary.trim() || newTitle.trim()).slice(0, 500),
        content: newContent.trim().slice(0, 20000),
        sourceType: 'technician_approved' as const,
        status: 'approved' as const,
        authorId: userId,
        approvedBy: userName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'knowledge_articles', id), newDoc);
      await onSyncKnowledgeBase([
        ...articles,
        {
          ...newDoc,
          createdAt: articles[0]?.createdAt,
          updatedAt: articles[0]?.updatedAt,
        } as KnowledgeArticleRecord,
      ]);
      setSelectedArticleId(id);
      setNewModalOpen(false);
      setNewTitle('');
      setNewSummary('');
      setNewContent('');
      setIngestMessage(`Published "${newDoc.title}" and updated RAG vector embeddings.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'knowledge_articles');
      } catch (wrapped) {
        setIngestMessage(wrapped instanceof Error ? wrapped.message : 'Failed to save article.');
      }
    } finally {
      setSavingNew(false);
    }
  };

  const handleDeleteArticle = async (articleId: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'knowledge_articles', articleId));
      const remaining = articles.filter((a) => a.id !== articleId);
      await onSyncKnowledgeBase(remaining);
      setIngestMessage('Article removed from Knowledge Base and vector index.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `knowledge_articles/${articleId}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Knowledge Base &amp; RAG Vector Inspector
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Upload technical guides or author verified solutions to populate the Gemini vector index.
          </p>
        </div>

        {isTechnician && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setNewModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Article
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.pdf,.json,image/*"
              onChange={handleIngestDocument}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={ingesting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <FileUp className="w-4 h-4" />
              {ingesting ? 'Extracting & Embedding...' : 'Upload Document'}
            </button>
          </div>
        )}
      </div>

      {ingestMessage && (
        <div className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-md px-3.5 py-2.5">
          {ingestMessage}
        </div>
      )}

      {/* Live RAG Similarity Search Tester */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Vector Similarity Search
          </h2>
          <p className="text-xs text-slate-500">
            Query the live vector index to inspect chunk ranking and cosine similarity scores.
          </p>
        </div>

        <form onSubmit={handleVectorSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={vectorQuery}
              onChange={(e) => setVectorQuery(e.target.value)}
              placeholder="Enter a technical query to test vector retrieval..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={searchingVector || !vectorQuery.trim()}
            className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {searchingVector ? 'Searching...' : 'Run Similarity Search'}
          </button>
        </form>

        {vectorError && <p className="text-xs text-red-600">{vectorError}</p>}

        {vectorResults.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {vectorResults.map((r) => (
              <div
                key={r.chunkId}
                className="border border-slate-200 rounded-md p-3.5 bg-slate-50 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 line-clamp-1">
                    {r.title}
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-blue-700 shrink-0">
                    {(r.similarity * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {r.category} · {r.chunkId}
                </div>
                <p className="text-xs text-slate-600 line-clamp-3 whitespace-pre-wrap">
                  {r.text.split('\n').slice(1).join('\n')}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === cat
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filteredArticles.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            Knowledge Base is empty
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Upload a technical manual (PDF, TXT, MD, or screenshot) or write your first troubleshooting article to initialize RAG retrieval.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
            {filteredArticles.map((art) => (
              <div
                key={art.id}
                className={`p-4 transition-colors hover:bg-slate-50 flex items-start justify-between gap-2 ${
                  selectedArticle?.id === art.id ? 'bg-blue-50/60' : 'bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedArticleId(art.id)}
                  className="text-left flex-1 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                    <span>{art.category}</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verified
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {art.title}
                  </div>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                    {art.summary}
                  </p>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDeleteArticle(art.id)}
                    aria-label={`Delete ${art.title}`}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            {selectedArticle ? (
              <>
                <div className="border-b border-slate-200 pb-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                    <span>{selectedArticle.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>Approved by {selectedArticle.approvedBy || 'Technician'}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {selectedArticle.title}
                  </h2>
                  <p className="text-sm text-slate-600">
                    {selectedArticle.summary}
                  </p>
                </div>
                <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed font-sans">
                  {selectedArticle.content}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {newModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-semibold text-slate-900">
                Add Knowledge Base Article
              </h2>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateManualArticle} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Windows 11 VPN Split-Tunnel DNS Resolution"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Category
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as KnowledgeCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {ARTICLE_CATEGORIES.map((c) => (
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
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="Brief 1-sentence description of the issue and solution"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Troubleshooting Guide Content
                </label>
                <textarea
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  rows={8}
                  placeholder="Write symptoms, root causes, and verified step-by-step instructions..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setNewModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingNew}
                  className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingNew ? 'Saving & Indexing...' : 'Save & Index Article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
