#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, '..', 'dist', 'index.js');
const evalPath = join(here, '..', 'evals', 'eutils_evaluation.xml');
const child = spawn(process.execPath, [entry], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, NCBI_EMAIL: process.env.NCBI_EMAIL ?? 'eutils-mcp-server@example.com' },
});
let stderr = '';
child.stderr.on('data', (chunk) => {
  stderr += chunk.toString();
});
let buffer = '';
const pending = new Map();
let nextId = 1;
child.on('exit', (code, signal) => {
  if (pending.size === 0) return;
  console.error(`Server exited (${signal ?? code}) with ${pending.size} request(s) pending`);
  if (stderr.trim().length > 0) console.error(stderr.trim());
  process.exit(1);
});
child.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  let index;
  while ((index = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.id !== undefined && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  }
});
const REQUEST_TIMEOUT_MS = 120_000;
function send(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      console.error(`No response to ${method} after ${REQUEST_TIMEOUT_MS} ms`);
      child.kill();
      process.exit(1);
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
  });
}
async function call(name, args) {
  const message = await send('tools/call', { name, arguments: args });
  const result = message.result ?? {};
  if (result.isError) throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
  return result.structuredContent;
}
const solvers = [
  {
    id: 'pnas-1991-journal',
    description: 'PNAS 1991 journal abbreviation',
    async solve() {
      const cite = await call('eutils_ecitmatch', {
        citations: ['proc natl acad sci u s a|1991|88|3248|mann bj|Art1|'],
      });
      const pmid = cite.records[0].pmid;
      const summary = await call('eutils_esummary', { db: 'pubmed', uids: [pmid] });
      return summary.records[0].source;
    },
  },
  {
    id: 'science-1987-doi',
    description: 'Science 1987 DOI',
    async solve() {
      const cite = await call('eutils_ecitmatch', {
        citations: ['science|1987|235|182|palmenberg ac|Art2|'],
      });
      const summary = await call('eutils_esummary', { db: 'pubmed', uids: [cite.records[0].pmid] });
      return summary.records[0].doi;
    },
  },
  {
    id: 'gene-7173-symbol',
    description: 'Gene 7173 official symbol',
    async solve() {
      const summary = await call('eutils_esummary', { db: 'gene', uids: ['7173'] });
      return summary.records[0].nomenclaturesymbol;
    },
  },
  {
    id: 'taxonomy-human',
    description: 'human common name',
    async solve() {
      const search = await call('eutils_esearch', {
        db: 'taxonomy',
        term: 'human',
        retmax: 1,
        usehistory: false,
      });
      const taxid = search.uids[0];
      const summary = await call('eutils_esummary', { db: 'taxonomy', uids: [taxid] });
      return summary.records[0].commonname;
    },
  },
  {
    id: 'pubmed-mesh-terms',
    description: 'MeSH Terms field tag',
    async solve() {
      const info = await call('eutils_einfo', { db: 'pubmed' });
      return info.fields.find((field) => field.fullname === 'MeSH Terms')?.name;
    },
  },
  {
    id: 'protein-005537-organism',
    description: 'NP_005537.3 organism',
    async solve() {
      const summary = await call('eutils_esummary', { db: 'protein', uids: ['NP_005537.3'] });
      return summary.records[0].organism;
    },
  },
  {
    id: 'protein-005537-fasta',
    description: 'NP_005537.3 FASTA description',
    async solve() {
      const fasta = await call('eutils_efetch', {
        db: 'protein',
        uids: ['NP_005537.3'],
        rettype: 'fasta',
      });
      const header = fasta.text.split('\n')[0];
      return header
        .replace(/^>\S+\s+/, '')
        .replace(/\s*\[[^\]]*\]\s*$/, '')
        .trim();
    },
  },
  {
    id: 'gene-protein-link',
    description: 'gene to protein link name',
    async solve() {
      const info = await call('eutils_einfo', { db: 'gene' });
      const links = info.links.filter((link) => link.dbto === 'protein');
      return (links.find((link) => link.name === 'gene_protein') ?? links[0])?.name;
    },
  },
  {
    id: 'nuccore-000547-caption',
    description: 'NM_000547.5 caption',
    async solve() {
      const summary = await call('eutils_esummary', { db: 'nuccore', uids: ['NM_000547.5'] });
      return summary.records[0].caption;
    },
  },
  {
    id: 'pubmed-spelling',
    description: 'mengo vius spelling correction',
    async solve() {
      const spell = await call('eutils_espell', { db: 'pubmed', term: 'mengo vius' });
      return spell.corrected_query;
    },
  },
];
const xml = readFileSync(evalPath, 'utf8');
const pairs = [...xml.matchAll(/<qa_pair(?:\s+id="([^"]+)")?\s*>([\s\S]*?)<\/qa_pair>/g)].map((match) => {
  const id = match[1];
  const body = match[2];
  if (id === undefined) throw new Error('qa_pair is missing an id attribute');
  const question = body.match(/<question>([\s\S]*?)<\/question>/)?.[1];
  const answer = body.match(/<answer>([\s\S]*?)<\/answer>/)?.[1];
  if (question === undefined || answer === undefined) {
    throw new Error(`qa_pair ${id} is missing a question or answer`);
  }
  return { id, question: question.trim(), answer: answer.trim() };
});
await send('initialize', {
  protocolVersion: '2026-07-28',
  capabilities: {},
  clientInfo: { name: 'verify-evals', version: '1.0.0' },
});
child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');
console.log(`Verifying ${pairs.length} evaluation answers\n`);
let failures = 0;
const solverById = new Map(solvers.map((solver) => [solver.id, solver]));
if (solverById.size !== solvers.length) {
  console.error('Solver ids are not unique');
  process.exit(1);
}
for (const pair of pairs) {
  if (!solverById.has(pair.id)) {
    console.error(`No solver for question ${pair.id}`);
    process.exit(1);
  }
}
for (const solver of solvers) {
  if (!pairs.some((pair) => pair.id === solver.id)) {
    console.error(`No question for solver ${solver.id}`);
    process.exit(1);
  }
}
for (const [index, pair] of pairs.entries()) {
  const solver = solverById.get(pair.id);
  let actual;
  try {
    actual = await solver.solve();
  } catch (error) {
    console.log(`  FAIL  Q${index + 1} ${solver.description}: ${error.message}`);
    failures += 1;
    continue;
  }
  const ok = String(actual).trim() === pair.answer;
  console.log(
    `  ${ok ? 'PASS' : 'FAIL'}  Q${index + 1} ${solver.description}` +
      (ok ? '' : `\n         expected: ${pair.answer}\n         actual:   ${actual}`),
  );
  if (!ok) failures += 1;
}
child.kill();
if (failures > 0 && stderr.trim().length > 0) {
  console.error(`\nServer stderr:\n${stderr.trim()}`);
}
console.log(
  `\n${failures === 0 ? `ALL ${pairs.length} EVALUATION ANSWERS VERIFIED` : `${failures} ANSWER(S) WRONG`}`,
);
process.exit(failures === 0 ? 0 : 1);
