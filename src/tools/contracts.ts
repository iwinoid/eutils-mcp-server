import * as z from 'zod';
export const ResponseFormatSchema = z
  .enum(['markdown', 'json'])
  .default('json')
  .describe(
    "Output format: 'json' for machine-readable data, or 'markdown' for human-readable text. Default: 'json'.",
  );
export const HistorySchema = z
  .object({
    db: z.string().min(1).describe('Entrez database the UID set belongs to, for example "pubmed".'),
    web_env: z
      .string()
      .min(1)
      .describe('WebEnv cookie from an earlier eutils_esearch, eutils_epost, or eutils_elink call.'),
    query_key: z.string().min(1).describe('Query key returned alongside web_env, for example "1".'),
  })
  .describe(
    'Pointer to a UID set stored on the NCBI History server. Pass back the object returned by a previous call, unchanged.',
  );
export const UidSourceShape = {
  uids: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .describe(
      'UIDs or accession.version identifiers, as an array or a comma-separated string. Example: ["31452104", "31452105"].',
    ),
  history: HistorySchema.optional(),
};
export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;
export const STATEFUL_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const;
