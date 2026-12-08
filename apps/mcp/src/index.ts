#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectDirectory } from './files.js';
import * as schema from './schema.js';
import { Session } from './session.js';

async function main() {
  const { values } = parseArgs({
    options: { 'project-dir': { type: 'string', multiple: true } },
  });
  const directories = values['project-dir'];
  if (directories?.length !== 1 || !directories[0]?.trim())
    throw new Error('Usage: node apps/mcp/dist/index.js --project-dir <directory>');

  const session = new Session(await ProjectDirectory.open(directories[0]));
  const server = new McpServer({ name: 'gerber-studio', version: '0.1.0' });
  const lifetime = new AbortController();
  const transport = new StdioServerTransport();
  transport.onclose = () => lifetime.abort();
  process.stdin.once('end', () => lifetime.abort());
  server.server.onerror = (error) => process.stderr.write(`Gerber Studio MCP: ${error.message}\n`);

  async function run(
    requestSignal: AbortSignal,
    work: (signal: AbortSignal) => Record<string, unknown> | Promise<Record<string, unknown>>,
  ): Promise<CallToolResult> {
    const signal = AbortSignal.any([lifetime.signal, requestSignal]);
    try {
      const result = await session.enqueue(signal, () => work(signal));
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: error instanceof Error ? error.message : 'Project operation failed.',
          },
        ],
      };
    }
  }

  server.registerTool(
    'create_project',
    {
      description: 'Create an empty in-memory Gerber Studio project at revision zero.',
      inputSchema: z.strictObject({}),
    },
    (_args, { signal }) => run(signal, () => session.create()),
  );

  server.registerTool(
    'open_project',
    {
      description:
        'Open a local .gerberstudio project at revision zero. Close any active project first.',
      inputSchema: z.strictObject({ path: schema.path }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ path }, { signal }) => run(signal, (request) => session.open(path, request)),
  );

  server.registerTool(
    'close_project',
    {
      description: 'Release the project and pending proposals. Unsaved edits are discarded.',
      inputSchema: z.strictObject(schema.project),
    },
    ({ projectId }, { signal }) => run(signal, () => session.close(projectId)),
  );

  server.registerTool(
    'inspect_project',
    {
      description:
        'Summarise layers, bounds, areas, topology and diagnostics. Request an aperture page for one eligible layer to discover editable resolved openings.',
      inputSchema: z.strictObject({
        ...schema.project,
        aperturePage: schema.aperturePage.optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ projectId, aperturePage }, { signal }) =>
      run(signal, (request) => session.inspect(projectId, aperturePage, request)),
  );

  server.registerTool(
    'search_library',
    {
      description:
        'Search a local aperture library backup. Returns pinned pattern or stencil preset revisions and measurement summaries.',
      inputSchema: schema.librarySearch,
      annotations: { readOnlyHint: true },
    },
    (search, { signal }) => run(signal, (request) => session.searchLibrary(search, request)),
  );

  server.registerTool(
    'find_apertures',
    {
      description:
        'Find resolved openings on a layer at the specified project revision. Filter by board dimensions, area, shape or retained source D-code.',
      inputSchema: z.strictObject({
        ...schema.version,
        ...schema.aperturePage.shape,
        filters: schema.apertureFilters.optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ projectId, revision, layerId, filters, offset }, { signal }) =>
      run(signal, (request) =>
        session.findApertures(
          { projectId, revision },
          layerId,
          filters ?? {},
          offset ?? 0,
          request,
        ),
      ),
  );

  server.registerTool(
    'preview_edit',
    {
      description:
        'Preview a drawing, aperture area reduction, library pattern or stencil preset. Batch edits take reviewed opening IDs and report skipped openings with reasons.',
      inputSchema: z.strictObject({ ...schema.version, edit: schema.edit }),
      annotations: { destructiveHint: false },
    },
    ({ edit, ...version }, { signal }) =>
      run(signal, (request) => session.preview(version, edit, request)),
  );

  server.registerTool(
    'apply_edit',
    {
      description:
        'Apply the exact proposal from this project revision and advance the revision once.',
      inputSchema: z.strictObject({ ...schema.version, proposalId: z.uuid() }),
    },
    ({ proposalId, ...version }, { signal }) =>
      run(signal, () => session.apply(version, proposalId)),
  );

  server.registerTool(
    'save_project_as',
    {
      description:
        'Save the specified revision to a new .gerberstudio file and return its relative path.',
      inputSchema: z.strictObject({ ...schema.version, path: schema.path }),
      annotations: { destructiveHint: false },
    },
    ({ path, ...version }, { signal }) =>
      run(signal, (request) => session.save(version, path, request)),
  );

  await server.connect(transport);
}

try {
  await main();
} catch (error) {
  process.stderr.write(
    `Gerber Studio MCP: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
