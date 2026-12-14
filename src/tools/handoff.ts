import * as z from 'zod';
export const NextStepSchema = z
  .object({
    tool: z.string().min(1).describe('Tool to call next.'),
    arguments: z.record(z.string(), z.unknown()).describe('Arguments ready to pass to that tool.'),
    note: z.string().optional().describe('Why this call is the next step.'),
  })
  .describe('A ready-to-use next call assembled from this result.');
export interface NextStep {
  tool: string;
  arguments: Record<string, unknown>;
  note?: string;
}
export function nextStep(tool: string, args: Record<string, unknown>, note?: string): NextStep {
  return { tool, arguments: args, ...(note !== undefined ? { note } : {}) };
}
