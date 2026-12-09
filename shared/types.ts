import { z } from 'zod'

export const RawItemSchema = z.object({
  id: z.string().min(1),
  source: z.string(),
  title: z.string(),
  url: z.string().url(),
  summary: z.string().optional(),
  publishedAt: z.string(),
  fetchedAt: z.string(),
  categories: z.array(z.string())
})
export type RawItem = z.infer<typeof RawItemSchema>

export const ClusterSchema = z.object({
  key: z.string(),
  title: z.string(),
  items: z.array(RawItemSchema),
  categories: z.array(z.string()),
  weight: z.number(),
  confirmed: z.boolean()
})
export type Cluster = z.infer<typeof ClusterSchema>

export const MarketQuoteSchema = z.object({
  symbol: z.string(),
  label: z.string(),
  value: z.number(),
  unit: z.string().optional(),
  changePct: z.number().optional(),
  source: z.string(),
  fetchedAt: z.string(),
  note: z.string().optional()
})
export type MarketQuote = z.infer<typeof MarketQuoteSchema>

export const WireTypeSchema = z.enum(['main', 'morning', 'evening', 'weekly'])
export type WireType = z.infer<typeof WireTypeSchema>

export const DigestItemSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  sources: z.array(z.string().url()).min(1),
  theme: z.enum(['bitcoin', 'ai', 'security', 'macro', 'tech']).optional()
})
export type DigestItem = z.infer<typeof DigestItemSchema>

export const DigestSchema = z.object({
  type: WireTypeSchema,
  slot: z.enum(['06', '10', '14', '18', '22']),
  dateISO: z.string(),
  headline: z.string(),
  marketRow: z.array(MarketQuoteSchema),
  items: z.array(DigestItemSchema).min(1),
  blockHeight: z.number().optional()
})
export type Digest = z.infer<typeof DigestSchema>

export const SourceConfigSchema = z.object({
  name: z.string(),
  feed: z.string().url(),
  categories: z.array(z.string()),
  weight: z.number().int().min(1).max(3).optional(),
  enabled: z.boolean().default(true)
})
export type SourceConfig = z.infer<typeof SourceConfigSchema>
