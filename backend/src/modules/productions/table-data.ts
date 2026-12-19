import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

// Preserve formatted values (including leading zeroes and BTC precision) as text.
const cell = z.union([
  z.string().max(4000),
  z.object({
    label: z.string().max(4000).regex(/\S/),
    url: z.string().max(2048).regex(/^https?:\/\/[^\s\\]+$/i).url(),
  }).strict(),
]);
const row = z.array(cell).max(24);
const schema = z.object({
  columns: z.array(z.string().trim().min(1).max(120)).min(1).max(24),
  rows: z.array(row).max(2000),
  note: z.string().max(2000).optional(),
  emphasizeLastColumn: z.boolean().optional(),
}).strict();
export type TableData = z.infer<typeof schema>;

export function parseTable(input: unknown): TableData {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new BadRequestException('Invalid table ' + issue.path.join('.') + ' — ' + issue.message);
  }
  const { columns, rows } = parsed.data;
  if (rows.some(r => r.length !== columns.length)) {
    throw new BadRequestException('Each table row must have one cell per column.');
  }
  return parsed.data;
}

export function createTable(input: Record<string, unknown>) {
  return input && !Object.keys(input).length
    ? { columns: ['Item', 'Amount', 'Notes'], rows: [] }
    : parseTable(input);
}

const edit = z.discriminatedUnion('op', [
  z.object({ op: z.literal('table_append'), rows: z.array(row).min(1).max(2000) }).strict(),
  z.object({ op: z.literal('table_set_cell'), row: z.number().int().nonnegative(),
    column: z.number().int().nonnegative(), value: cell }).strict(),
]);

export function editTable(input: unknown, ops: unknown[]): TableData {
  const table = parseTable(input);
  for (const raw of ops) {
    const parsed = edit.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Expected table_append or table_set_cell with valid fields.');
    const op = parsed.data;
    if (op.op === 'table_append') {
      if (table.rows.length + op.rows.length > 2000) throw new BadRequestException('Table exceeds 2,000 rows.');
      table.rows.push(...op.rows);
    } else {
      if (!table.rows[op.row] || op.column >= table.columns.length) {
        throw new BadRequestException('Table cell out of bounds.');
      }
      table.rows[op.row][op.column] = op.value;
    }
  }
  return parseTable(table);
}
