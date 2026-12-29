import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  CURATED_KNOWLEDGE_ARTICLES,
  type KnowledgeCategory,
} from './src/data/seedKnowledgeBase.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

let aiClient: GoogleGenAI | null = null;
function getAi(): GoogleGenAI {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY || '',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return aiClient;
}

interface KnowledgeDocInput {
  id: string;
  title: string;
  category: KnowledgeCategory;
  summary: string;
  content: string;
  sourceType: string;
  status: string;
  approvedBy?: string;
}

interface VectorChunk {
  chunkId: string;
  articleId: string;
  title: string;
  category: KnowledgeCategory;
  sourceType: string;
  approvedBy: string;
  chunkIndex: number;
  text: string;
  embedding: number[] | null;
}

// In-memory vector index synchronized from Firestore approved KB articles + curated official/Reddit guides
const embeddingCache = new Map<string, number[]>();

function mergeWithCuratedArticles(incoming: KnowledgeDocInput[] = []): KnowledgeDocInput[] {
  const byId = new Map<string, KnowledgeDocInput>();
  for (const curated of CURATED_KNOWLEDGE_ARTICLES) {
    byId.set(curated.id, curated);
  }
  for (const art of incoming) {
    if (art.status === 'approved') {
      byId.set(art.id, art);
    }
  }
  return Array.from(byId.values());
}

let indexedChunks: VectorChunk[] = [];
// Populate initial chunks lazily once chunkArticleText is defined (done right below)

function chunkArticleText(article: KnowledgeDocInput, maxChars = 1150, overlap = 120): VectorChunk[] {
  const cleanText = article.content.trim();
  if (!cleanText) return [];

  const paragraphs = cleanText.split(/\n{2,}/);
  const rawChunks: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if ((buffer + '\n\n' + para).length <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    } else {
      if (buffer) rawChunks.push(buffer);
      if (para.length <= maxChars) {
        buffer = para;
      } else {
        let start = 0;
        while (start < para.length) {
          rawChunks.push(para.slice(start, start + maxChars));
          start += Math.max(1, maxChars - overlap);
        }
        buffer = '';
      }
    }
  }
  if (buffer) rawChunks.push(buffer);

  return rawChunks.map((text, idx) => {
    const cacheKey = `${article.id}::${idx}::${text}`;
    return {
      chunkId: `${article.id}_c${idx}`,
      articleId: article.id,
      title: article.title,
      category: article.category,
      sourceType: article.sourceType,
      approvedBy: article.approvedBy || 'Verified Support Team',
      chunkIndex: idx,
      text: `${article.title} [${article.category}]\n${text}`,
      embedding: embeddingCache.get(cacheKey) ?? null,
    };
  });
}

indexedChunks = mergeWithCuratedArticles([]).flatMap((art) => chunkArticleText(art));

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

async function ensureEmbeddingsForChunks(): Promise<void> {
  const missing = indexedChunks.filter((c) => !c.embedding);
  if (missing.length === 0) return;

  const batchSize = 5;
  for (let i = 0; i < missing.length; i += batchSize) {
    const slice = missing.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (chunk) => {
        const embedResult = await getAi().models.embedContent({
          model: 'gemini-embedding-2',
          contents: chunk.text,
        });
        const values = embedResult.embeddings?.[0]?.values;
        if (values && values.length > 0) {
          chunk.embedding = values;
          const rawBody = chunk.text.split('\n').slice(1).join('\n');
          embeddingCache.set(`${chunk.articleId}::${chunk.chunkIndex}::${rawBody}`, values);
        }
      })
    );
  }
}

async function embedSingleQuery(queryText: string): Promise<number[]> {
  const result = await getAi().models.embedContent({
    model: 'gemini-embedding-2',
    contents: [queryText],
  });
  const vec = result.embeddings?.[0]?.values;
  if (!vec || vec.length === 0) {
    throw new Error('Failed to generate query vector embedding.');
  }
  return vec;
}

function getGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('400')) {
    return { status: 400, message: 'Gemini API key is invalid or missing. Check Settings > Secrets.' };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return { status: 403, message: 'Gemini API access denied. Verify your API key in Settings > Secrets.' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, message: 'Gemini API quota temporarily reached. Please wait a moment and retry.' };
  }
  return { status: 500, message: raw || 'AI service request failed.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      indexedChunks: indexedChunks.length,
      embeddedChunks: indexedChunks.filter((c) => Boolean(c.embedding)).length,
    });
  });

  // Sync approved Knowledge Base articles from Firestore into the RAG vector index
  app.post('/api/rag/sync', async (req, res) => {
    try {
      const { articles } = req.body as { articles?: KnowledgeDocInput[] };
      const merged = mergeWithCuratedArticles(articles ?? []);
      indexedChunks = merged.flatMap((art) => chunkArticleText(art));
      await ensureEmbeddingsForChunks();
      res.json({
        success: true,
        articlesCount: merged.length,
        chunksCount: indexedChunks.length,
      });
    } catch (err) {
      const mapped = getGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Vector similarity search inspector endpoint
  app.post('/api/rag/search', async (req, res) => {
    try {
      const { query, topK = 4 } = req.body as { query?: string; topK?: number };
      if (!query || !query.trim()) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }
      if (indexedChunks.length === 0) {
        res.json({ results: [], totalChunksSearched: 0 });
        return;
      }
      await ensureEmbeddingsForChunks();
      const queryVec = await embedSingleQuery(query.trim());

      const scored = indexedChunks
        .map((chunk) => ({
          chunkId: chunk.chunkId,
          articleId: chunk.articleId,
          title: chunk.title,
          category: chunk.category,
          sourceType: chunk.sourceType,
          approvedBy: chunk.approvedBy,
          text: chunk.text,
          similarity: chunk.embedding ? cosineSimilarity(queryVec, chunk.embedding) : 0,
        }))
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, Math.min(8, Math.max(1, Number(topK) || 4)));

      res.json({ results: scored, totalChunksSearched: indexedChunks.length });
    } catch (err) {
      const mapped = getGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Main RAG-powered Customer Troubleshooting Endpoint
  app.post('/api/rag/troubleshoot', async (req, res) => {
    try {
      const {
        question,
        deviceContext,
        history = [],
        attachment,
        approvedArticles = [],
        preferredLanguage = 'en',
      } = req.body as {
        question?: string;
        deviceContext?: { name: string; category: string; osVersion: string; modelNumber?: string };
        history?: Array<{ role: 'customer' | 'ai' | 'technician'; text: string }>;
        attachment?: { name: string; mimeType: string; base64Data: string };
        approvedArticles?: KnowledgeDocInput[];
        preferredLanguage?: 'en' | 'si';
      };

      if (!question?.trim() && !attachment?.base64Data) {
        res.status(400).json({ error: 'Please describe your issue or attach a screenshot/file.' });
        return;
      }

      const mergedArticles = mergeWithCuratedArticles(approvedArticles);
      indexedChunks = mergedArticles.flatMap((art) => chunkArticleText(art));

      let visualSummary = '';
      if (attachment?.base64Data && attachment.mimeType.startsWith('image/')) {
        const visionProbe = await getAi().interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: [
            {
              type: 'image',
              mime_type: attachment.mimeType,
              data: attachment.base64Data,
            },
            {
              type: 'text',
              text: 'Extract any visible error codes, OS dialog text, network diagnostics, or hardware symptoms from this technical support screenshot in 2 concise sentences.',
            },
          ],
          store: false,
        });
        visualSummary = visionProbe.output_text?.trim() || '';
      }

      let rankedChunks: Array<{
        chunkId: string;
        articleId: string;
        title: string;
        category: KnowledgeCategory;
        sourceType: string;
        approvedBy: string;
        text: string;
        similarity: number;
      }> = [];

      if (indexedChunks.length > 0) {
        await ensureEmbeddingsForChunks();

        const retrievalQuery = [
          deviceContext ? `Device: ${deviceContext.category} ${deviceContext.osVersion} (${deviceContext.name})` : '',
          question?.trim() || '',
          visualSummary,
        ]
          .filter(Boolean)
          .join(' | ');

        const queryVector = await embedSingleQuery(retrievalQuery);
        rankedChunks = indexedChunks
          .map((chunk) => ({
            chunkId: chunk.chunkId,
            articleId: chunk.articleId,
            title: chunk.title,
            category: chunk.category,
            sourceType: chunk.sourceType,
            approvedBy: chunk.approvedBy,
            text: chunk.text,
            similarity: chunk.embedding ? cosineSimilarity(queryVector, chunk.embedding) : 0,
          }))
          .sort((a, b) => b.similarity - a.similarity)
          .slice(0, 5);
      }

      const kbContextBlock =
        rankedChunks.length > 0
          ? rankedChunks
              .map(
                (c, idx) =>
                  `[Source ${idx + 1} | ID: ${c.articleId} | Score: ${(c.similarity * 100).toFixed(1)}% | Title: ${c.title} | Category: ${c.category}]\n${c.text}`
              )
              .join('\n\n---\n\n')
          : 'No verified documents are currently indexed in the Knowledge Base.';

      const recentHistoryText = history
        .slice(-6)
        .map((h) => `${h.role.toUpperCase()}: ${h.text}`)
        .join('\n');

      const hasSinhalaScript = /[\u0D80-\u0DFF]/.test(question || '');
      const responseLanguageDirective =
        preferredLanguage === 'si' || hasSinhalaScript
          ? 'Respond in accurate, natural, polite Sinhala Unicode (සිංහල) for BOTH "answer" and "escalationReason". Keep exact English phone/app UI labels (such as "Request review", "Settings > Developer Options > Window animation scale 0.5x", "Clear Cache") clearly in English inside parentheses or quotes so the user can find them on their phone.'
          : 'Detect the user\'s language automatically: if they write in Sinhala (සිංහල) or Singlish (Romanized Sinhala such as "whatsapp wada karanne na" or "phone eka slow"), respond in accurate, natural Sinhala (සිංහල) for both "answer" and "escalationReason" with English UI labels kept readable; otherwise respond in clear English.';

      const systemInstruction = `You are TechAssist AI, a cloud-based intelligent technical support specialist using Retrieval-Augmented Generation (RAG).
Rules:
1. Ground your troubleshooting steps directly in the Verified Knowledge Base Sources provided below. Cite source titles accurately and include the exact matching IDs from Retrieved Knowledge Base Sources in citedArticleIds (use [] only if no sources apply).
2. NEVER ask the user for passwords, MFA recovery codes, PINs, or private API keys.
3. Only set shouldEscalate = true when similarity is low (< 40%), when Retrieved Knowledge Base Sources do not contain relevant steps, or when physical hardware repair/replacement is needed. When the Retrieved Knowledge Base Sources provide clear official or community steps (e.g., WhatsApp ban review, WhatsApp connection fixes, phone speedup optimization), provide all key actionable steps clearly with confidence "high" or "medium" and shouldEscalate = false.
4. Keep troubleshooting instructions numbered, practical, safe, and tailored to the user's registered device.
5. Language rule: ${responseLanguageDirective}`;

      const promptText = `Registered Device Context:
${deviceContext ? `${deviceContext.name} (${deviceContext.category}, OS: ${deviceContext.osVersion}${deviceContext.modelNumber ? `, Model: ${deviceContext.modelNumber}` : ''})` : 'No specific device selected'}

Preferred UI Language: ${preferredLanguage === 'si' ? 'Sinhala (සිංහල)' : 'English (auto-switch to Sinhala if customer asks in Sinhala or Singlish)'}

Recent Conversation History:
${recentHistoryText || 'None (first message)'}

Retrieved Knowledge Base Sources (via gemini-embedding-2 cosine similarity):
${kbContextBlock}

Customer Question:
${question?.trim() || 'Please inspect the attached screenshot/file and troubleshoot the error shown.'}
${visualSummary ? `\nExtracted Screenshot Context: ${visualSummary}` : ''}`;

      const inputContent: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];

      if (attachment?.base64Data) {
        if (attachment.mimeType.startsWith('image/')) {
          inputContent.push({
            type: 'image',
            mime_type: attachment.mimeType,
            data: attachment.base64Data,
          });
        } else if (attachment.mimeType === 'application/pdf') {
          inputContent.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: attachment.base64Data,
          });
        } else {
          try {
            const decodedText = Buffer.from(attachment.base64Data, 'base64').toString('utf8').slice(0, 8000);
            inputContent.push({
              type: 'text',
              text: `Attached Supporting File (${attachment.name}):\n\`\`\`\n${decodedText}\n\`\`\``,
            });
          } catch {
            // ignore decode failure
          }
        }
      }

      inputContent.push({ type: 'text', text: promptText });

      const interaction = await getAi().interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputContent,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: {
                type: 'string',
                description: 'Clear, structured technical troubleshooting response grounded in retrieved knowledge or honest gap disclosure.',
              },
              confidence: {
                type: 'string',
                enum: ['high', 'medium', 'low'],
              },
              shouldEscalate: {
                type: 'boolean',
                description: 'True if the issue cannot be reliably resolved from the Knowledge Base or requires human technician support.',
              },
              escalationReason: {
                type: 'string',
                description: 'Short explanation of why human escalation is or is not recommended.',
              },
              suggestedCategory: {
                type: 'string',
                enum: ['Windows', 'macOS', 'Android & iOS', 'Hardware', 'Software', 'Network', 'Cybersecurity'],
              },
              citedArticleIds: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['answer', 'confidence', 'shouldEscalate', 'escalationReason', 'suggestedCategory', 'citedArticleIds'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({
        ...parsed,
        visualSummary,
        retrievedSources: rankedChunks.map((c) => ({
          chunkId: c.chunkId,
          articleId: c.articleId,
          title: c.title,
          category: c.category,
          sourceType: c.sourceType,
          approvedBy: c.approvedBy,
          similarity: Number((c.similarity * 100).toFixed(1)),
          excerpt: c.text.split('\n').slice(1).join('\n').slice(0, 260),
        })),
      });
    } catch (err) {
      const mapped = getGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Extract & structure uploaded PDF/TXT/MD/image technical documentation for RAG Knowledge Base
  app.post('/api/rag/extract-document', async (req, res) => {
    try {
      const { fileName, mimeType, base64Data } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };
      if (!fileName || !base64Data) {
        res.status(400).json({ error: 'File name and data are required.' });
        return;
      }

      const isText =
        mimeType?.startsWith('text/') ||
        fileName.endsWith('.md') ||
        fileName.endsWith('.txt') ||
        fileName.endsWith('.json');
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (isText) {
        const rawText = Buffer.from(base64Data, 'base64').toString('utf8').slice(0, 18000);
        inputBlocks.push({ type: 'text', text: `Filename: ${fileName}\n\nDocument Content:\n${rawText}` });
      } else if (mimeType === 'application/pdf') {
        inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: base64Data });
        inputBlocks.push({ type: 'text', text: `Extract and clean the technical troubleshooting documentation from ${fileName}.` });
      } else if (mimeType?.startsWith('image/')) {
        inputBlocks.push({ type: 'image', mime_type: mimeType, data: base64Data });
        inputBlocks.push({ type: 'text', text: `Transcribe and structure the technical troubleshooting guide from ${fileName}.` });
      } else {
        const rawText = Buffer.from(base64Data, 'base64').toString('utf8').slice(0, 18000);
        inputBlocks.push({ type: 'text', text: `Filename: ${fileName}\n\nContent:\n${rawText}` });
      }

      const interaction = await getAi().interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputBlocks,
        system_instruction: 'Convert uploaded technical documentation into a clean, structured knowledge base article ready for RAG chunking.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              category: {
                type: 'string',
                enum: ['Windows', 'macOS', 'Android & iOS', 'Hardware', 'Software', 'Network', 'Cybersecurity'],
              },
              summary: { type: 'string' },
              content: { type: 'string' },
            },
            required: ['title', 'category', 'summary', 'content'],
          },
        },
      });

      const structured = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json(structured);
    } catch (err) {
      const mapped = getGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Summarize a conversation when escalating to a human technician
  app.post('/api/ai/summarize-escalation', async (req, res) => {
    try {
      const { messages = [], deviceLabel } = req.body as {
        messages?: Array<{ senderRole: string; text: string }>;
        deviceLabel?: string;
      };
      const transcript = messages.map((m) => `${m.senderRole.toUpperCase()}: ${m.text}`).join('\n\n');
      const interaction = await getAi().interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Device: ${deviceLabel || 'Unspecified'}\n\nConversation Transcript:\n${transcript}\n\nProduce a concise technician handoff brief (problem, steps already tried by AI, and recommended next diagnostic check) in under 140 words.`,
        store: false,
      });
      res.json({ summary: interaction.output_text?.trim() || '' });
    } catch (err) {
      const mapped = getGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Draft a verified Knowledge Base article from a resolved support ticket
  app.post('/api/ai/draft-kb', async (req, res) => {
    try {
      const { subject, category, description, resolutionNotes } = req.body as {
        subject?: string;
        category?: string;
        description?: string;
        resolutionNotes?: string;
      };
      const interaction = await getAi().interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Subject: ${subject}\nCategory: ${category}\nCustomer Issue: ${description}\nTechnician Verified Resolution: ${resolutionNotes}\n\nCreate a clean, reusable troubleshooting guide for the TechAssist AI knowledge base without any customer PII.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              content: { type: 'string' },
            },
            required: ['title', 'summary', 'content'],
          },
        },
      });
      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json(parsed);
    } catch (err) {
      const mapped = getGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TechAssist AI server running on http://0.0.0.0:${PORT}`);
    if (process.env.GEMINI_API_KEY) {
      ensureEmbeddingsForChunks().catch((err) => {
        console.warn('Initial KB embedding warmup skipped:', err instanceof Error ? err.message : err);
      });
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
